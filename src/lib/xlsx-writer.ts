/**
 * Export Engine 2.0 — a small, dependency-light XLSX writer.
 *
 * Why hand-rolled (benchmarked in the 0.2 stabilization pass):
 *  - ExcelJS buffered: 100k rows ≈ 2.7 s and ~900 MB heap delta.
 *  - ExcelJS streaming (WorkbookWriter) is NOT in its browser bundle
 *    (it needs Node's archiver/streams), so it cannot stream in browsers.
 *  - write-excel-file: faster, but its AutoFilter support is unfinished
 *    and was silently dropped on reopen — a hard requirement here.
 *  - This writer: 100k rows ≈ 0.7 s, 250k ≈ 2.3 s (Node), valid files
 *    with freeze panes, AutoFilter, typed cells and number formats,
 *    and it generates XML row-by-row instead of building a workbook
 *    object graph. Runs in a Web Worker with progress reporting.
 *
 * The zip container is produced with fflate. Everything else (sheet
 * XML, styles, shared strings) is generated here from scratch.
 */
import { strToU8, zipSync, type Zippable } from 'fflate';
import { parseBoolean, parseDate, parseNumber } from './data-engine.js';
import type { Column } from './types.js';

export interface XlsxWriteOptions {
  sheetName: string;
  styledHeaders: boolean;
  bandedRows: boolean;
  freezeHeader: boolean;
  autoFilter: boolean;
  autoWidths: boolean;
}

export const DEFAULT_WRITE_OPTIONS: XlsxWriteOptions = {
  sheetName: 'SheetSlicer data',
  styledHeaders: true,
  bandedRows: true,
  freezeHeader: true,
  autoFilter: true,
  autoWidths: true,
};

export interface XlsxProgress {
  rowsDone: number;
  totalRows: number;
}

const CHUNK_ROWS = 5000;
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30); // 1899-12-30 (absorbs Excel's leap-year bug)
const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Excel column letters for a 0-based index: 0→A, 25→Z, 26→AA … */
export function colLetter(index: number): string {
  let s = '';
  let i = index + 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

export function dateToSerial(d: Date): number {
  return (d.getTime() - EXCEL_EPOCH_MS) / 86400000;
}

interface StyleAllocator {
  /** Returns cellXfs index for a (fontId, fillId, numFmtId) combination. */
  xf(font: number, fill: number, numFmt: number): number;
  xml(): string;
}

/**
 * Builds styles.xml dynamically: custom number formats per column type,
 * header font/fill and banded-row fill, allocating xf entries on demand.
 */
function createStyles(columns: Column[], options: XlsxWriteOptions): StyleAllocator & { numFmtFor(col: Column): number } {
  const customFormats: { id: number; code: string }[] = [];
  const numFmtByKey = new Map<string, number>();
  let nextFmtId = 164;

  function numFmtFor(col: Column): number {
    let key: string;
    let code: string;
    let builtin = -1;
    if (col.type === 'currency') {
      const sym = (col.currencySymbol ?? '€').trim();
      key = `cur:${sym}`;
      code = sym.length === 1 ? `"${sym}"#,##0.00` : '#,##0.00';
      if (sym.length !== 1) builtin = 2; // built-in #,##0.00
    } else if (col.type === 'number') {
      if (col.percent) {
        key = 'pct';
        code = '0.00%'; // custom format, same as the ExcelJS engine produced
      } else {
        key = 'num';
        code = '#,##0.00';
        builtin = 2;
      }
    } else if (col.type === 'date') {
      key = 'date';
      code = 'yyyy-mm-dd';
    } else {
      return 0;
    }
    if (builtin >= 0 && key !== 'date') return builtin;
    const existing = numFmtByKey.get(key);
    if (existing !== undefined) return existing;
    const id = nextFmtId++;
    numFmtByKey.set(key, id);
    customFormats.push({ id, code });
    return id;
  }

  // Pre-register so format codes exist even if a column ends up unused.
  for (const c of columns) numFmtFor(c);

  const xfs: { font: number; fill: number; numFmt: number }[] = [];
  const xfByKey = new Map<string, number>();
  function xf(font: number, fill: number, numFmt: number): number {
    const key = `${font}|${fill}|${numFmt}`;
    const existing = xfByKey.get(key);
    if (existing !== undefined) return existing;
    const idx = xfs.length;
    xfByKey.set(key, idx);
    xfs.push({ font, fill, numFmt });
    return idx;
  }
  // Reserve xf 0 as the default (plain) style.
  xf(0, 0, 0);

  // Fill ids: 0 none, 1 gray125 (required), 2 header, 3 band
  const FILL_NONE = 0;
  const FILL_HEADER = 2;
  const FILL_BAND = 3;

  return {
    xf,
    numFmtFor,
    xml(): string {
      const numFmts =
        customFormats.length > 0
          ? `<numFmts count="${customFormats.length}">${customFormats
              .map((f) => `<numFmt numFmtId="${f.id}" formatCode="${escXml(f.code)}"/>`)
              .join('')}</numFmts>`
          : '';
      const fonts = options.styledHeaders
        ? `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>`
        : `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>`;
      const fills = `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2563EB"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills>`;
      const xfsXml = xfs
        .map(
          (x) =>
            `<xf numFmtId="${x.numFmt}" fontId="${x.font}" fillId="${x.fill}" borderId="0" xfId="0"` +
            `${x.numFmt !== 0 ? ' applyNumberFormat="1"' : ''}${x.font !== 0 ? ' applyFont="1"' : ''}${x.fill !== 0 ? ' applyFill="1"' : ''}/>`,
        )
        .join('');
      return (
        XML_DECL +
        `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        numFmts +
        fonts +
        fills +
        `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
        `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
        `<cellXfs count="${xfs.length}">${xfsXml}</cellXfs>` +
        `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
        `</styleSheet>`
      );
    },
  };
}

function columnWidths(columns: Column[], rows: string[][], options: XlsxWriteOptions): number[] {
  return columns.map((c, ci) => {
    let width = Math.min(42, Math.max(11, c.label.length + 2));
    if (options.autoWidths) {
      let maxLen = c.label.length;
      const step = Math.max(1, Math.floor(rows.length / 2000));
      for (let i = 0; i < rows.length && maxLen < 42; i += step) {
        const len = (rows[i]?.[ci] ?? '').length;
        if (len > maxLen) maxLen = len;
      }
      width = Math.min(42, Math.max(11, maxLen + 2));
    }
    return width;
  });
}

const CONTENT_TYPES =
  XML_DECL +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;

const ROOT_RELS =
  XML_DECL +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;

const APP_XML =
  XML_DECL +
  `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SheetSlicer</Application></Properties>`;

const CORE_XML =
  XML_DECL +
  `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>SheetSlicer</dc:creator><dc:title>Exported with SheetSlicer</dc:title></cp:coreProperties>`;

function workbookXml(sheetName: string): string {
  return (
    XML_DECL +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escXml(sheetName.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`
  );
}

const WORKBOOK_RELS =
  XML_DECL +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;

/**
 * Generates a complete .xlsx file.
 *
 * `onProgress` is called between row chunks; when `yieldLoop` is true the
 * function periodically yields to the event loop (needed in a Web Worker
 * so progress messages are actually delivered, and on the main thread
 * fallback so the UI stays responsive).
 */
export async function generateXlsx(
  columns: Column[],
  rows: string[][],
  options: XlsxWriteOptions,
  opts: { onProgress?: ((p: XlsxProgress) => void) | undefined; yieldLoop?: boolean | undefined } = {},
): Promise<Uint8Array> {
  const styles = createStyles(columns, options);
  const headerFont = options.styledHeaders ? 1 : 0;
  const headerFill = options.styledHeaders ? 2 : 0;
  const bandFill = options.bandedRows ? 3 : 0;
  const headerXf = styles.xf(headerFont, headerFill, 0);
  const colNumFmt = columns.map((c) => styles.numFmtFor(c));
  const colXfPlain = columns.map((c, ci) => styles.xf(0, 0, c.type === 'text' || c.type === 'boolean' ? 0 : colNumFmt[ci]!));
  const colXfBand = columns.map((c, ci) =>
    options.bandedRows ? styles.xf(0, bandFill, c.type === 'text' || c.type === 'boolean' ? 0 : colNumFmt[ci]!) : colXfPlain[ci]!,
  );

  // Shared strings dictionary (text cells + headers).
  const shared = new Map<string, number>();
  const sharedList: string[] = [];
  let sharedRefs = 0;
  const ssIndex = (v: string): number => {
    sharedRefs++;
    let idx = shared.get(v);
    if (idx === undefined) {
      idx = sharedList.length;
      shared.set(v, idx);
      sharedList.push(v);
    }
    return idx;
  };

  const lastCol = colLetter(Math.max(0, columns.length - 1));
  const totalExcelRows = rows.length + 1;
  const widths = columnWidths(columns, rows, options);

  let sheet = XML_DECL;
  sheet += `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`;
  sheet += `<dimension ref="A1:${lastCol}${totalExcelRows}"/>`;
  if (options.freezeHeader) {
    sheet += `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`;
  }
  sheet += `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;
  sheet += `<sheetData>`;

  // Header row
  sheet += `<row r="1"${options.styledHeaders ? ' ht="22" customHeight="1"' : ''}>`;
  columns.forEach((c, ci) => {
    sheet += `<c r="${colLetter(ci)}1" s="${headerXf}" t="s"><v>${ssIndex(c.label)}</v></c>`;
  });
  sheet += `</row>`;

  const cellXml = (ref: string, raw: string, col: Column, xfPlain: number, xfBand: number, banded: boolean): string => {
    const xf = banded ? xfBand : xfPlain;
    const sAttr = xf !== 0 ? ` s="${xf}"` : '';
    const v = (raw ?? '').trim();
    if (v === '') return `<c r="${ref}"${sAttr}/>`;
    if (col.type === 'number' || col.type === 'currency') {
      const n = parseNumber(v);
      if (n !== null) return `<c r="${ref}"${sAttr}><v>${n}</v></c>`;
    } else if (col.type === 'date') {
      const d = parseDate(v);
      if (d) return `<c r="${ref}"${sAttr}><v>${dateToSerial(d)}</v></c>`;
    } else if (col.type === 'boolean') {
      const b = parseBoolean(v);
      if (b !== null) return `<c r="${ref}" t="b"${sAttr}><v>${b ? 1 : 0}</v></c>`;
    }
    return `<c r="${ref}" t="s"${sAttr}><v>${ssIndex(raw)}</v></c>`;
  };

  for (let start = 0; start < rows.length; start += CHUNK_ROWS) {
    const end = Math.min(rows.length, start + CHUNK_ROWS);
    for (let ri = start; ri < end; ri++) {
      const excelRow = ri + 2;
      const banded = options.bandedRows && ri % 2 === 1;
      const row = rows[ri]!;
      let xml = `<row r="${excelRow}">`;
      for (let ci = 0; ci < columns.length; ci++) {
        xml += cellXml(`${colLetter(ci)}${excelRow}`, row[ci] ?? '', columns[ci]!, colXfPlain[ci]!, colXfBand[ci]!, banded);
      }
      sheet += xml + `</row>`;
    }
    opts.onProgress?.({ rowsDone: end, totalRows: rows.length });
    if (opts.yieldLoop && end < rows.length) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  sheet += `</sheetData>`;
  if (options.autoFilter && columns.length > 0) {
    sheet += `<autoFilter ref="A1:${lastCol}${totalExcelRows}"/>`;
  }
  sheet += `</worksheet>`;

  let sharedXml = XML_DECL;
  sharedXml += `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedRefs}" uniqueCount="${sharedList.length}">`;
  for (const s of sharedList) {
    // Preserve leading/trailing spaces exactly as Excel expects.
    const preserve = s !== s.trim() ? ' xml:space="preserve"' : '';
    sharedXml += `<si><t${preserve}>${escXml(s)}</t></si>`;
  }
  sharedXml += `</sst>`;

  const files: Zippable = {
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(ROOT_RELS),
    'docProps/app.xml': strToU8(APP_XML),
    'docProps/core.xml': strToU8(CORE_XML),
    'xl/workbook.xml': strToU8(workbookXml(options.sheetName || 'SheetSlicer data')),
    'xl/_rels/workbook.xml.rels': strToU8(WORKBOOK_RELS),
    'xl/styles.xml': strToU8(styles.xml()),
    'xl/sharedStrings.xml': strToU8(sharedXml),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  };
  return zipSync(files, { level: 6 });
}
