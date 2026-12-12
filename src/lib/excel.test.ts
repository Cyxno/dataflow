import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildXlsxBuffer } from './excel.js';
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
