import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildXlsxBuffer, exportSize } from './excel.js';
import { generateXlsx, generateXlsxWorkbook, type XlsxProgress } from './xlsx-writer.js';
import type { Column } from './types.js';

const columns: Column[] = [
  { id: 'name', label: 'Name', type: 'text', visible: true, width: 120 },
  { id: 'price', label: 'Price', type: 'currency', visible: true, width: 90, currencySymbol: '€' },
  { id: 'when', label: 'Date', type: 'date', visible: true, width: 110 },
  { id: 'ok', label: 'Paid', type: 'boolean', visible: true, width: 80 },
];
const rows = [
  ['Héllo wörld ✓', '12,50', '2024-03-05', 'true'],
  ['Second', '1.234,56', '2024-03-06', 'false'],
];

describe('ExcelJS export', () => {
  it('writes headers, typed values, formats and autofilter', async () => {
    const buffer = await buildXlsxBuffer(columns, rows);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet(1)!;
    expect(ws).toBeTruthy();

    const headerValues = [1, 2, 3, 4].map((c) => ws.getRow(1).getCell(c).value);
    expect(headerValues).toEqual(['Name', 'Price', 'Date', 'Paid']);

    expect(ws.rowCount).toBe(3);
    // Typed values: number / Date / boolean, not strings
    expect(ws.getRow(2).getCell(2).value).toBe(12.5);
    expect(ws.getRow(3).getCell(2).value).toBe(1234.56);
    expect(ws.getRow(2).getCell(3).value).toBeInstanceOf(Date);
    expect(ws.getRow(2).getCell(4).value).toBe(true);
    // Unicode text preserved
    expect(ws.getRow(2).getCell(1).value).toBe('Héllo wörld ✓');
    // Number formats applied
    expect(ws.getRow(2).getCell(2).numFmt).toContain('€');
    expect(ws.getRow(2).getCell(3).numFmt).toBe('yyyy-mm-dd');
    // Header styling + frozen pane + autofilter
    expect(ws.getRow(1).getCell(1).font?.bold).toBe(true);
    expect(ws.views[0]?.state).toBe('frozen');
    expect(ws.autoFilter).toBeTruthy();
  });

  it('exports 100,000 rows correctly and reports progress', async () => {
    const bigRows: string[][] = [];
    for (let i = 1; i <= 100_000; i++) {
      bigRows.push([`Item ${i % 500}`, String((i % 1000) + 0.5), '2026-02-14', i % 2 === 0 ? 'true' : 'false']);
    }
    const progress: XlsxProgress[] = [];
    const t0 = performance.now();
    const bytes = await generateXlsx(columns, bigRows, {
      sheetName: 'Big',
      styledHeaders: true,
      bandedRows: true,
      freezeHeader: true,
      autoFilter: true,
      autoWidths: false,
    }, { onProgress: (p) => progress.push({ ...p }) });
    const elapsed = performance.now() - t0;
    expect(progress.length).toBeGreaterThan(1);
    expect(progress[progress.length - 1]).toEqual(
      expect.objectContaining({ rowsDone: 100_000, totalRows: 100_000, sheetIndex: 0, totalSheets: 1 }),
    );
    expect(elapsed).toBeLessThan(15_000);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const ws = wb.getWorksheet(1)!;
    expect(ws.rowCount).toBe(100_001);
    expect(ws.autoFilter).toBeTruthy();
    expect(ws.views[0]?.state).toBe('frozen');
    console.log(`[engine2 100k] ${elapsed.toFixed(0)}ms bytes=${bytes.byteLength}`);
  }, 120_000);

  it('classifies export sizes for memory warnings', () => {
    expect(exportSize(10, 5)).toBe('normal');
    expect(exportSize(100_000, 4)).toBe('large');
    expect(exportSize(99_999, 6)).toBe('large'); // 600k cells
    expect(exportSize(250_000, 4)).toBe('huge');
    expect(exportSize(100_000, 21)).toBe('huge'); // 2.1M cells
  });

  it('exports a multi-sheet workbook: order, names, types, formats, empty sheet', async () => {
    const progress: XlsxProgress[] = [];
    const bytes = await generateXlsxWorkbook(
      [
        {
          name: 'Orders',
          columns,
          rows: [
            ['Héllo wörld ✓', '12,50', '2024-03-05', 'true'],
            ['Second', '1.234,56', '2024-03-06', 'false'],
          ],
        },
        { name: 'Empty sheet', columns: [], rows: [] },
        {
          name: 'Bad: Name [way too long for an excel sheet]',
          columns: [{ id: 'x', label: 'Only', type: 'text', visible: true, width: 100 }],
          rows: [['日本語']],
        },
        {
          name: 'Orders',
          columns: [{ id: 'y', label: 'Dup', type: 'number', visible: true, width: 90 }],
          rows: [['42']],
        },
      ],
      {
        sheetName: 'ignored',
        styledHeaders: true,
        bandedRows: true,
        freezeHeader: true,
        autoFilter: true,
        autoWidths: true,
      },
      { onProgress: (p) => progress.push({ ...p }) },
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Orders',
      'Empty sheet',
      'Bad Name way too long for an ex',
      'Orders (2)',
    ]);
    const first = wb.getWorksheet('Orders')!;
    expect(first.rowCount).toBe(3);
    expect(first.getRow(2).getCell(2).value).toBe(12.5);
    expect(first.getRow(2).getCell(3).value).toBeInstanceOf(Date);
    expect(String(first.getRow(2).getCell(3).numFmt)).toBe('yyyy-mm-dd');
    expect(String(first.getRow(2).getCell(2).numFmt)).toContain('€');
    expect(first.views[0]?.state).toBe('frozen');
    expect(first.autoFilter).toBeTruthy();
    const empty = wb.getWorksheet('Empty sheet')!;
    expect(empty).toBeTruthy();
    const uni = wb.getWorksheet('Bad Name way too long for an ex')!;
    expect(String(uni.getRow(2).getCell(1).value)).toBe('日本語');
    const dup = wb.getWorksheet('Orders (2)')!;
    expect(dup.getRow(2).getCell(1).value).toBe(42);
    // progress walked across sheets in order
    expect(progress.map((p) => p.sheetIndex)).toEqual(expect.arrayContaining([0, 1, 2, 3]));
    expect(progress[progress.length - 1]).toEqual(
      expect.objectContaining({ sheetIndex: 3, totalSheets: 4, rowsDone: 4 }),
    );
  });

  it('honours an explicit formatCode override per column', async () => {
    const cols: Column[] = [
      { id: 'n', label: 'N', type: 'number', visible: true, width: 100, formatCode: '#,##0.000' },
    ];
    const buf = await buildXlsxBuffer(cols, [['1.23456']]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet(1)!;
    expect(ws.getRow(2).getCell(1).numFmt).toBe('#,##0.000');
  });

  it('respects filtered row subsets (current view exports)', async () => {
    const full = await buildXlsxBuffer(columns, rows);
    const view = await buildXlsxBuffer(columns, [rows[0]!]);
    const wbFull = new ExcelJS.Workbook();
    await wbFull.xlsx.load(full);
    const wbView = new ExcelJS.Workbook();
    await wbView.xlsx.load(view);
    expect(wbFull.getWorksheet(1)!.rowCount).toBe(3);
    expect(wbView.getWorksheet(1)!.rowCount).toBe(2);
  });
});
