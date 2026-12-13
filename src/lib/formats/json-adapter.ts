/**
 * JSON import/export adapter (0.5.0 Fase 3) — native JSON.parse /
 * JSON.stringify only; no dependency. Structure is normalised into
 * the shared grid through `flatten.ts`:
 *
 *  - root array of objects  → one row per element (default)
 *  - root array of primitives → single 'value' column (primitiveArray)
 *  - root object with an array under `data` (or a chosen rootPath)
 *    → records from that array; other root keys are NOT imported and
 *    a warning says so (no silent loss)
 *  - single root object (no rootPath) → one record
 *  - top-level primitive/null → FormatImportError (not tabular)
 *
 * Safety: size/node/depth guards, iterative flattening, prototype-safe
 * unflattening, parse errors reported with line/column when the
 * engine provides a position, AbortSignal checked between records.
 * Parsed JSON is data only — never evaluated, never injected as HTML.
 */
import { dedupeLabels, parseBoolean, parseNumber } from '../data-engine.js';
import { translate, type Locale } from '../i18n.js';
import type { Column, SheetSourceMetadata } from '../types.js';
import { sanitizeSheetName, uniqueSheetName } from '../workbook.js';
import {
  flattenRecord,
  joinPath,
  splitPath,
  unflattenEntries,
  HARD_MAX_DEPTH,
  type ArrayHandling,
  type FlattenEntry,
} from './flatten.js';
import {
  FormatExportError,
  FormatImportError,
  throwIfAborted,
  type AdapterHooks,
  type ExportAdapter,
  type ExportOptionsFor,
  type ExportSheetInput,
  type FormatFileInput,
  type ImportAdapter,
  type ImportResult,
  type ImportSheetResult,
  type ParseInput,
  type ProbeResult,
} from './types.js';

const MAX_INPUT_CHARS = 100 * 1024 * 1024;
const MAX_COLUMNS = 512;
const MAX_NODES = 5_000_000;
const CHUNK_RECORDS = 1_000;

export interface JsonParseOptions {
  /** Escaped dot-path to the records array/object ('' = root). Auto: root array, else `data`, else single record. */
  rootPath?: string;
  separator?: string;
  maxDepth?: number;
  arrayHandling?: ArrayHandling;
  /** UI locale for localised errors/warnings (0.5.0 Fase 8). */
  locale?: Locale;
}

type TrFn = (
  key: Parameters<typeof translate>[1],
  params?: Record<string, string | number>,
) => string;

function makeTr(locale: Locale): TrFn {
  return (key, params) => translate(locale, key, params);
}

function localeOf(raw: unknown): Locale {
  const l = (raw as { locale?: unknown } | null)?.locale;
  return l === 'nl' || l === 'de' || l === 'fr' ? l : 'en';
}

function validateJsonOptions(raw: unknown): JsonParseOptions {
  const locale = localeOf(raw);
  const tr = makeTr(locale);
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== 'object') {
    throw new FormatImportError(tr('adapter.jsonOptionsObject'));
  }
  const o = raw as Record<string, unknown>;
  const out: JsonParseOptions = {};
  if (o.locale !== undefined) out.locale = locale;
  if (o.rootPath !== undefined) {
    if (typeof o.rootPath !== 'string') {
      throw new FormatImportError(tr('adapter.jsonRootPathType'));
    }
    out.rootPath = o.rootPath;
  }
  if (o.separator !== undefined) {
    if (typeof o.separator !== 'string' || o.separator.length !== 1) {
      throw new FormatImportError(tr('adapter.jsonSeparator'));
    }
    out.separator = o.separator;
  }
  if (o.maxDepth !== undefined) {
    if (typeof o.maxDepth !== 'number' || !Number.isInteger(o.maxDepth) || o.maxDepth < 0 || o.maxDepth > HARD_MAX_DEPTH) {
      throw new FormatImportError(tr('adapter.jsonMaxDepth', { max: HARD_MAX_DEPTH }));
    }
    out.maxDepth = o.maxDepth;
  }
  if (o.arrayHandling !== undefined) {
    if (
      o.arrayHandling !== 'json-string' &&
      o.arrayHandling !== 'expand-safe' &&
      o.arrayHandling !== 'separate-sheet'
    ) {
      throw new FormatImportError(tr('adapter.jsonArrayHandling'));
    }
    out.arrayHandling = o.arrayHandling;
  }
  return out;
}

function baseName(fileName: string): string {
  return fileName.replace(/\.json$/i, '') || 'SheetSlicer data';
}

/** Locates a parse error position as 1-based line/column. */
function describeParseError(text: string, err: unknown, locale: Locale): string {
  const tr = makeTr(locale);
  const message = err instanceof Error ? err.message : String(err);
  const lineCol = (pos: number) => {
    const before = text.slice(0, pos);
    return { line: before.split('\n').length, column: pos - before.lastIndexOf('\n') };
  };
  // Exact position when the engine reports one (older V8 style).
  const posMatch = message.match(/position\s+(\d+)/i);
  if (posMatch) {
    const { line, column } = lineCol(Math.min(Number(posMatch[1]), text.length));
    return tr('adapter.jsonInvalidAt', { line, column, message });
  }
  // Modern V8 omits the position: fall back to the first occurrence of
  // the offending token named in the message. Approximate by design
  // (labelled "near") — better than no location at all.
  const tokenMatch = message.match(/Unexpected token '(.?)'/);
  if (tokenMatch) {
    const idx = text.indexOf(tokenMatch[1]!);
    if (idx >= 0) {
      const { line, column } = lineCol(idx);
      return tr('adapter.jsonInvalidNear', { line, column, message });
    }
  }
  return tr('adapter.jsonInvalid', { message });
}

function parseJsonText(text: string, locale: Locale = 'en'): unknown {
  const tr = makeTr(locale);
  if (text.length > MAX_INPUT_CHARS) {
    throw new FormatImportError(tr('adapter.jsonTooLarge'));
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (err) {
    if (err instanceof RangeError) {
      throw new FormatImportError(tr('adapter.jsonTooDeep'));
    }
    throw new FormatImportError(describeParseError(text, err, locale));
  }
}

/** Iterative node counter (no recursion on hostile depth). */
function countNodes(root: unknown): number {
  let count = 0;
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const v = stack.pop();
    count++;
    if (count > MAX_NODES) return count;
    if (Array.isArray(v)) {
      for (const item of v) stack.push(item);
    } else if (v !== null && typeof v === 'object') {
      for (const key of Object.keys(v)) stack.push((v as Record<string, unknown>)[key]);
    }
  }
  return count;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Normalises one array element into a record for flattening. */
function normalizeElement(el: unknown): Record<string, unknown> {
  if (isRecord(el)) return el;
  return { value: el };
}

interface RootResolution {
  records: unknown[];
  rootPathUsed: string;
  primitiveArray: boolean;
  ignoredRootKeys: string[];
}

function resolveRoot(root: unknown, rootPathOpt: string | undefined, locale: Locale = 'en'): RootResolution {
  const tr = makeTr(locale);
  if (root === null || typeof root !== 'object') {
    throw new FormatImportError(
      tr('adapter.jsonPrimitiveTop'),
    );
  }
  if (rootPathOpt === '') {
    // Explicit root choice (wizard): array → its elements; object → the
    // object itself as one record. No `data` preference — the user chose.
    if (Array.isArray(root)) {
      return {
        records: root,
        rootPathUsed: '',
        primitiveArray: root.length > 0 && root.every((el) => !isRecord(el)),
        ignoredRootKeys: [],
      };
    }
    return { records: [root], rootPathUsed: '', primitiveArray: false, ignoredRootKeys: [] };
  }
  if (rootPathOpt !== undefined) {
    const segments = splitPath(rootPathOpt, '.');
    let cur: unknown = root;
    for (const seg of segments) {
      if (isRecord(cur) && Object.prototype.hasOwnProperty.call(cur, seg)) cur = cur[seg];
      else if (Array.isArray(cur) && /^\d+$/.test(seg)) cur = cur[Number(seg)];
      else throw new FormatImportError(tr('adapter.jsonPathMissing', { path: rootPathOpt }));
    }
    if (Array.isArray(cur)) {
      return {
        records: cur,
        rootPathUsed: rootPathOpt,
        primitiveArray: cur.every((el) => !isRecord(el)),
        ignoredRootKeys: [],
      };
    }
    if (isRecord(cur)) {
      return { records: [cur], rootPathUsed: rootPathOpt, primitiveArray: false, ignoredRootKeys: [] };
    }
    throw new FormatImportError(tr('adapter.jsonPathNotRecords', { path: rootPathOpt }));
  }

  if (Array.isArray(root)) {
    return {
      records: root,
      rootPathUsed: '',
      primitiveArray: root.length > 0 && root.every((el) => !isRecord(el)),
      ignoredRootKeys: [],
    };
  }

  // Keyed multi-sheet objects (Fase 9 fix): every top-level value is an
  // array → caller imports one worksheet per key (handled in parse()).
  // Detected here via the sentinel rootPathUsed marker below.
  const obj = root as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length > 0 && keys.every((k) => Array.isArray(obj[k])) && !('data' in obj)) {
    return { records: [], rootPathUsed: '__keyed__', primitiveArray: false, ignoredRootKeys: [] };
  }
  // Root object without explicit path: prefer a `data` array.
  if (Array.isArray(obj.data)) {
    return {
      records: obj.data,
      rootPathUsed: 'data',
      primitiveArray: obj.data.length > 0 && obj.data.every((el) => !isRecord(el)),
      ignoredRootKeys: Object.keys(obj).filter((k) => k !== 'data'),
    };
  }
  return { records: [obj], rootPathUsed: '', primitiveArray: false, ignoredRootKeys: [] };
}

/** Candidate root paths for the import configuration UI. */
export function jsonRootCandidates(root: unknown): string[] {
  const candidates: string[] = [];
  if (Array.isArray(root)) return [''];
  if (!isRecord(root)) return [];
  candidates.push('');
  for (const key of Object.keys(root)) {
    const v = root[key];
    if (Array.isArray(v)) candidates.push(joinPath([key], '.'));
  }
  // One extra level: objects wrapping a records array, e.g. {result:{items:[...]}}.
  for (const key of Object.keys(root)) {
    const v = root[key];
    if (isRecord(v)) {
      for (const inner of Object.keys(v)) {
        if (Array.isArray(v[inner])) candidates.push(joinPath([key, inner], '.'));
      }
    }
  }
  return candidates;
}

interface BuiltSheet {
  labels: string[];
  dataRows: string[][];
  /** Per-column source paths aligned with labels ('' when none). */
  sourcePaths: string[];
  sourceKinds: ('value' | 'json')[];
}

function buildSheetFromRecords(
  locale: Locale,
  records: Record<string, unknown>[],
  options: Required<Pick<JsonParseOptions, 'separator' | 'maxDepth' | 'arrayHandling'>>,
  hooks?: AdapterHooks,
  progressLabel?: string,
): { main: BuiltSheet; separate: { keyPath: string; segments: string[]; items: unknown[] }[]; truncated: number; nullsPresent: boolean } {
  const columnIndex = new Map<string, number>();
  const paths: string[] = [];
  const kinds: ('value' | 'json')[] = [];
  const rows: string[][] = [];
  const separateByPath = new Map<string, { segments: string[]; items: unknown[] }>();
  let truncated = 0;
  let nullsPresent = false;

  for (let r = 0; r < records.length; r++) {
    if (r > 0 && r % CHUNK_RECORDS === 0) {
      throwIfAborted(hooks?.signal);
      hooks?.onProgress?.({ done: r, total: records.length, label: progressLabel });
    }
    const flat = flattenRecord(records[r], options);
    truncated += flat.truncatedPaths;
    for (const sep of flat.separateArrays) {
      const existing = separateByPath.get(sep.path);
      if (existing) {
        existing.items.push(...sep.items.map((item) => ({ __parentIndex: r + 1, item })));
      } else {
        separateByPath.set(sep.path, {
          segments: sep.segments,
          items: sep.items.map((item) => ({ __parentIndex: r + 1, item })),
        });
      }
    }
    const row = new Array<string>(columnsWidth(columnIndex)).fill('');
    for (const entry of flat.entries) {
      if (entry.isNull) nullsPresent = true;
      let idx = columnIndex.get(entry.path);
      if (idx === undefined) {
        if (columnIndex.size >= MAX_COLUMNS) {
          throw new FormatImportError(
            makeTr(locale)('adapter.jsonTooManyColumns', { max: MAX_COLUMNS }),
          );
        }
        idx = columnIndex.size;
        columnIndex.set(entry.path, idx);
        paths.push(entry.path);
        kinds.push(entry.kind);
        for (const existingRow of rows) while (existingRow.length <= idx) existingRow.push('');
      }
      while (row.length <= idx) row.push('');
      row[idx] = entry.text;
    }
    // Rows built before later columns appeared were padded above; the
    // current row must be padded to final width at the end (done below).
    rows.push(row);
  }
  const width = columnIndex.size;
  for (const row of rows) {
    while (row.length < width) row.push('');
  }

  return {
    main: {
      labels: dedupeLabels([...paths]),
      dataRows: rows,
      sourcePaths: paths,
      sourceKinds: kinds,
    },
    separate: [...separateByPath.entries()].map(([keyPath, v]) => ({
      keyPath,
      segments: v.segments,
      items: v.items,
    })),
    truncated,
    nullsPresent,
  };
}

function columnsWidth(m: Map<string, unknown>): number {
  return m.size;
}

function sheetResult(
  name: string,
  built: BuiltSheet,
  source: SheetSourceMetadata,
): ImportSheetResult {
  return {
    name,
    labels: built.labels,
    dataRows: built.dataRows,
    columnSources: built.sourcePaths.map((path, i) => ({
      path,
      kind: built.sourceKinds[i] ?? 'value',
    })),
    source,
  };
}

export class JsonImportAdapter implements ImportAdapter {
  readonly id = 'json' as const;
  readonly labelKey = 'format.json';
  readonly extensions = ['.json'] as const;
  readonly mimeTypes = ['application/json'] as const;

  async probe(input: FormatFileInput): Promise<ProbeResult> {
    const text = new TextDecoder().decode(input.bytes);
    const root = parseJsonText(text.replace(/^\uFEFF/, ''), input.locale ?? 'en');
    const candidates = jsonRootCandidates(root);
    let recordCount: number | undefined;
    try {
      const resolved = resolveRoot(root, candidates.includes('data') ? 'data' : '', input.locale ?? 'en');
      recordCount = resolved.records.length;
    } catch {
      recordCount = undefined;
    }
    return {
      format: 'json',
      displayName: baseName(input.fileName),
      sheets: [{ name: baseName(input.fileName) }],
      recordCandidates: candidates,
      warnings:
        recordCount !== undefined
          ? [`${recordCount} record${recordCount === 1 ? '' : 's'} detected.`]
          : [],
    };
  }

  async parse(input: ParseInput, hooks?: AdapterHooks): Promise<ImportResult> {
    throwIfAborted(hooks?.signal);
    const opts = validateJsonOptions(input.options);
    const locale: Locale = opts.locale ?? 'en';
    const tr = makeTr(locale);
    const separator = opts.separator ?? '.';
    const maxDepth = opts.maxDepth ?? 16;
    const arrayHandling: ArrayHandling = opts.arrayHandling ?? 'json-string';
    const text =
      input.text ??
      (input.bytes ? new TextDecoder().decode(input.bytes) : undefined);
    if (text === undefined) {
      throw new FormatImportError(tr('adapter.jsonNeedText'));
    }
    const root = parseJsonText(text.replace(/^\uFEFF/, ''), locale);
    if (countNodes(root) > MAX_NODES) {
      throw new FormatImportError(
        tr('adapter.jsonTooManyNodes'),
      );
    }
    const resolved = resolveRoot(root, opts.rootPath, locale);
    throwIfAborted(hooks?.signal);

    // Keyed multi-sheet objects (Fase 9): one worksheet per top-level key.
    if (resolved.rootPathUsed === '__keyed__') {
      const obj = root as Record<string, unknown>;
      const keyedWarnings: string[] = [];
      const keyedSheets: ImportSheetResult[] = [];
      for (const key of Object.keys(obj)) {
        const rawRecords = obj[key] as unknown[];
        const keySource: SheetSourceMetadata = {
          format: 'json',
          rootPath: key,
          flattenSeparator: separator,
          arrayHandling,
          ...(rawRecords.length > 0 && rawRecords.every((el) => !isRecord(el))
            ? { primitiveArray: true }
            : {}),
        };
        if (rawRecords.length === 0) {
          keyedSheets.push({ name: key, labels: [], dataRows: [], columnSources: [], source: keySource });
          continue;
        }
        const built = buildSheetFromRecords(
          locale,
          rawRecords.map(normalizeElement),
          { separator, maxDepth, arrayHandling },
          hooks,
          baseName(input.fileName),
        );
        if (built.truncated > 0) {
          keyedWarnings.push(tr('adapter.jsonTruncated', { count: built.truncated }));
        }
        if (built.nullsPresent) keySource.nullsPresent = true;
        keyedSheets.push(sheetResult(key, built.main, keySource));
      }
      return {
        format: 'json',
        sheets: keyedSheets,
        warnings: keyedWarnings,
        failedSheets: [],
        totalCells: keyedSheets.reduce(
          (sum, s) => sum + s.dataRows.length * Math.max(1, s.labels.length),
          0,
        ),
      };
    }

    const warnings: string[] = [];
    if (resolved.ignoredRootKeys.length > 0) {
      warnings.push(tr('adapter.jsonIgnoredKeys', { path: resolved.rootPathUsed, keys: resolved.ignoredRootKeys.join(', ') }));
    }

    const records = resolved.records.map(normalizeElement);
    const name = baseName(input.fileName);
    const source: SheetSourceMetadata = {
      format: 'json',
      rootPath: resolved.rootPathUsed,
      flattenSeparator: separator,
      arrayHandling,
      ...(resolved.primitiveArray ? { primitiveArray: true } : {}),
    };

    if (records.length === 0) {
      warnings.push(tr('adapter.jsonEmptyArray'));
      hooks?.onProgress?.({ done: 0, total: 0, label: name });
      return {
        format: 'json',
        sheets: [{ name, labels: [], dataRows: [], source }],
        warnings,
        failedSheets: [],
        totalCells: 0,
      };
    }

    const built = buildSheetFromRecords(
      locale,
      records,
      { separator, maxDepth, arrayHandling },
      hooks,
      name,
    );
    if (built.truncated > 0) {
      warnings.push(tr('adapter.jsonTruncated', { count: built.truncated }));
    }
    if (built.nullsPresent) source.nullsPresent = true;

    const sheets: ImportSheetResult[] = [
      sheetResult(name, built.main, source),
    ];

    // Separate-sheet mode: one extra worksheet per nested array path.
    const usedNames: { id: string; name: string }[] = [{ id: 'main', name }];
    for (const sep of built.separate) {
      const elements = sep.items.map((entry) => {
        const e = entry as { __parentIndex: number; item: unknown };
        return { parentIndex: e.__parentIndex, item: normalizeElement(e.item) };
      });
      const sub = buildSheetFromRecords(
        locale,
        elements.map((e) => {
          const rec = e.item as Record<string, unknown>;
          return { __parentIndex: e.parentIndex, ...rec };
        }),
        { separator, maxDepth, arrayHandling: 'json-string' },
        hooks,
        name,
      );
      // Force the parent-index column first by rebuilding labels order:
      // flattenRecord emits __parentIndex first (insertion order), so
      // labels[0] is that column whenever items are records/values.
      const sheetName = uniqueSheetName(
        sanitizeSheetName(sep.segments[sep.segments.length - 1] ?? 'Array'),
        usedNames,
      );
      usedNames.push({ id: sep.keyPath, name: sheetName });
      sheets.push(
        sheetResult(sheetName, sub.main, {
          format: 'json',
          rootPath: sep.keyPath,
          flattenSeparator: separator,
          arrayHandling: 'json-string',
        }),
      );
      warnings.push(tr('adapter.jsonSeparateSheet', { path: sep.keyPath, name: sheetName, count: elements.length }));
    }

    hooks?.onProgress?.({ done: records.length, total: records.length, label: name });
    return {
      format: 'json',
      sheets,
      warnings,
      failedSheets: [],
      totalCells: sheets.reduce(
        (sum, s) => sum + s.dataRows.length * Math.max(1, s.labels.length),
        0,
      ),
    };
  }
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

type JsonEmptyAs = 'omit' | 'null' | 'empty-string';
const OMIT = Symbol('omit');

function convertCell(
  column: Column,
  text: string,
  emptyAs: JsonEmptyAs,
): unknown {
  if (text === '') {
    if (emptyAs === 'omit') return OMIT;
    if (emptyAs === 'null') return null;
    return '';
  }
  if (column.sourceKind === 'json') {
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed) as unknown;
      } catch {
        return text;
      }
    }
    return text;
  }
  if (column.type === 'number' || column.type === 'currency') {
    const n = parseNumber(text);
    return n !== null ? n : text;
  }
  if (column.type === 'boolean') {
    const b = parseBoolean(text);
    return b !== null ? b : text;
  }
  // Dates stay ISO strings (JSON has no date type); text stays verbatim.
  return text;
}

function recordFromRow(
  sheet: ExportSheetInput,
  row: string[],
  emptyAs: JsonEmptyAs,
  separator: string,
  onConflict: (path: string) => void,
): Record<string, unknown> {
  const entries: { segments: string[]; value: unknown }[] = [];
  sheet.columns.forEach((column, ci) => {
    const value = convertCell(column, row[ci] ?? '', emptyAs);
    if (value === OMIT) return;
    const segments =
      column.sourcePath !== undefined && column.sourcePath !== ''
        ? splitPath(column.sourcePath, separator)
        : [column.label];
    entries.push({ segments, value });
  });
  const { value, conflicts, conflictedEntries } = unflattenEntries(entries, separator);
  for (const c of conflicts) onConflict(c);
  // Losing columns (leaf-vs-parent or duplicate paths) are written as
  // flat literal keys so their values never silently vanish — unless
  // the flat key itself already exists at the top level (duplicate
  // paths), where the first value deterministically wins.
  for (const idx of conflictedEntries) {
    const entry = entries[idx]!;
    const key = joinPath(entry.segments, separator);
    if (Object.prototype.hasOwnProperty.call(value, key)) continue;
    Object.defineProperty(value, key, {
      value: entry.value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return value;
}

export class JsonExportAdapter implements ExportAdapter {
  readonly id = 'json' as const;
  readonly fileExtension = '.json';
  readonly mimeType = 'application/json;charset=utf-8';
  readonly supportsMultiSheet = true;

  async build(
    sheets: ExportSheetInput[],
    options: ExportOptionsFor<'json'>,
    hooks?: AdapterHooks,
  ): Promise<Blob> {
    throwIfAborted(hooks?.signal);
    const tr = makeTr(options.locale ?? 'en');
    if (sheets.length === 0) {
      throw new FormatExportError(tr('adapter.jsonExportNeedsSheet'));
    }
    const separator = options.flattenSeparator ?? '.';
    if (separator.length !== 1) {
      throw new FormatExportError(tr('adapter.jsonSeparatorExport'));
    }
    const multi = options.multiSheet;
    if (sheets.length > 1 && multi === undefined) {
      throw new FormatExportError(tr('adapter.jsonExportMultiChoice'));
    }
    const warnedConflicts = new Set<string>();
    const onConflict = (path: string) => {
      if (warnedConflicts.has(path)) return;
      warnedConflicts.add(path);
      hooks?.onWarning?.(tr('adapter.jsonConflict', { path }));
    };

    const emptyAsFor = (sheet: ExportSheetInput): JsonEmptyAs => {
      if (options.emptyAs !== undefined) return options.emptyAs;
      // JSON-sourced sheets keep nulls by default (Fase 3 metadata);
      // other sheets omit empty cells (0.4.0 grid semantics).
      return sheetSourceFormat(sheet) === 'json' ? 'null' : 'omit';
    };

    const buildRecords = (sheet: ExportSheetInput): unknown[] => {
      const emptyAs = emptyAsFor(sheet);
      // Primitive-array reconstruction (single 'value' column only).
      const meta = sheetSource(sheet);
      if (meta?.primitiveArray && sheet.columns.length === 1) {
        const col = sheet.columns[0]!;
        return sheet.rows.map((row) => {
          const v = convertCell(col, row[0] ?? '', 'null');
          return v === OMIT ? null : v;
        });
      }
      return sheet.rows.map((row, i) => {
        if (i > 0 && i % CHUNK_RECORDS === 0) throwIfAborted(hooks?.signal);
        return recordFromRow(sheet, row, emptyAs, separator, onConflict);
      });
    };

    let root: unknown;
    if (sheets.length === 1 || multi === 'active') {
      root = buildRecords(sheets[0]!);
      hooks?.onProgress?.({
        done: sheets[0]!.rows.length,
        total: sheets[0]!.rows.length,
        label: sheets[0]!.name,
      });
    } else {
      const pairs: [string, unknown][] = [];
      let total = 0;
      for (const sheet of sheets) {
        pairs.push([sheet.name, buildRecords(sheet)]);
        total += sheet.rows.length;
        throwIfAborted(hooks?.signal);
        hooks?.onProgress?.({ done: total, total, label: sheet.name });
      }
      root = Object.fromEntries(pairs);
    }

    throwIfAborted(hooks?.signal);
    let text: string;
    try {
      text = JSON.stringify(root, null, options.pretty ? 2 : 0) + '\n';
    } catch (err) {
      throw new FormatExportError(
        tr('adapter.jsonExportFailed', {
          message: err instanceof Error ? err.message : 'could not serialise the data.',
        }),
      );
    }
    return new Blob([text], { type: this.mimeType });
  }
}

function sheetSource(sheet: ExportSheetInput): SheetSourceMetadata | undefined {
  return sheet.source;
}
function sheetSourceFormat(sheet: ExportSheetInput): string | undefined {
  return sheetSource(sheet)?.format;
}
