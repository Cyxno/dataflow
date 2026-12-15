/**
 * ODS import (0.5.0 Fase 5) — hand-rolled, ZIP-first.
 *
 * Security model (an .ods is an untrusted ZIP/XML container):
 *  1. The central directory is inspected WITHOUT inflating anything
 *     (fflate filter rejects every entry while collecting header
 *     metadata). Entry count, total/per-entry uncompressed sizes and
 *     the overall compression ratio are validated BEFORE extraction.
 *  2. Only an allowlist of parts is ever decompressed
 *     (content.xml, styles.xml, META-INF/manifest.xml, mimetype).
 *     No entry name is ever used as a filesystem path.
 *  3. content.xml is scanned by a small purpose-built tokenizer
 *     (same Node-parity rationale as the XLSX importer); entity
 *     declarations are refused, expanded-row/column repeats are
 *     counted against hard caps BEFORE materialisation, and the
 *     densified grid is trimmed to the last non-empty cell.
 *
 * Formula policy (mirrors XLSX): cached values are imported, formulas
 * are counted and warned about, formula text is never preserved and
 * never re-evaluated.
 */
import { unzip, type UnzipFileInfo } from 'fflate';
import { decodeEntities } from '../xlsx-import.js';
import { translate, type Locale } from '../i18n.js';

type TrFn = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => string;
function makeTr(locale: Locale): TrFn { return (key, params) => translate(locale, key, params); }
import type { DataType } from '../types.js';
import { throwIfAborted, type AdapterHooks } from './types.js';
import { FormatImportError } from './types.js';

export const ODS_MIME = 'application/vnd.oasis.opendocument.spreadsheet';
export const MAX_ODS_COMPRESSED_BYTES = 100 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 512;
export const MAX_TOTAL_UNCOMPRESSED = 512 * 1024 * 1024;
export const MAX_ENTRY_UNCOMPRESSED = 256 * 1024 * 1024;
export const MAX_COMPRESSION_RATIO = 100;
export const ODS_MAX_ROWS = 1_000_000;
export const ODS_MAX_COLS_PER_ROW = 16_384;

const ALLOWED_ENTRIES = new Set([
  'content.xml',
  'styles.xml',
  'META-INF/manifest.xml',
  'mimetype',
]);

export interface ZipEntryInfo {
  name: string;
  originalSize: number;
  compression: number;
}

function runUnzip(
  data: Uint8Array,
  filter: (file: UnzipFileInfo) => boolean,
  signal?: AbortSignal,
  locale: Locale = 'en',
): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      try {
        req(); // AsyncTerminable is callable: terminates immediately.
      } catch {
        /* already finished */
      }
      reject(new FormatImportError(makeTr(locale)('adapter.odsCancelled')));
    };
    const req = unzip(data, { filter }, (err, files) => {
      signal?.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve(files);
    });
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * Lists ZIP entries from headers only (filter rejects all payloads,
 * so nothing is inflated). Returns null when the bytes are not a ZIP.
 */
export async function inspectZipEntries(
  data: Uint8Array,
  signal?: AbortSignal,
  locale: Locale = 'en',
): Promise<ZipEntryInfo[] | null> {
  if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) return null;
  const infos: ZipEntryInfo[] = [];
  try {
    await runUnzip(
      data,
      (file) => {
        infos.push({
          name: file.name,
          originalSize: file.originalSize,
          compression: file.compression,
        });
        return false;
      },
      signal,
      locale,
    );
  } catch (err) {
    if (err instanceof FormatImportError) throw err;
    return null;
  }
  return infos;
}

/** Validates header metadata against the ZIP-bomb caps. Pure/testable. */
export function validateZipInfos(infos: readonly ZipEntryInfo[], compressedBytes: number, locale: Locale = 'en'): void {
  const tr = makeTr(locale);
  if (infos.length > MAX_ZIP_ENTRIES) {
    throw new FormatImportError(
      tr('adapter.odsTooManyEntries', { count: infos.length, max: MAX_ZIP_ENTRIES }),
    );
  }
  let total = 0;
  for (const info of infos) {
    if (info.originalSize > MAX_ENTRY_UNCOMPRESSED) {
      throw new FormatImportError(
        tr('adapter.odsEntryTooLarge', { name: info.name })
      );
    }
    total += info.originalSize;
  }
  if (total > MAX_TOTAL_UNCOMPRESSED) {
    throw new FormatImportError(
      tr('adapter.odsTooExpanded'),
    );
  }
  if (compressedBytes > 0 && total / compressedBytes > MAX_COMPRESSION_RATIO) {
    throw new FormatImportError(
      tr('adapter.odsRatioBomb'),
    );
  }
}

export interface OdsParts {
  contentXml: string;
  stylesXml?: string;
  manifestXml?: string;
  mimetype?: string;
}

const decoder = new TextDecoder('utf-8');

/**
 * Safely extracts the allowlisted ODS parts after header validation.
 * Throws FormatImportError for non-ODS input and every limit breach.
 */
export async function extractOdsParts(
  data: Uint8Array,
  hooks?: AdapterHooks,
  locale: Locale = 'en',
): Promise<OdsParts> {
  const tr = makeTr(locale);
  if (data.length > MAX_ODS_COMPRESSED_BYTES) {
    throw new FormatImportError(
      tr('adapter.odsTooLarge'),
    );
  }
  const infos = await inspectZipEntries(data, hooks?.signal, locale);
  if (infos === null) {
    throw new FormatImportError(
      tr('adapter.odsNotZip'),
    );
  }
  validateZipInfos(infos, data.length, locale);
  throwIfAborted(hooks?.signal);

  if (!infos.some((i) => i.name === 'content.xml')) {
    throw new FormatImportError(
      tr('adapter.odsNoContent'),
    );
  }
  const mimetypeInfo = infos.find((i) => i.name === 'mimetype');
  if (mimetypeInfo && mimetypeInfo.compression !== 0) {
    // ODF requires the mimetype entry stored uncompressed; be lenient
    // on read (other producers exist), strictness is for our writer.
  }

  const files = await runUnzip(
    data,
    (file) => ALLOWED_ENTRIES.has(file.name),
    hooks?.signal,
    locale,
  );
  const content = files['content.xml'];
  if (!content) {
    throw new FormatImportError(
      tr('adapter.odsNoContent'),
    );
  }
  const parts: OdsParts = { contentXml: decoder.decode(content) };
  if (files['styles.xml']) parts.stylesXml = decoder.decode(files['styles.xml']);
  if (files['META-INF/manifest.xml'])
    parts.manifestXml = decoder.decode(files['META-INF/manifest.xml']);
  if (files['mimetype']) parts.mimetype = decoder.decode(files['mimetype']);
  if (parts.mimetype !== undefined && parts.mimetype !== ODS_MIME) {
    throw new FormatImportError(
      tr('adapter.odsWrongType'),
    );
  }
  return parts;
}

/* ------------------------------------------------------------------ */
/* content.xml tokenization                                            */
/* ------------------------------------------------------------------ */

function attrOf(tagText: string, name: string): string | undefined {
  const pattern = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m =
    tagText.match(new RegExp(`\\b${pattern}="([^"]*)"`)) ??
    tagText.match(new RegExp(`\\b${pattern}='([^']*)'`));
  return m ? decodeEntities(m[1]!) : undefined;
}

function stripDoctypeAndComments(xml: string, locale: Locale = 'en'): string {
  if (/<!ENTITY\b/i.test(xml)) {
    throw new FormatImportError(
      makeTr(locale)('adapter.odsEntities'),
    );
  }
  return xml.replace(/<!--[\s\S]*?-->/g, '');
}

/** Cell style names whose data style is a date/time style. */
function dateStyleNames(stylesXml: string | undefined, contentXml: string): Set<string> {
  const dateStyles = new Set<string>();
  const scan = (xml: string) => {
    for (const m of xml.matchAll(/<number:(?:date|time)-style\b([^>]*)>/g)) {
      const name = attrOf(m[1]!, 'style:name');
      if (name) dateStyles.add(name);
    }
  };
  scan(stylesXml ?? '');
  scan(contentXml);
  const cellStyles = new Set<string>();
  const scanStyles = (xml: string) => {
    for (const m of xml.matchAll(/<style:style\b([^>]*)>/g)) {
      const name = attrOf(m[1]!, 'style:name');
      const dataStyle = attrOf(m[1]!, 'style:data-style');
      if (name && dataStyle && dateStyles.has(dataStyle)) cellStyles.add(name);
    }
  };
  scanStyles(stylesXml ?? '');
  scanStyles(contentXml);
  return cellStyles;
}

function cellText(inner: string): string {
  const paragraphs: string[] = [];
  for (const m of inner.matchAll(/<text:(?:p|h)\b[^>]*>([\s\S]*?)<\/text:(?:p|h)>/g)) {
    paragraphs.push(decodeEntities(m[1]!.replace(/<[^>]*>/g, '')));
  }
  if (paragraphs.length > 0) return paragraphs.join('\n');
  // Fallback: any text content (e.g. bare text node in odd producers).
  return decodeEntities(inner.replace(/<[^>]*>/g, '')).trim();
}

function trimNumber(n: number): string {
  return String(Math.round(n * 1e10) / 1e10);
}

type CellKind = 'string' | 'number' | 'date' | 'boolean';

interface ConvertedCell {
  text: string;
  kind: CellKind | 'empty';
}

export interface OdsSheetRaw {
  name: string;
  rows: string[][];
  /** Per-column dominant source type (hint for App.buildDataset), aligned with widest row. */
  columnHints: (DataType | undefined)[];
  formulaCells: number;
  formulaWithoutValue: number;
  mergedCells: number;
  /** Merged ranges (0-based inclusive) for Smart Import Detection. */
  mergedRanges: { top: number; left: number; bottom: number; right: number }[];
}

interface SheetScan {
  name: string;
  start: number;
  end: number;
}

function scanTables(xml: string): SheetScan[] {
  const tables: SheetScan[] = [];
  // NB: lookahead for space/'>' so <table:table-row> does not match.
  const openRe = /<table:table(?=[\s>])([^>]*)>/g;
  let m: RegExpExecArray | null;
  let index = 0;
  while ((m = openRe.exec(xml)) !== null) {
    const name = attrOf(m[1]!, 'table:name') ?? `Sheet${index + 1}`;
    tables.push({ name, start: openRe.lastIndex, end: xml.length });
    index++;
  }
  for (let i = 0; i < tables.length; i++) {
    const nextStart = i + 1 < tables.length ? tables[i + 1]!.start : xml.length;
    const closeIdx = xml.indexOf('</table:table>', tables[i]!.start);
    tables[i]!.end = Math.min(
      nextStart,
      closeIdx >= 0 ? closeIdx : xml.length,
    );
  }
  return tables;
}

/** Lightweight sheet-name listing for probe (no cell conversion). */
export function listOdsSheets(contentXml: string, locale: Locale = 'en'): string[] {
  const clean = stripDoctypeAndComments(contentXml, locale);
  return scanTables(clean).map((t) => t.name);
}

function convertCell(
  attrs: string,
  inner: string,
  dateCells: Set<string>,
  counters: { formula: number; formulaNoValue: number },
): ConvertedCell {
  const valueType = attrOf(attrs, 'office:value-type');
  const officeValue = attrOf(attrs, 'office:value');
  const dateValue = attrOf(attrs, 'office:date-value');
  const boolValue = attrOf(attrs, 'office:boolean-value');
  const formula = attrOf(attrs, 'office:formula');
  const styleName = attrOf(attrs, 'table:style-name');
  const text = cellText(inner);

  if (formula !== undefined) {
    counters.formula++;
    const hasCached =
      officeValue !== undefined || dateValue !== undefined || boolValue !== undefined || text !== '';
    if (!hasCached) counters.formulaNoValue++;
  }

  switch (valueType) {
    case 'float': {
      if (officeValue !== undefined && officeValue !== '') return { text: officeValue, kind: 'number' };
      const n = Number(text.replace(/[^\d.,-]/g, '').replace(',', '.'));
      return { text: Number.isFinite(n) && text !== '' ? String(n) : text, kind: 'number' };
    }
    case 'percentage': {
      const raw = officeValue ?? text.replace('%', '');
      const n = Number(raw);
      return {
        text: Number.isFinite(n) ? `${trimNumber(n * 100)}%` : text,
        kind: 'number',
      };
    }
    case 'currency': {
      return {
        text: officeValue !== undefined && officeValue !== '' ? officeValue : text,
        kind: 'number',
      };
    }
    case 'date':
    case 'time': {
      return { text: dateValue !== undefined && dateValue !== '' ? dateValue : text, kind: 'date' };
    }
    case 'boolean': {
      if (boolValue !== undefined) return { text: boolValue === 'true' ? 'true' : 'false', kind: 'boolean' };
      const t = text.trim().toLowerCase();
      return { text: t === 'true' || t === '1' ? 'true' : 'false', kind: 'boolean' };
    }
    case 'string': {
      return { text, kind: 'string' };
    }
    case 'error': {
      return { text, kind: 'string' };
    }
    default: {
      // No declared type: date-styled numerics are dates; a bare
      // office:value is a number; anything else is literal text
      // (crucially NOT re-typed: "00123" stays "00123").
      if (styleName !== undefined && dateCells.has(styleName)) {
        if (dateValue !== undefined && dateValue !== '') return { text: dateValue, kind: 'date' };
        if (officeValue !== undefined && officeValue !== '') {
          const serial = Number(officeValue);
          if (Number.isFinite(serial)) {
            const d = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
            if (!Number.isNaN(d.getTime())) {
              const iso = d.toISOString();
              return { text: serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19), kind: 'date' };
            }
          }
        }
        return { text, kind: 'date' };
      }
      if (officeValue !== undefined && officeValue !== '') return { text: officeValue, kind: 'number' };
      if (text === '') return { text: '', kind: 'empty' };
      return { text, kind: 'string' };
    }
  }
}

const HINT_BY_KIND: Record<CellKind, DataType> = {
  string: 'text',
  number: 'number',
  date: 'date',
  boolean: 'boolean',
};

/**
 * Parses all worksheets from content.xml (+ optional styles.xml).
 * Synchronous; abort/progress checked between row blocks.
 */
export function parseOdsContentXml(
  contentXmlRaw: string,
  stylesXml?: string,
  hooks?: AdapterHooks,
  locale: Locale = 'en',
): OdsSheetRaw[] {
  const tr = makeTr(locale);
  const xml = stripDoctypeAndComments(contentXmlRaw, locale);
  const dateCells = dateStyleNames(stylesXml, xml);
  const tables = scanTables(xml);
  if (tables.length === 0) {
    throw new FormatImportError(
      tr('adapter.odsNoSheets'),
    );
  }

  const sheets: OdsSheetRaw[] = [];
  for (let ti = 0; ti < tables.length; ti++) {
    throwIfAborted(hooks?.signal);
    const table = tables[ti]!;
    const slice = xml.slice(table.start, table.end);
    hooks?.onProgress?.({ done: ti, total: tables.length, label: table.name });

    const counters = { formula: 0, formulaNoValue: 0 };
    let mergedCells = 0;
    const mergedRanges: OdsSheetRaw['mergedRanges'] = [];
    const sparse = new Map<number, Map<number, string>>();
    const kindByCol = new Map<number, Set<CellKind>>();
    const kindByColAfterFirst = new Map<number, Set<CellKind>>();
    let maxRowSeen = -1;
    let lastNonEmptyRow = -1;
    let lastNonEmptyCol = -1;
    let rowIndex = 0;
    let rowBlocks = 0;

    const rowRe = /<table:table-row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:table-row>)/g;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRe.exec(slice)) !== null) {
      if (++rowBlocks % 1000 === 0) throwIfAborted(hooks?.signal);
      const rowAttrs = rowMatch[1]!;
      const rowInner = rowMatch[2] ?? '';
      const repeatedRows = Math.max(1, Math.floor(Number(attrOf(rowAttrs, 'table:number-rows-repeated') ?? '1')) || 1);

      interface CellWrite { col: number; text: string; kind: CellKind | 'empty' }
      const writes: CellWrite[] = [];
      let col = 0;
      if (rowInner) {
        const cellRe = /<table:(table-cell|covered-table-cell)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:table-cell|covered-table-cell)>)/g;
        let cellMatch: RegExpExecArray | null;
        while ((cellMatch = cellRe.exec(rowInner)) !== null) {
          const cellKind = cellMatch[1]!;
          const cellAttrs = cellMatch[2]!;
          const cellInner = cellMatch[3] ?? '';
          const repeatedCols = Math.max(
            1,
            Math.floor(Number(attrOf(cellAttrs, 'table:number-columns-repeated') ?? '1')) || 1,
          );
          if (col + repeatedCols > ODS_MAX_COLS_PER_ROW + 1) {
            throw new FormatImportError(
              tr('adapter.odsTooWide', { name: table.name, max: ODS_MAX_COLS_PER_ROW }),
            );
          }
          const spannedCols = Number(attrOf(cellAttrs, 'table:number-columns-spanned') ?? '1');
          const spannedRows = Number(attrOf(cellAttrs, 'table:number-rows-spanned') ?? '1');
          if (spannedCols > 1 || spannedRows > 1) {
            mergedCells++;
            mergedRanges.push({
              top: rowIndex,
              left: col,
              bottom: rowIndex + Math.max(1, spannedRows) - 1,
              right: col + Math.max(1, spannedCols) - 1,
            });
          }

          if (cellKind === 'covered-table-cell') {
            col += repeatedCols;
            continue;
          }
          const converted = convertCell(cellAttrs, cellInner, dateCells, counters);
          for (let r = 0; r < repeatedCols; r++) {
            writes.push({ col: col + r, text: converted.text, kind: converted.kind });
          }
          col += repeatedCols;
        }
      }

      const rowHasContent = writes.some((w) => w.text !== '');
      if (rowHasContent) {
        if (rowIndex + repeatedRows - 1 > ODS_MAX_ROWS) {
          throw new FormatImportError(
            tr('adapter.odsTooManyRows', { name: table.name, max: new Intl.NumberFormat(locale).format(ODS_MAX_ROWS) }),
          );
        }
        for (let copy = 0; copy < repeatedRows; copy++) {
          const rIdx = rowIndex + copy;
          let rowMap = sparse.get(rIdx);
          if (!rowMap) {
            rowMap = new Map();
            sparse.set(rIdx, rowMap);
          }
          for (const w of writes) {
            if (w.text !== '') {
              rowMap.set(w.col, w.text);
              if (w.col > lastNonEmptyCol) lastNonEmptyCol = w.col;
            }
            if (w.kind !== 'empty') {
              let set = kindByCol.get(w.col);
              if (!set) {
                set = new Set();
                kindByCol.set(w.col, set);
              }
              set.add(w.kind);
              if (rIdx > 0) {
                let set2 = kindByColAfterFirst.get(w.col);
                if (!set2) {
                  set2 = new Set();
                  kindByColAfterFirst.set(w.col, set2);
                }
                set2.add(w.kind);
              }
            }
          }
          if (rIdx > lastNonEmptyRow) lastNonEmptyRow = rIdx;
          if (rIdx > maxRowSeen) maxRowSeen = rIdx;
        }
      }
      rowIndex += repeatedRows;
      if (rowIndex > ODS_MAX_ROWS + 1 && !rowHasContent) {
        // Trailing repeated empty rows beyond the cap are simply not
        // materialised; internal content above already threw if needed.
        if (rowInner === '' && repeatedRows > ODS_MAX_ROWS) {
          rowIndex = ODS_MAX_ROWS + 1;
        }
      }
    }

    const width = lastNonEmptyCol + 1;
    const rows: string[][] = [];
    for (let r = 0; r <= lastNonEmptyRow; r++) {
      const rowMap = sparse.get(r);
      const row: string[] = new Array<string>(width).fill('');
      if (rowMap) for (const [c, v] of rowMap) if (c < width) row[c] = v;
      rows.push(row);
    }

    // Header rows are string-typed labels; they must not poison hints.
    // When row 0 is header-like (every first-row kind is 'string') and
    // data follows, hints come from the data rows only.
    const firstRowKinds = new Map<number, Set<CellKind>>();
    {
      const row0 = sparse.get(0);
      void row0;
      for (const [c, kinds] of kindByCol) {
        if (kinds.has('string') && !kindByColAfterFirst.get(c)?.has('string')) {
          // string appears only in row 0 for this column — header-like.
          firstRowKinds.set(c, kinds);
        }
      }
    }
    const headerLike =
      rows.length > 1 &&
      width > 0 &&
      [...firstRowKinds.keys()].length > 0 &&
      kindByColAfterFirst.size > 0;
    const columnHints: (DataType | undefined)[] = Array.from({ length: width }, (_, c) => {
      const kinds = headerLike ? kindByColAfterFirst.get(c) : kindByCol.get(c);
      if (!kinds || kinds.size !== 1) return undefined;
      const only = [...kinds][0]!;
      return HINT_BY_KIND[only];
    });

    sheets.push({
      name: table.name,
      rows,
      columnHints,
      formulaCells: counters.formula,
      formulaWithoutValue: counters.formulaNoValue,
      mergedCells,
      mergedRanges,
    });
  }
  hooks?.onProgress?.({ done: tables.length, total: tables.length });
  return sheets;
}
