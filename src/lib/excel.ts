/**
 * Professional XLSX generation with ExcelJS (loaded lazily so the initial
 * page stays light). Export logic is fully independent of the table UI.
 */
import { parseBoolean, parseDate, parseNumber } from './data-engine.js';
import type { Column } from './types.js';

export interface ExcelExportOptions {
  sheetName: string;
  styledHeaders: boolean;
  bandedRows: boolean;
  freezeHeader: boolean;
  autoFilter: boolean;
  /** Recommended column widths from content. */
  autoWidths: boolean;
}

export const DEFAULT_EXCEL_OPTIONS: ExcelExportOptions = {
  sheetName: 'SheetSlicer data',
  styledHeaders: true,
  bandedRows: true,
  freezeHeader: true,
  autoFilter: true,
  autoWidths: true,
};

const HEADER_FILL = '2563EB';
const BAND_FILL = 'F1F5F9';
const HEADER_FONT_COLOR = 'FFFFFF';

function cellValue(raw: string, col: Column): string | number | boolean | Date | null {
  const v = (raw ?? '').trim();
  if (v === '') return null;
  if (col.type === 'number' || col.type === 'currency') {
    const n = parseNumber(v);
    return n === null ? raw : n;
  }
  if (col.type === 'date') {
    const d = parseDate(v);
    return d ?? raw;
  }
  if (col.type === 'boolean') {
    const b = parseBoolean(v);
    return b === null ? raw : b;
  }
  return raw;
}

function numberFormat(col: Column): string | undefined {
  if (col.type === 'currency') {
    const sym = (col.currencySymbol ?? '€').trim();
    return sym.length === 1 ? `"${sym}"#,##0.00` : `#,##0.00`;
  }
  if (col.type === 'number') return col.percent ? '0.00%' : '#,##0.00';
  if (col.type === 'date') return 'yyyy-mm-dd';
  return undefined;
}

export async function buildXlsxBlob(
  columns: Column[],
  rows: string[][],
  options: ExcelExportOptions,
): Promise<Blob> {
  const { default: ExcelJS } = await import('exceljs');

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SheetSlicer';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(
    (options.sheetName || 'SheetSlicer data').slice(0, 31),
  );

  sheet.columns = columns.map((c, ci) => {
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
    return { key: c.id, width };
  });

  // Header row
  const header = sheet.addRow(columns.map((c) => c.label));
  if (options.styledHeaders) {
    header.font = { bold: true, color: { argb: HEADER_FONT_COLOR }, size: 11 };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    header.alignment = { vertical: 'middle' };
  } else {
    header.font = { bold: true, size: 11 };
  }
  header.height = 22;

  const formats = columns.map(numberFormat);
  rows.forEach((row, ri) => {
    const excelRow = sheet.addRow(columns.map((_, ci) => cellValue(row[ci] ?? '', columns[ci]!)));
    excelRow.eachCell((cell, colNumber) => {
      const fmt = formats[colNumber - 1];
      if (fmt) cell.numFmt = fmt;
      if (options.bandedRows && ri % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND_FILL } };
      }
    });
  });

  if (options.freezeHeader) sheet.views = [{ state: 'frozen', ySplit: 1 }];
  if (options.autoFilter && columns.length > 0) {
    const lastCol = sheet.getColumn(columns.length).letter;
    sheet.autoFilter = `A1:${lastCol}${rows.length + 1}`;
  }
  sheet.pageSetup = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Buffer-based variant used by tests (no DOM download). */
export async function buildXlsxBuffer(
  columns: Column[],
  rows: string[][],
  options: ExcelExportOptions = DEFAULT_EXCEL_OPTIONS,
): Promise<ArrayBuffer> {
  const blob = await buildXlsxBlob(columns, rows, options);
  return blob.arrayBuffer();
}
