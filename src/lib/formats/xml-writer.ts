/**
 * XML serializer (0.5.0 Fase 4) — deliberately hand-rolled instead of
 * fast-xml-builder: full control over name validation, attribute
 * escaping, namespace declarations and conflict fallbacks, matching
 * the codebase's Export Engine 2.0 philosophy. The parser dependency
 * is never used for writing.
 *
 * Safety guarantees:
 *  - Every element/attribute name is validated/sanitised (invalid
 *    characters become '_', collisions warn once per name).
 *  - Text and attribute values are escaped; characters that are
 *    illegal in XML 1.0 are replaced with U+FFFD (warned once).
 *  - Namespace prefixes used anywhere in the document are declared
 *    on the root; unknown prefixes get a generated URN plus a warning
 *    (data is preserved, never silently dropped).
 *  - Path conflicts (a column is both a value and a parent) fall back
 *    to a flat element named by the full path, with a warning.
 */
import type { Column, SheetSourceMetadata } from '../types.js';
import { joinPath, splitPath } from './flatten.js';

export interface XmlWriteOptions {
  rootElement?: string;
  recordElement?: string;
  pretty?: boolean;
  separator?: string;
  emptyAs?: 'omit' | 'empty';
}

export interface XmlSheetInput {
  name: string;
  columns: Column[];
  rows: string[][];
  source?: SheetSourceMetadata;
}

export interface XmlBuildHooks {
  signal?: AbortSignal;
  onWarning?: (message: string) => void;
  onProgress?: (doneRows: number, totalRows: number) => void;
}

interface XmlNode {
  name: string;
  attrs: Map<string, string>;
  children: XmlNode[];
  childByName: Map<string, XmlNode>;
  text: string | undefined;
}

const NAME_START = /^[\p{L}_]$/u;
const NAME_CHAR = /^[\p{L}\p{N}._-]$/u;

function newNode(name: string): XmlNode {
  return { name, attrs: new Map(), children: [], childByName: new Map(), text: undefined };
}

function isValidXmlCodePoint(cp: number): boolean {
  return (
    cp === 0x9 ||
    cp === 0xa ||
    cp === 0xd ||
    (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff)
  );
}

class XmlWriterContext {
  private warned = new Set<string>();
  invalidCharWarned = false;

  constructor(private hooks: XmlBuildHooks) {}

  warn(message: string): void {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    this.hooks.onWarning?.(message);
  }

  /** Replaces XML-1.0-illegal characters with U+FFFD (warned once). */
  cleanChars(s: string): string {
    let out = '';
    let changed = false;
    for (const ch of s) {
      const cp = ch.codePointAt(0) ?? 0xfffd;
      if (isValidXmlCodePoint(cp)) {
        out += ch;
      } else {
        out += '\uFFFD';
        changed = true;
      }
    }
    if (changed && !this.invalidCharWarned) {
      this.invalidCharWarned = true;
      this.warn('Some values contained characters that are illegal in XML; they were replaced with \uFFFD.');
    }
    return out;
  }

  /** Validates/sanitises one qualified name (`prefix:local` or `local`). */
  sanitizeName(raw: string): string {
    let cleaned = '';
    let colonUsed = false;
    for (const ch of raw) {
      if (ch === ':' && !colonUsed && cleaned !== '') {
        cleaned += ':';
        colonUsed = true;
        continue;
      }
      const atStart = cleaned === '' || cleaned === ':';
      const ok = atStart ? NAME_START.test(ch) : NAME_CHAR.test(ch);
      cleaned += ok ? ch : '_';
    }
    if (cleaned === '' || cleaned === ':') cleaned += '_';
    if (cleaned.endsWith(':')) cleaned += '_';
    if (cleaned !== raw) {
      this.warn(`Invalid XML name "${raw}" was written as "${cleaned}".`);
    }
    return cleaned;
  }

  escText(s: string): string {
    return this.cleanChars(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\r/g, '&#13;');
  }

  escAttr(s: string): string {
    return this.cleanChars(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;')
      .replace(/\t/g, '&#9;')
      .replace(/\n/g, '&#10;')
      .replace(/\r/g, '&#13;');
  }
}

function childNamed(parent: XmlNode, name: string): XmlNode {
  let child = parent.childByName.get(name);
  if (!child) {
    child = newNode(name);
    parent.childByName.set(name, child);
    parent.children.push(child);
  }
  return child;
}

/** Converts a parsed JSON-kind value into element node(s). */
function valueToNodes(
  ctx: XmlWriterContext,
  rawName: string,
  value: unknown,
): XmlNode[] {
  if (Array.isArray(value)) {
    const out: XmlNode[] = [];
    for (const item of value) out.push(...valueToNodes(ctx, rawName, item));
    return out;
  }
  const node = newNode(ctx.sanitizeName(rawName));
  if (value !== null && typeof value === 'object') {
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (key.startsWith('@')) {
        const attrName = ctx.sanitizeName(key.slice(1));
        if (attrName === 'xmlns' || attrName.startsWith('xmlns:')) continue;
        if (!node.attrs.has(attrName)) node.attrs.set(attrName, String(v ?? ''));
      } else if (key === '#text') {
        node.text = v === null ? '' : String(v);
      } else {
        for (const child of valueToNodes(ctx, key, v)) node.children.push(child);
      }
    }
    return [node];
  }
  node.text = value === null ? '' : String(value);
  return [node];
}

interface RowBuildContext {
  ctx: XmlWriterContext;
  separator: string;
  emptyAs: 'omit' | 'empty';
}

function recordNodeFromRow(
  sheet: XmlSheetInput,
  row: string[],
  recordNameRaw: string,
  rowCtx: RowBuildContext,
): XmlNode {
  const { ctx, separator, emptyAs } = rowCtx;
  const record = newNode(ctx.sanitizeName(recordNameRaw));
  const attributePrefix = sheet.source?.attributePrefix ?? '@';

  const fallbackNode = (fullSegments: string[]): XmlNode => {
    const flatName = ctx.sanitizeName(joinPath(fullSegments, separator));
    ctx.warn(
      `Column path "${joinPath(fullSegments, separator)}" conflicts with another column; it was exported as a flat element to avoid losing data.`,
    );
    return childNamed(record, flatName);
  };

  // Walks/creates parent elements for `parentSegs`; on a leaf-vs-parent
  // conflict returns the flat fallback node instead.
  const navigate = (parentSegs: string[], fullSegs: string[]): XmlNode => {
    let node = record;
    for (const seg of parentSegs) {
      const name = ctx.sanitizeName(seg);
      let child = node.childByName.get(name);
      if (!child) {
        if (node.text !== undefined && node.text !== '') {
          return fallbackNode(fullSegs);
        }
        child = childNamed(node, name);
      }
      if (child.text !== undefined && child.text !== '') {
        // A scalar value already sits where a parent element is needed.
        return fallbackNode(fullSegs);
      }
      node = child;
    }
    return node;
  };

  sheet.columns.forEach((column, ci) => {
    const text = row[ci] ?? '';
    if (text === '' && emptyAs === 'omit') return;
    const segments =
      column.sourcePath !== undefined && column.sourcePath !== ''
        ? splitPath(column.sourcePath, separator)
        : [column.label];
    const last = segments[segments.length - 1] ?? column.label;
    const parentSegs = segments.slice(0, -1);

    const isAttr =
      column.sourceKind === 'attribute' ||
      (column.sourceKind === undefined &&
        attributePrefix !== '' &&
        last.startsWith(attributePrefix));
    const isText = column.sourceKind === 'text' || last === '#text';

    if (isAttr) {
      const rawAttr = last.startsWith(attributePrefix) ? last.slice(attributePrefix.length) : last;
      const attrName = ctx.sanitizeName(rawAttr);
      if (attrName === 'xmlns' || attrName.startsWith('xmlns:')) {
        ctx.warn(`Attribute "${attrName}" is a namespace declaration and was skipped; declarations are managed by the exporter.`);
        return;
      }
      const parent = navigate(parentSegs, segments);
      if (parent.attrs.has(attrName)) {
        ctx.warn(`Duplicate attribute "${attrName}" was skipped (first value kept).`);
        return;
      }
      parent.attrs.set(attrName, text);
      return;
    }

    if (isText) {
      const parent = navigate(parentSegs, segments);
      if (parent.text !== undefined && parent.text !== '') {
        ctx.warn(`Duplicate text content for "${joinPath(segments, separator)}" was skipped (first value kept).`);
        return;
      }
      parent.text = text;
      return;
    }

    const parent = navigate(parentSegs, segments);
    if (column.sourceKind === 'json') {
      const trimmed = text.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          for (const node of valueToNodes(ctx, last, parsed)) parent.children.push(node);
          return;
        } catch {
          // fall through to plain text below
        }
      }
    }
    const leaf = newNode(ctx.sanitizeName(last));
    leaf.text = text;
    parent.children.push(leaf);
  });

  return record;
}

function pruneEmpty(node: XmlNode): boolean {
  node.children = node.children.filter((c) => !pruneEmpty(c));
  return node.attrs.size === 0 && (node.text === undefined || node.text === '') && node.children.length === 0;
}

function collectPrefixes(node: XmlNode, into: Set<string>): void {
  const add = (name: string) => {
    const idx = name.indexOf(':');
    if (idx > 0) into.add(name.slice(0, idx));
  };
  add(node.name);
  for (const attr of node.attrs.keys()) add(attr);
  for (const child of node.children) collectPrefixes(child, into);
}

function renderNode(ctx: XmlWriterContext, node: XmlNode, depth: number, pretty: boolean): string {
  const attrs = [...node.attrs.entries()]
    .map(([k, v]) => ` ${k}="${ctx.escAttr(v)}"`)
    .join('');
  const hasText = node.text !== undefined && node.text !== '';
  if (node.children.length === 0) {
    if (!hasText) return `<${node.name}${attrs}/>`;
    return `<${node.name}${attrs}>${ctx.escText(node.text!)}</${node.name}>`;
  }
  if (!pretty) {
    const inner =
      (hasText ? ctx.escText(node.text!) : '') +
      node.children.map((c) => renderNode(ctx, c, depth + 1, pretty)).join('');
    return `<${node.name}${attrs}>${inner}</${node.name}>`;
  }
  const indent = '  '.repeat(depth + 1);
  const closingIndent = '  '.repeat(depth);
  const parts: string[] = [];
  if (hasText) parts.push(`${indent}${ctx.escText(node.text!)}`);
  for (const child of node.children) parts.push(`${indent}${renderNode(ctx, child, depth + 1, pretty)}`);
  return `<${node.name}${attrs}>\n${parts.join('\n')}\n${closingIndent}</${node.name}>`;
}

/**
 * Builds a complete XML document from export sheets.
 * Single sheet: root > records. Multiple sheets: root > sheet elements > records.
 */
export function buildXmlDocument(
  sheets: XmlSheetInput[],
  options: XmlWriteOptions,
  hooks: XmlBuildHooks,
): string {
  const ctx = new XmlWriterContext(hooks);
  const separator = options.separator ?? '.';
  const pretty = options.pretty ?? true;
  const emptyAs: 'omit' | 'empty' = options.emptyAs ?? 'omit';
  const rowCtx: RowBuildContext = { ctx, separator, emptyAs };

  const rootNameRaw = options.rootElement ?? sheets[0]?.source?.rootElement ?? 'root';
  const root = newNode(ctx.sanitizeName(rootNameRaw));

  // Namespace URIs known from provenance (first declaration wins).
  const nsUris = new Map<string, string>();
  for (const sheet of sheets) {
    for (const ns of sheet.source?.namespaces ?? []) {
      if (!nsUris.has(ns.prefix)) nsUris.set(ns.prefix, ns.uri);
    }
  }

  const totalRows = sheets.reduce((sum, s) => sum + s.rows.length, 0);
  let doneRows = 0;

  const appendSheetRecords = (parent: XmlNode, sheet: XmlSheetInput) => {
    const recordNameRaw = options.recordElement ?? sheet.source?.recordElement ?? 'record';
    sheet.rows.forEach((row, i) => {
      if (i > 0 && i % 1000 === 0) {
        if (hooks.signal?.aborted) throw new Error('__xml_aborted__');
        hooks.onProgress?.(doneRows + i, totalRows);
      }
      const rec = recordNodeFromRow(sheet, row, recordNameRaw, rowCtx);
      if (emptyAs === 'omit' && pruneEmpty(rec)) return;
      parent.children.push(rec);
    });
    doneRows += sheet.rows.length;
    hooks.onProgress?.(doneRows, totalRows);
  };

  try {
    if (sheets.length === 1) {
      appendSheetRecords(root, sheets[0]!);
    } else {
      const usedSheetNames = new Set<string>();
      for (const sheet of sheets) {
        let sheetName = ctx.sanitizeName(sheet.name);
        if (usedSheetNames.has(sheetName)) {
          let n = 2;
          while (usedSheetNames.has(`${sheetName}_${n}`)) n++;
          const renamed = `${sheetName}_${n}`;
          ctx.warn(`Sheet name "${sheet.name}" was written as "${renamed}" to keep element names unique.`);
          sheetName = renamed;
        }
        usedSheetNames.add(sheetName);
        const wrapper = newNode(sheetName);
        appendSheetRecords(wrapper, sheet);
        root.children.push(wrapper);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message === '__xml_aborted__') {
      throw err;
    }
    throw err;
  }

  // Namespace declarations on the root (after pruning, before render).
  const prefixes = new Set<string>();
  collectPrefixes(root, prefixes);
  for (const prefix of prefixes) {
    const uri = nsUris.get(prefix);
    if (uri !== undefined) {
      root.attrs.set(`xmlns:${prefix}`, uri);
    } else {
      const generated = `urn:sheetslicer:namespace:${prefix}`;
      root.attrs.set(`xmlns:${prefix}`, generated);
      ctx.warn(`Namespace prefix "${prefix}:" has no known URI; declared as "${generated}" so the data is preserved.`);
    }
  }
  const defaultUri = nsUris.get('');
  if (defaultUri !== undefined && !root.attrs.has('xmlns')) {
    root.attrs.set('xmlns', defaultUri);
  }

  const declaration = '<?xml version="1.0" encoding="UTF-8"?>';
  const body = renderNode(ctx, root, 0, pretty);
  return pretty ? `${declaration}\n${body}\n` : `${declaration}${body}`;
}
