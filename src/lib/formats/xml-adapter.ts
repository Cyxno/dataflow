/**
 * XML import/export adapter (0.5.0 Fase 4).
 *
 * Parser: fast-xml-parser 5.12.1 (exact pin, MIT) — used ONLY for
 * parsing; export is the hand-rolled serializer in `xml-writer.ts`.
 *
 * Security posture (XML is untrusted input — see Fase 4 §6):
 *  - Documents declaring entities (`<!ENTITY …>`) or external DTDs
 *    (`SYSTEM`/`PUBLIC`) are REFUSED before parsing. With entity
 *    declarations impossible, `processEntities: true` only expands
 *    the five predefined entities (linear, bounded), and external
 *    entities can never be fetched (the parser has no network and
 *    throws on external-entity references regardless).
 *  - fast-xml-parser's built-in expansion limits stay at their tight
 *    defaults; nesting is capped (`maxNestedTags`), input size and
 *    element count are capped here, and well-formedness is checked
 *    with XMLValidator (line/column in errors) before conversion.
 *  - Numeric character references (`&#65;`) are decoded by this
 *    adapter (fast-xml-parser leaves them literal); invalid code
 *    points become U+FFFD with a warning.
 *
 * Conversion reuses the Fase 3 flatten engine: attributes become
 * `@name` segments (kind 'attribute'), text becomes `#text`
 * (kind 'text'), repeated elements become JSON-string cells
 * (kind 'json') that export back into repeated elements.
 */
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { translate, type Locale } from '../i18n.js';
import type { SheetSourceMetadata } from '../types.js';
import { dedupeLabels } from '../data-engine.js';
import {
  flattenRecordsToGrid,
  HARD_MAX_DEPTH,
  joinPath,
  splitPath,
} from './flatten.js';
import {
  FormatExportError,
  FormatImportError,
  ImportCancelledError,
  throwIfAborted,
  type AdapterHooks,
  type ExportAdapter,
  type ExportOptionsFor,
  type FormatFileInput,
  type ImportAdapter,
  type ImportResult,
  type ImportSheetResult,
  type ParseInput,
  type ProbeResult,
} from './types.js';
import { buildXmlDocument, type XmlSheetInput } from './xml-writer.js';

const MAX_INPUT_CHARS = 100 * 1024 * 1024;
const MAX_ELEMENTS = 5_000_000;
const MAX_COLUMNS = 512;
const CHUNK = 1000;

type TrFn = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => string;
function makeTr(locale: Locale): TrFn { return (key, params) => translate(locale, key, params); }
function localeOf(raw: unknown): Locale { const l = (raw as { locale?: unknown } | null)?.locale; return l === 'nl' || l === 'de' || l === 'fr' ? l : 'en'; }

export interface XmlParseOptions {
  /** '/'-joined record path from the root's children ('' = root element itself). */
  recordPath?: string;
  /** Attribute prefix in column paths (default '@'). */
  attributePrefix?: string;
  separator?: string;
  maxDepth?: number;
  locale?: Locale;
}

function validateXmlOptions(raw: unknown): XmlParseOptions {
  const locale = localeOf(raw);
  const tr = makeTr(locale);
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== 'object') {
    throw new FormatImportError(tr('adapter.xmlOptionsObject'));
  }
  const o = raw as Record<string, unknown>;
  const out: XmlParseOptions = {};
  if (o.locale !== undefined) out.locale = locale;
  if (o.recordPath !== undefined) {
    if (typeof o.recordPath !== 'string') {
      throw new FormatImportError(tr('adapter.xmlRecordPathType'));
    }
    out.recordPath = o.recordPath;
  }
  if (o.attributePrefix !== undefined) {
    if (
      typeof o.attributePrefix !== 'string' ||
      o.attributePrefix.length === 0 ||
      o.attributePrefix.length > 8 ||
      /[\s<>&"']/u.test(o.attributePrefix)
    ) {
      throw new FormatImportError(tr('adapter.xmlAttrPrefix'));
    }
    out.attributePrefix = o.attributePrefix;
  }
  if (o.separator !== undefined) {
    if (typeof o.separator !== 'string' || o.separator.length !== 1) {
      throw new FormatImportError(tr('adapter.xmlSeparator'));
    }
    out.separator = o.separator;
  }
  if (o.maxDepth !== undefined) {
    if (typeof o.maxDepth !== 'number' || !Number.isInteger(o.maxDepth) || o.maxDepth < 0 || o.maxDepth > HARD_MAX_DEPTH) {
      throw new FormatImportError(tr('adapter.xmlMaxDepth', { max: HARD_MAX_DEPTH }));
    }
    out.maxDepth = o.maxDepth;
  }
  return out;
}

/**
 * Refuses DOCTYPE-based attacks before the parser ever sees the text:
 * any entity declaration, and any external DTD (SYSTEM/PUBLIC).
 * A bare internal-subset-free DOCTYPE (e.g. `<!DOCTYPE root>`) passes.
 */
function assertSafeDoctype(text: string, locale: Locale = 'en'): void {
  const tr = makeTr(locale);
  if (/<!ENTITY\b/i.test(text)) {
    throw new FormatImportError(
      tr('adapter.xmlEntitiesRefused'),
    );
  }
  const doctype = text.match(/<!DOCTYPE[\s\S]*?>/i);
  if (doctype && /\b(SYSTEM|PUBLIC)\b/i.test(doctype[0])) {
    throw new FormatImportError(
      tr('adapter.xmlExternalDtd'),
    );
  }
}

function assertXmlSize(text: string, locale: Locale = 'en'): void {
  const tr = makeTr(locale);
  if (text.length > MAX_INPUT_CHARS) {
    throw new FormatImportError(
      tr('adapter.xmlTooLarge'),
    );
  }
}

function validateWellFormed(text: string, locale: Locale = 'en'): void {
  const tr = makeTr(locale);
  let result: ReturnType<typeof XMLValidator.validate>;
  try {
    result = XMLValidator.validate(text);
  } catch (err) {
    throw new FormatImportError(
      tr('adapter.xmlInvalid', { message: err instanceof Error ? err.message : 'could not be validated.' }),
    );
  }
  if (result !== true) {
    const e = result.err;
    throw new FormatImportError(tr('adapter.xmlInvalidAt', { line: e.line, column: e.col, message: e.msg }));
  }
}

function makeParser(attributePrefix: string): XMLParser {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: attributePrefix,
    textNodeName: '#text',
    removeNSPrefix: false,
    // Safe only because entity declarations are refused above: this
    // expands predefined entities (&amp; …) which are linear/bounded.
    processEntities: true,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    maxNestedTags: 256,
  });
}

function parseXmlText(text: string, attributePrefix: string, locale: Locale = 'en'): unknown {
  const tr = makeTr(locale);
  try {
    return makeParser(attributePrefix).parse(text) as unknown;
  } catch (err) {
    if (err instanceof RangeError) {
      throw new FormatImportError(tr('adapter.xmlTooDeep'));
    }
    throw new FormatImportError(
      tr('adapter.xmlInvalid', {
        message: err instanceof Error ? err.message : 'could not be parsed.',
      }),
    );
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

interface RootInfo {
  /** Root element local name as written (prefix kept). */
  rootName: string;
  rootValue: Record<string, unknown>;
  namespaces: { prefix: string; uri: string }[];
}

function rootElementOf(tree: unknown, attributePrefix = '@'): RootInfo | null {
  if (!isRecord(tree)) return null;
  for (const key of Object.keys(tree)) {
    if (key.startsWith('?') || key.startsWith('#')) continue;
    const value = tree[key];
    if (!isRecord(value) && typeof value !== 'string') continue;
    const obj = isRecord(value) ? value : { '#text': value };
    const namespaces: { prefix: string; uri: string }[] = [];
    for (const attrKey of Object.keys(obj)) {
      if (!attrKey.startsWith(attributePrefix)) continue;
      const local = attrKey.slice(attributePrefix.length);
      if (local === 'xmlns') {
        namespaces.push({ prefix: '', uri: String(obj[attrKey]) });
      } else if (local.startsWith('xmlns:')) {
        namespaces.push({ prefix: local.slice('xmlns:'.length), uri: String(obj[attrKey]) });
      }
    }
    return { rootName: key, rootValue: obj, namespaces };
  }
  return null;
}

/** Decodes numeric character references; invalid code points → U+FFFD. */
function decodeNumericRefs(s: string, stats: { invalid: number }): string {
  if (!s.includes('&#')) return s;
  return s.replace(/&#(\d+);|&#[xX]([0-9a-fA-F]+);/g, (_m, dec: string | undefined, hex: string | undefined) => {
    const cp = dec !== undefined ? Number(dec) : parseInt(hex!, 16);
    const valid =
      cp === 0x9 || cp === 0xa || cp === 0xd ||
      (cp >= 0x20 && cp <= 0xd7ff) ||
      (cp >= 0xe000 && cp <= 0xfffd) ||
      (cp >= 0x10000 && cp <= 0x10ffff);
    if (!valid) {
      stats.invalid++;
      return '\uFFFD';
    }
    return String.fromCodePoint(cp);
  });
}

/**
 * Deep-clean a parsed XML value for flattening: decode numeric refs,
 * drop whitespace-only `#text` formatting artifacts (when siblings
 * exist), and drop xmlns declaration attributes (kept as metadata).
 * Iterative; enforces the element/node cap.
 */
function cleanXmlValue(
  value: unknown,
  attributePrefix: string,
  stats: { invalid: number; nodes: number },
  locale: Locale = 'en',
): unknown {
  const tr = makeTr(locale);
  const root: { out: unknown } = { out: undefined };
  const stack: { in: unknown; assign: (v: unknown) => void }[] = [
    {
      in: value,
      assign: (v) => {
        root.out = v;
      },
    },
  ];
  while (stack.length > 0) {
    const { in: v, assign } = stack.pop()!;
    stats.nodes++;
    if (stats.nodes > MAX_ELEMENTS) {
      throw new FormatImportError(
        tr('adapter.xmlTooManyElements'),
      );
    }
    if (typeof v === 'string') {
      assign(decodeNumericRefs(v, stats));
      continue;
    }
    if (Array.isArray(v)) {
      const arr: unknown[] = new Array(v.length);
      assign(arr);
      for (let i = v.length - 1; i >= 0; i--) {
        const idx = i;
        stack.push({ in: v[idx], assign: (x) => { arr[idx] = x; } });
      }
      continue;
    }
    if (isRecord(v)) {
      const out: Record<string, unknown> = {};
      assign(out);
      const rawKeys = Object.keys(v).filter((k) => {
        if (!k.startsWith(attributePrefix)) return true;
        const local = k.slice(attributePrefix.length);
        return local !== 'xmlns' && !local.startsWith('xmlns:');
      });
      // fast-xml-parser emits attributes after children; columns read
      // naturally with attributes first (stable within each group).
      const keys = [
        ...rawKeys.filter((k) => k.startsWith(attributePrefix)),
        ...rawKeys.filter((k) => !k.startsWith(attributePrefix)),
      ];
      const hasSiblings = keys.some((k) => k !== '#text');
      for (let i = keys.length - 1; i >= 0; i--) {
        const key = keys[i]!;
        stack.push({
          in: v[key],
          assign: (x) => {
            if (key === '#text' && hasSiblings && typeof x === 'string' && x.trim() === '') {
              return; // formatting whitespace between elements
            }
            out[key] = x;
          },
        });
      }
      continue;
    }
    assign(v);
  }
  return root.out;
}

interface RecordCandidate {
  path: string;
  segments: string[];
  count: number;
  /** 'object' when elements carry structure (attrs/children/text). */
  kind: 'object' | 'scalar';
}

/** Finds repeated-element paths (record candidates) under the root. */
function findRecordCandidates(
  rootValue: Record<string, unknown>,
  attributePrefix: string,
  stats: { nodes: number },
  locale: Locale = 'en',
): RecordCandidate[] {
  const tr = makeTr(locale);
  const candidates: RecordCandidate[] = [];
  const stack: { value: unknown; segments: string[]; depth: number }[] = [
    { value: rootValue, segments: [], depth: 0 },
  ];
  while (stack.length > 0) {
    const { value, segments, depth } = stack.pop()!;
    stats.nodes++;
    if (stats.nodes > MAX_ELEMENTS) {
      throw new FormatImportError(
        tr('adapter.xmlTooManyElements'),
      );
    }
    if (Array.isArray(value)) {
      if (value.length > 0 && segments.length > 0) {
        candidates.push({
          path: segments.join('/'),
          segments,
          count: value.length,
          kind: value.some((el) => isRecord(el)) ? 'object' : 'scalar',
        });
      }
      // Descend into the first element to find deeper candidates.
      if (depth < 8 && value.length > 0) {
        stack.push({ value: value[0], segments, depth: depth + 1 });
      }
      continue;
    }
    if (isRecord(value) && depth < 8) {
      for (const key of Object.keys(value)) {
        if (key.startsWith(attributePrefix) || key.startsWith('#') || key.startsWith('?')) continue;
        stack.push({ value: value[key], segments: [...segments, key], depth: depth + 1 });
      }
    }
  }
  // Rank: structural (object) candidates first — a repeated leaf like
  // <tag> is a field, not a record — then count>=2, then SHALLOWER
  // (records normally live near the root), then larger, then stable.
  return candidates
    .map((c, i) => ({ c, i }))
    .sort(
      (a, b) =>
        Number(b.c.kind === 'object') - Number(a.c.kind === 'object') ||
        Number(b.c.count >= 2) - Number(a.c.count >= 2) ||
        a.c.segments.length - b.c.segments.length ||
        b.c.count - a.c.count ||
        a.i - b.i,
    )
    .map(({ c }) => c);
}

/**
 * Automatic record choice: best structural repeated candidate; else a
 * single element child wrapper (`<root><item>…` with one record);
 * else the root element itself.
 */
function pickAutoCandidate(
  rootValue: Record<string, unknown>,
  attributePrefix: string,
  candidates: RecordCandidate[],
): RecordCandidate {
  const structural = candidates.find((c) => c.kind === 'object');
  if (structural) return structural;
  const elementKeys = Object.keys(rootValue).filter(
    (k) =>
      !k.startsWith(attributePrefix) &&
      !k.startsWith('#') &&
      !k.startsWith('?') &&
      !(k.slice(attributePrefix.length) === 'xmlns') &&
      !k.slice(attributePrefix.length).startsWith('xmlns:'),
  );
  if (elementKeys.length === 1) {
    const key = elementKeys[0]!;
    const v = rootValue[key];
    if (isRecord(v)) {
      return { path: key, segments: [key], count: 1, kind: 'object' };
    }
  }
  return candidates[0] ?? { path: '', segments: [], count: 1, kind: 'object' };
}

function baseName(fileName: string): string {
  return fileName.replace(/\.xml$/i, '') || 'SheetSlicer data';
}

function getText(input: ParseInput, locale: Locale = 'en'): string {
  const text =
    input.text ?? (input.bytes ? new TextDecoder().decode(input.bytes) : undefined);
  if (text === undefined) {
    throw new FormatImportError(makeTr(locale)('adapter.xmlNeedText'));
  }
  return text.replace(/^\uFEFF/, '');
}

/** Normalises one record element value into a flattenable object. */
function normalizeRecord(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value;
  if (typeof value === 'string') return { '#text': value };
  return { '#text': value === null || value === undefined ? '' : String(value) };
}

export class XmlImportAdapter implements ImportAdapter {
  readonly id = 'xml' as const;
  readonly labelKey = 'format.xml';
  readonly extensions = ['.xml'] as const;
  readonly mimeTypes = ['text/xml', 'application/xml'] as const;

  async probe(input: FormatFileInput): Promise<ProbeResult> {
    const locale: Locale = input.locale ?? 'en';
    const tr = makeTr(locale);
    const text = getText({ fileName: input.fileName, bytes: input.bytes }, locale);
    assertXmlSize(text, locale);
    assertSafeDoctype(text, locale);
    validateWellFormed(text, locale);
    const tree = parseXmlText(text, '@', locale);
    const rootInfo = rootElementOf(tree, '@');
    if (!rootInfo) {
      throw new FormatImportError(tr('adapter.xmlNoRoot'));
    }
    const stats = { nodes: 0 };
    const found = findRecordCandidates(rootInfo.rootValue, '@', stats, locale);
    const best = pickAutoCandidate(rootInfo.rootValue, '@', found);
    const candidates: RecordCandidate[] = found.some((c) => c.path === best.path)
      ? found
      : [best, ...found];
    const counts: Record<string, number> = {};
    for (const c of candidates) counts[c.path] = c.count;
    return {
      format: 'xml',
      displayName: baseName(input.fileName),
      sheets: [{ name: baseName(input.fileName) }],
      recordCandidates: candidates.map((c) => c.path),
      recordCandidateCounts: counts,
      warnings: [
        `${best.count} record${best.count === 1 ? '' : 's'} detected under "${best.path === '' ? rootInfo.rootName : best.path}".`,
      ],
    };
  }

  async parse(input: ParseInput, hooks?: AdapterHooks): Promise<ImportResult> {
    throwIfAborted(hooks?.signal);
    const opts = validateXmlOptions(input.options);
    const locale: Locale = opts.locale ?? 'en';
    const tr = makeTr(locale);
    const attributePrefix = opts.attributePrefix ?? '@';
    const separator = opts.separator ?? '.';
    const maxDepth = opts.maxDepth ?? 16;
    const text = getText(input, locale);
    assertXmlSize(text, locale);
    assertSafeDoctype(text, locale);
    validateWellFormed(text, locale);
    throwIfAborted(hooks?.signal);

    const tree = parseXmlText(text, attributePrefix, locale);
    const rootInfo = rootElementOf(tree, attributePrefix);
    if (!rootInfo) {
      throw new FormatImportError(tr('adapter.xmlNoRoot'));
    }

    // Resolve records.
    const recordPath = opts.recordPath;
    let recordValues: unknown[];
    let recordElementName: string;
    if (recordPath === undefined || recordPath === '') {
      if (recordPath === '') {
        recordValues = [rootInfo.rootValue];
        recordElementName = rootInfo.rootName;
      } else {
        // Auto: best candidate by the probe ranking (structural
        // repeated elements, else single-child wrapper, else root).
        const stats = { nodes: 0 };
        const found = findRecordCandidates(rootInfo.rootValue, attributePrefix, stats, locale);
        const best = pickAutoCandidate(rootInfo.rootValue, attributePrefix, found);
        if (best.segments.length === 0) {
          recordValues = [rootInfo.rootValue];
          recordElementName = rootInfo.rootName;
        } else {
          const atPath = getAtPath(rootInfo.rootValue, best.segments);
          recordValues = Array.isArray(atPath) ? atPath : [atPath];
          recordElementName = best.segments[best.segments.length - 1] ?? rootInfo.rootName;
        }
      }
    } else {
      const segments = recordPath.split('/').filter((s) => s !== '');
      const foundValue = getAtPath(rootInfo.rootValue, segments);
      if (foundValue === undefined) {
        throw new FormatImportError(tr('adapter.xmlPathMissing', { path: recordPath }));
      }
      recordValues = Array.isArray(foundValue) ? foundValue : [foundValue];
      recordElementName = segments[segments.length - 1] ?? rootInfo.rootName;
    }

    const warnings: string[] = [];
    if (text.includes('<!--')) {
      warnings.push(tr('adapter.xmlComments'));
    }

    // Clean + flatten records in chunks (abort-aware).
    const stats = { invalid: 0, nodes: 0 };
    const cleaned: Record<string, unknown>[] = [];
    for (let i = 0; i < recordValues.length; i++) {
      if (i > 0 && i % CHUNK === 0) {
        throwIfAborted(hooks?.signal);
        hooks?.onProgress?.({ done: i, total: recordValues.length, label: recordElementName });
      }
      const cleanedValue = cleanXmlValue(recordValues[i], attributePrefix, stats, locale);
      cleaned.push(normalizeRecord(cleanedValue));
    }
    if (stats.invalid > 0) {
      warnings.push(tr('adapter.xmlInvalidRefs', { count: stats.invalid }));
    }

    let grid: ReturnType<typeof flattenRecordsToGrid>;
    try {
      grid = flattenRecordsToGrid(cleaned, {
        separator,
        maxDepth,
        arrayHandling: 'json-string',
        maxColumns: MAX_COLUMNS,
      });
    } catch (err) {
      if (err instanceof RangeError) {
        throw new FormatImportError(
          tr('adapter.xmlTooManyColumns', { max: MAX_COLUMNS }),
        );
      }
      throw err;
    }
    if (grid.truncatedPaths > 0) {
      warnings.push(tr('adapter.xmlTruncated', { count: grid.truncatedPaths }));
    }

    // Namespaces: root declarations + any record-level declarations.
    const namespaces = new Map<string, string>();
    for (const ns of rootInfo.namespaces) namespaces.set(ns.prefix, ns.uri);
    for (const rec of recordValues) {
      if (!isRecord(rec)) continue;
      for (const key of Object.keys(rec)) {
        if (!key.startsWith(attributePrefix)) continue;
        const local = key.slice(attributePrefix.length);
        if (local === 'xmlns') {
          const uri = String(rec[key]);
          if (!namespaces.has('') && uri) namespaces.set('', uri);
        } else if (local.startsWith('xmlns:')) {
          const prefix = local.slice('xmlns:'.length);
          const uri = String(rec[key]);
          if (!namespaces.has(prefix)) namespaces.set(prefix, uri);
        }
      }
    }

    const source: SheetSourceMetadata = {
      format: 'xml',
      rootElement: rootInfo.rootName,
      recordElement: recordElementName,
      attributePrefix,
      flattenSeparator: separator,
      ...(namespaces.size > 0
        ? { namespaces: [...namespaces.entries()].map(([prefix, uri]) => ({ prefix, uri })) }
        : {}),
    };

    const name = baseName(input.fileName);
    const sheet: ImportSheetResult = {
      name,
      labels: dedupeLabels(grid.columns.map((c) => c.path)),
      dataRows: grid.rows,
      columnSources: grid.columns.map((c) => ({
        path: c.path,
        kind:
          c.entryKind === 'json'
            ? 'json'
            : c.segments[c.segments.length - 1]!.startsWith(attributePrefix)
              ? 'attribute'
              : c.segments[c.segments.length - 1] === '#text'
                ? 'text'
                : 'value',
      })),
      source,
    };

    hooks?.onProgress?.({ done: recordValues.length, total: recordValues.length, label: recordElementName });
    return {
      format: 'xml',
      sheets: [sheet],
      warnings,
      failedSheets: [],
      totalCells: sheet.dataRows.length * Math.max(1, sheet.labels.length),
    };
  }
}

function getAtPath(root: unknown, segments: string[]): unknown {
  let cur: unknown = root;
  for (const seg of segments) {
    if (isRecord(cur) && Object.prototype.hasOwnProperty.call(cur, seg)) cur = cur[seg];
    else return undefined;
  }
  return cur;
}

export class XmlExportAdapter implements ExportAdapter {
  readonly id = 'xml' as const;
  readonly fileExtension = '.xml';
  readonly mimeType = 'application/xml;charset=utf-8';
  readonly supportsMultiSheet = true;

  async build(
    sheets: XmlSheetInput[],
    options: ExportOptionsFor<'xml'>,
    hooks?: AdapterHooks,
  ): Promise<Blob> {
    throwIfAborted(hooks?.signal);
    const tr = makeTr(options.locale ?? 'en');
    if (sheets.length === 0) {
      throw new FormatExportError(tr('adapter.xmlExportNeedsSheet'));
    }
    const separator = options.flattenSeparator ?? '.';
    if (separator.length !== 1) {
      throw new FormatExportError(tr('adapter.xmlSeparatorExport'));
    }
    const emptyAs: 'omit' | 'empty' =
      options.emptyAs ?? (sheets[0]?.source?.format === 'xml' ? 'empty' : 'omit');
    let text: string;
    try {
      text = buildXmlDocument(
        sheets,
        {
          ...(options.rootElement !== undefined ? { rootElement: options.rootElement } : {}),
          ...(options.recordElement !== undefined ? { recordElement: options.recordElement } : {}),
          pretty: options.pretty ?? true,
          separator,
          emptyAs,
        },
        {
          ...(hooks?.signal ? { signal: hooks.signal } : {}),
          ...(hooks?.onWarning ? { onWarning: hooks.onWarning } : {}),
          onProgress: (done, total) => hooks?.onProgress?.({ done, total }),
        },
      );
    } catch (err) {
      if (hooks?.signal?.aborted) throw new ImportCancelledError();
      throw new FormatExportError(
        tr('adapter.xmlExportFailed', {
          message: err instanceof Error ? err.message : 'could not serialise the data.',
        }),
      );
    }
    throwIfAborted(hooks?.signal);
    return new Blob([text], { type: this.mimeType });
  }
}

/** Lazily registers XML adapters (keeps fast-xml-parser out of the main bundle). */
export async function ensureXmlAdaptersRegistered(): Promise<void> {
  const {
    hasImportAdapter,
    hasExportAdapter,
    registerImportAdapter,
    registerExportAdapter,
  } = await import('./registry.js');
  if (!hasImportAdapter('xml')) registerImportAdapter(new XmlImportAdapter());
  if (!hasExportAdapter('xml')) registerExportAdapter(new XmlExportAdapter());
}

export { joinPath as joinXmlPath, splitPath as splitXmlPath };
