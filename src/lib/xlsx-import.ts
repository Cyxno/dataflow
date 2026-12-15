/**
 * XLSX import — workbook/sheet listing and cell extraction.
 *
 * Implemented as a small purpose-built XML tokenizer over the zip
 * entries (fflate) instead of DOMParser so it works identically in
 * the browser and in Node tests, and stays fast on large sheets.
 *
 * Formula policy (explicit, never silent): formula cells are imported
 * using their last calculated (cached) value, counted, and surfaced to
 * the user in the import preview. Cells with a formula but no cached
 * value import as empty and are counted separately. Formulas
 * themselves are never preserved — DataFlow's model is values only.
 */
import { unzipSync, type Unzipped } from 'fflate';
import { translate, type Locale } from './i18n.js';

type TrFn = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => string;
function makeTr(locale: Locale): TrFn { return (key, params) => translate(locale, key, params); }

export interface XlsxSheetInfo {
  name: string;
  target: string;
}

export interface ParsedSheet {
  rows: string[][];
  formulaCells: number;
  formulaWithoutValue: number;
  errorCells: number;
  /** Merged ranges (0-based inclusive) from `<mergeCells>`; Smart Import
   *  Detection uses them to recognise merged report titles. */
  mergedRanges: { top: number; left: number; bottom: number; right: number }[];
  /** Cells that carried styling but no value (diagnostics for
   *  "formatting only, no data" sheets). */
  styledEmptyCells: number;
}

export class XlsxImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxImportError';
  }
}

const MAX_ROWS = 1_000_000;
const decoder = new TextDecoder();

/* ------------------------------------------------------------------ */
/* Small XML helpers                                                   */
/* ------------------------------------------------------------------ */

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attr(tag: string, name: string): string | undefined {
  const m =
    tag.match(new RegExp(`\\b${name.replace(':', '\\:')}="([^"]*)"`)) ??
    tag.match(new RegExp(`\\b${name.replace(':', '\\:')}='([^']*)'`));
  return m ? decodeEntities(m[1]!) : undefined;
}

function textOf(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  return m ? decodeEntities(m[1]!) : undefined;
}

/** Concatenated text of all <t> runs inside an <si>/<is> fragment. */
function richText(fragment: string): string {
  let out = '';
  for (const m of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
    out += decodeEntities(m[1]!);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Workbook structure                                                  */
/* ------------------------------------------------------------------ */

interface OpenWorkbook {
  files: Unzipped;
  sheets: XlsxSheetInfo[];
}

/* ------------------------------------------------------------------ */
/* ZIP pre-inspection (Fase 9): read the central directory WITHOUT     */
/* inflating anything, so a zip bomb is refused on header metadata    */
/* before unzipSync allocates expanded buffers. Mirrors the ODS caps. */
/* ------------------------------------------------------------------ */

const ZIP_MAX_ENTRIES = 512;
const ZIP_MAX_TOTAL_UNCOMPRESSED = 512 * 1024 * 1024;
const ZIP_MAX_ENTRY_UNCOMPRESSED = 256 * 1024 * 1024;
const ZIP_MAX_RATIO = 100;

interface ZipCentralEntry {
  name: string;
  originalSize: number;
}

/** Parses the ZIP central directory by hand; null = not a readable ZIP. */
function inspectZipCentralDirectory(data: Uint8Array): ZipCentralEntry[] | null {
  if (data.length < 22) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // Find End of Central Directory record (scan last 64 KB + comment).
  let eocd = -1;
  const minPos = Math.max(0, data.length - 65_557);
  for (let i = data.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const totalEntries = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries: ZipCentralEntry[] = [];
  const nameDecoder = new TextDecoder('utf-8');
  for (let n = 0; n < totalEntries; n++) {
    if (offset + 46 > data.length || view.getUint32(offset, true) !== 0x02014b50) return null;
    const originalSize = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const nameStart = offset + 46;
    if (nameStart + nameLen > data.length) return null;
    const name = nameDecoder.decode(data.subarray(nameStart, nameStart + nameLen));
    // ZIP64 sentinel sizes cannot be trusted small: report as huge so
    // the caps below refuse the archive (legit >4 GB sheets are out of scope).
    entries.push({ name, originalSize: originalSize === 0xffffffff ? ZIP_MAX_ENTRY_UNCOMPRESSED + 1 : originalSize });
    offset = nameStart + nameLen + extraLen + commentLen;
  }
  return entries;
}

function assertSafeZip(data: Uint8Array, locale: Locale): void {
  const tr = makeTr(locale);
  const entries = inspectZipCentralDirectory(data);
  if (entries === null) return; // corrupt: unzipSync below reports not-a-workbook
  if (entries.length > ZIP_MAX_ENTRIES) {
    throw new XlsxImportError(
      tr('adapter.odsTooManyEntries', { count: entries.length, max: ZIP_MAX_ENTRIES }),
    );
  }
  let total = 0;
  for (const entry of entries) {
    if (entry.originalSize > ZIP_MAX_ENTRY_UNCOMPRESSED) {
      throw new XlsxImportError(tr('adapter.odsEntryTooLarge', { name: entry.name }));
    }
    total += entry.originalSize;
  }
  if (total > ZIP_MAX_TOTAL_UNCOMPRESSED) {
    throw new XlsxImportError(tr('adapter.odsTooExpanded'));
  }
  if (data.length > 0 && total / data.length > ZIP_MAX_RATIO) {
    throw new XlsxImportError(tr('adapter.odsRatioBomb'));
  }
}

function openWorkbook(data: Uint8Array, locale: Locale = 'en'): OpenWorkbook {
  const tr = makeTr(locale);
  assertSafeZip(data, locale);
  let files: Unzipped;
  try {
    files = unzipSync(data);
  } catch {
    throw new XlsxImportError(
      tr('adapter.xlsxNotWorkbook'),
    );
  }
  const workbookXml = files['xl/workbook.xml'];
  if (!workbookXml) {
    throw new XlsxImportError(
      tr('adapter.xlsxNoWorkbookPart'),
    );
  }
  const wbText = decoder.decode(workbookXml);

  // Relationships: Id → Target
  const rels = new Map<string, string>();
  const relsFile = files['xl/_rels/workbook.xml.rels'];
  if (relsFile) {
    const relsText = decoder.decode(relsFile);
    for (const m of relsText.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attr(m[0], 'Id');
      const target = attr(m[0], 'Target');
      if (id && target) rels.set(id, normalizeTarget(target));
    }
  }

  const sheets: XlsxSheetInfo[] = [];
  for (const m of wbText.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name') ?? 'Sheet';
    const rid = attr(m[0], 'r:id');
    const target = (rid ? rels.get(rid) : undefined) ?? 'xl/worksheets/sheet1.xml';
    sheets.push({ name, target });
  }
  if (sheets.length === 0) {
    throw new XlsxImportError(tr('adapter.xlsxNoSheets'));
  }
  return { files, sheets };
}

function normalizeTarget(target: string): string {
  let t = target.replace(/\\/g, '/');
  if (t.startsWith('/')) t = t.slice(1);
  if (!t.startsWith('xl/')) t = `xl/${t}`;
  return t;
}

/** Lists the worksheets of an .xlsx/.xlsm file (without parsing cell data). */
export function listXlsxSheets(data: Uint8Array, locale: Locale = 'en'): XlsxSheetInfo[] {
  return openWorkbook(data, locale).sheets;
}

/* ------------------------------------------------------------------ */
/* Styles: which number formats are dates / percents                   */
/* ------------------------------------------------------------------ */

const BUILTIN_DATE_IDS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 57,
]);
const BUILTIN_PERCENT_IDS = new Set([9, 10, 48, 49]);

function codeIsDate(code: string): boolean {
  // Strip quoted literals and bracketed annotations ([$-409], [Red], …)
  const clean = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').toLowerCase();
  if (/[yd]/.test(clean) || /mmm/.test(clean)) return true;
  // Time-only formats like h:mm:ss carry no y/d.
  return /\bh{1,2}\s*:/.test(clean) || /^h+:/.test(clean);
}

interface StyleInfo {
  isDate: boolean[];
  isPercent: boolean[];
}

function parseStyles(files: Unzipped): StyleInfo {
  const isDate: boolean[] = [];
  const isPercent: boolean[] = [];
  const file = files['xl/styles.xml'];
  if (!file) return { isDate, isPercent };
  const xml = decoder.decode(file);

  const custom = new Map<number, string>();
  for (const m of xml.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"[^>]*>/g)) {
    custom.set(Number(m[1]), decodeEntities(m[2]!));
  }
  const flagFor = (id: number): { date: boolean; pct: boolean } => {
    if (BUILTIN_DATE_IDS.has(id)) return { date: true, pct: false };
    if (BUILTIN_PERCENT_IDS.has(id)) return { date: false, pct: true };
    const code = custom.get(id);
    if (!code) return { date: false, pct: false };
    return { date: codeIsDate(code), pct: code.includes('%') };
  };

  const xfsBlock = xml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '';
  for (const m of xfsBlock.matchAll(/<xf\b[^>]*>/g)) {
    const id = Number(attr(m[0], 'numFmtId') ?? '0');
    const f = flagFor(id);
    isDate.push(f.date);
    isPercent.push(f.pct);
  }
  return { isDate, isPercent };
}

/* ------------------------------------------------------------------ */
/* Shared strings                                                      */
/* ------------------------------------------------------------------ */

function parseSharedStrings(files: Unzipped): string[] {
  const file = files['xl/sharedStrings.xml'];
  if (!file) return [];
  const xml = decoder.decode(file);
  const out: string[] = [];
  for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    out.push(richText(m[1]!));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Sheet parsing                                                       */
/* ------------------------------------------------------------------ */

function colIndexFromRef(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function serialToIso(serial: number): string {
  const ms = Date.UTC(1899, 11, 30) + serial * 86400000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  return serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19);
}

function trimNumber(n: number): string {
  return String(Math.round(n * 1e10) / 1e10);
}

function convertCell(
  content: string,
  t: string | undefined,
  styleIdx: number | undefined,
  shared: string[],
  styles: StyleInfo,
  counters: { formula: number; formulaNoValue: number; errors: number },
): string {
  const hasFormula = /<f(?:\s[^>]*)?(?:\/>|>)/.test(content);
  const vText = textOf(content, 'v');
  if (hasFormula) {
    counters.formula++;
    if (vText === undefined && t !== 'inlineStr') counters.formulaNoValue++;
  }
  if (t === 'e') {
    counters.errors++;
    return '';
  }
  if (t === 'inlineStr') {
    const is = content.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? '';
    return richText(is);
  }
  if (vText === undefined) return '';
  if (t === 's') return shared[Number(vText)] ?? '';
  if (t === 'b') return vText === '1' || vText.toLowerCase() === 'true' ? 'true' : 'false';
  if (t === 'str') return vText;
  if (t === 'd') {
    // ISO-8601 serialised date (newer Excel writers)
    const d = new Date(vText);
    return Number.isNaN(d.getTime()) ? vText : d.toISOString().slice(0, 19);
  }
  // Numeric (default). Honour date/percent style formats.
  if (styleIdx !== undefined && styles.isDate[styleIdx]) {
    const n = Number(vText);
    return Number.isFinite(n) ? serialToIso(n) : vText;
  }
  if (styleIdx !== undefined && styles.isPercent[styleIdx]) {
    const n = Number(vText);
    return Number.isFinite(n) ? `${trimNumber(n * 100)}%` : vText;
  }
  return vText;
}

function parseSheetFromFiles(files: Unzipped, target: string, locale: Locale = 'en'): ParsedSheet {
  const tr = makeTr(locale);
  const file = files[target];
  if (!file) {
    throw new XlsxImportError(tr('adapter.xlsxSheetMissing', { name: target }));
  }
  const xml = decoder.decode(file);
  const shared = parseSharedStrings(files);
  const styles = parseStyles(files);
  const counters = { formula: 0, formulaNoValue: 0, errors: 0 };

  // Merged ranges (0-based inclusive). Values live only in the
  // top-left cell (Excel semantics) — ranges are metadata for Smart
  // Import Detection, never a reason to duplicate values.
  const mergedRanges: ParsedSheet['mergedRanges'] = [];
  const mergeBlock = xml.match(/<mergeCells[^>]*>([\s\S]*?)<\/mergeCells>/)?.[1] ?? '';
  for (const m of mergeBlock.matchAll(/<mergeCell\b[^>]*ref="([^"]+)"/g)) {
    const range = parseMergeRef(m[1]!);
    if (range) mergedRanges.push(range);
  }

  const sheetData = xml.match(/<sheetData[^>]*>([\s\S]*?)<\/sheetData>/)?.[1] ?? xml;
  const sparseRows = new Map<number, Map<number, string>>();
  let maxRowSeen = -1;
  let styledEmptyCells = 0;

  let sequentialRow = 0;
  for (const rowMatch of sheetData.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    sequentialRow++;
    const rowAttr = attr(rowMatch[0], 'r');
    const rowNum = rowAttr ? Number(rowAttr) : sequentialRow;
    if (!Number.isFinite(rowNum) || rowNum < 1) continue;
    const inner = rowMatch[2] ?? '';
    if (!inner) continue;
    const cells = new Map<number, string>();
    for (const cellMatch of inner.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1] ?? '';
      const ref = attr(attrs, 'r');
      const ci = ref ? colIndexFromRef(ref.toUpperCase()) : cells.size;
      const t = attr(attrs, 't');
      const sAttr = attr(attrs, 's');
      const styleIdx = sAttr !== undefined ? Number(sAttr) : undefined;
      const content = cellMatch[2] ?? '';
      const value = convertCell(content, t, styleIdx, shared, styles, counters);
      // A cell element with a style but no value/formula/string payload
      // is formatting-only. Counted for "no data, only formatting"
      // diagnostics; it never extends the imported grid.
      if (value === '' && sAttr !== undefined && !/<f(?:\s[^>]*)?(?:\/>|>)/.test(content) && t !== 'inlineStr') {
        styledEmptyCells++;
      }
      cells.set(ci, value);
    }
    const hasValue = [...cells.values()].some((v) => v !== '');
    if (rowNum > MAX_ROWS) {
      // Smart Import audit R1: formatting-only rows beyond the import
      // cap (Excel allows row 1,048,576) must never sink a sheet whose
      // real data lives far above. Only genuine content rows throw.
      if (hasValue) {
        throw new XlsxImportError(
          tr('adapter.xlsxTooLarge', { max: new Intl.NumberFormat(locale).format(MAX_ROWS) }),
        );
      }
      continue;
    }
    // Audit R2: value-free rows (styled ranges over huge areas) are not
    // stored — the dense builder materialises internal gaps as ''
    // anyway, so output is identical without the sparse-map blow-up.
    if (!hasValue) continue;
    sparseRows.set(rowNum - 1, cells);
    if (rowNum - 1 > maxRowSeen) maxRowSeen = rowNum - 1;
  }

  if (sparseRows.size === 0) {
    return {
      rows: [],
      formulaCells: counters.formula,
      formulaWithoutValue: counters.formulaNoValue,
      errorCells: counters.errors,
      mergedRanges,
      styledEmptyCells,
    };
  }

  // Trim trailing empty rows/columns; keep internal empty rows faithfully.
  let lastRow = maxRowSeen;
  while (lastRow >= 0) {
    const cells = sparseRows.get(lastRow);
    if (cells && [...cells.values()].some((v) => v !== '')) break;
    lastRow--;
  }
  let lastCol = 0;
  for (let r = 0; r <= lastRow; r++) {
    const cells = sparseRows.get(r);
    if (!cells) continue;
    for (const [ci, v] of cells) if (v !== '' && ci > lastCol) lastCol = ci;
  }
  const width = lastCol + 1;
  const rows: string[][] = [];
  for (let r = 0; r <= lastRow; r++) {
    const cells = sparseRows.get(r);
    const row: string[] = new Array<string>(width).fill('');
    if (cells) for (const [ci, v] of cells) if (ci < width) row[ci] = v;
    rows.push(row);
  }
  return {
    rows,
    formulaCells: counters.formula,
    formulaWithoutValue: counters.formulaNoValue,
    errorCells: counters.errors,
    mergedRanges,
    styledEmptyCells,
  };
}

/** Parses an A1-style merge reference ("B2:D5" or a single cell). */
function parseMergeRef(ref: string): { top: number; left: number; bottom: number; right: number } | null {
  const parts = ref.split(':');
  const parseCell = (p: string): { row: number; col: number } | null => {
    const m = p.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
    if (!m) return null;
    return { col: colIndexFromRef(m[1]!), row: Number(m[2]) - 1 };
  };
  const a = parseCell(parts[0] ?? '');
  if (!a) return null;
  const b = parts.length > 1 ? parseCell(parts[1]!) : a;
  if (!b) return null;
  return {
    top: Math.min(a.row, b.row),
    left: Math.min(a.col, b.col),
    bottom: Math.max(a.row, b.row),
    right: Math.max(a.col, b.col),
  };
}

/** Parses one worksheet of an in-memory .xlsx/.xlsm file. */
export function parseXlsxSheet(data: Uint8Array, target: string, locale: Locale = 'en'): ParsedSheet {
  const { files } = openWorkbook(data, locale);
  return parseSheetFromFiles(files, target, locale);
}

/** Total-cell threshold above which import-all shows a memory warning. */
export const LARGE_WORKBOOK_CELLS = 1_000_000;

export interface ParsedWorkbookSheet {
  name: string;
  target: string;
  parsed: ParsedSheet;
}

export interface SheetImportError {
  name: string;
  target: string;
  message: string;
}

export interface ParsedWorkbook {
  sheets: ParsedWorkbookSheet[];
  errors: SheetImportError[];
  totalCells: number;
}

/**
 * Parses every worksheet of a workbook sequentially (Phase B import-all).
 * The zip is opened once; sheets parse one at a time from the retained
 * bytes, yielding to the event loop between sheets so progress UIs can
 * paint and stay responsive. A sheet that fails to parse is recorded in
 * `errors` and does not abort the remaining sheets.
 */
export async function parseXlsxWorkbook(
  data: Uint8Array,
  opts: { locale?: Locale; onProgress?: (done: number, total: number, currentName: string) => void } = {},
): Promise<ParsedWorkbook> {
  const locale = opts.locale ?? 'en';
  const { files, sheets } = openWorkbook(data, locale);
  const out: ParsedWorkbookSheet[] = [];
  const errors: SheetImportError[] = [];
  let totalCells = 0;
  for (let i = 0; i < sheets.length; i++) {
    const sheet = sheets[i]!;
    opts.onProgress?.(i, sheets.length, sheet.name);
    try {
      const parsed = parseSheetFromFiles(files, sheet.target, locale);
      out.push({ name: sheet.name, target: sheet.target, parsed });
      const width = parsed.rows[0]?.length ?? 0;
      totalCells += parsed.rows.length * Math.max(1, width);
    } catch (err) {
      errors.push({
        name: sheet.name,
        target: sheet.target,
        message: err instanceof Error ? err.message : 'This worksheet could not be read.',
      });
    }
    if (i < sheets.length - 1) await new Promise<void>((r) => setTimeout(r, 0));
  }
  opts.onProgress?.(sheets.length, sheets.length, '');
  return { sheets: out, errors, totalCells };
}
