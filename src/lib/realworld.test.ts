/**
 * Real-world validation suite (0.1.1 stabilization): Dutch/European CSVs,
 * Exercises the exact lib pipeline the UI uses: parse → splitHeader →
 * detectType → applyView (search/filter/sort) → cleaning → CSV/XLSX export
 * → reopen XLSX programmatically and assert.
 */
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { parseCsvText, splitHeader, buildCsvString } from './csv.js';
import {
  applyView,
  computeStats,
  detectType,
  removeDuplicateRows,
  removeEmptyRows,
} from './data-engine.js';
import { buildXlsxBuffer } from './excel.js';
import { uid, type Column, type Dataset } from './types.js';

function toDataset(csv: string, name = 'rw'): Dataset {
  const parsed = parseCsvText(csv);
  expect(parsed.errors, parsed.errors.join(';')).toEqual([]);
  const { labels, dataRows } = splitHeader(parsed.rows, true);
  const columns: Column[] = labels.map((label, ci) => {
    const d = detectType(dataRows.map((r) => r[ci] ?? ''));
    return {
      id: uid(),
      label,
      type: d.type,
      visible: true,
      width: 120,
      ...(d.currencySymbol ? { currencySymbol: d.currencySymbol } : {}),
      ...(d.percent ? { percent: true } : {}),
    };
  });
  return { id: uid(), name, columns, rows: dataRows };
}

async function reopen(buffer: ArrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb.getWorksheet(1)!;
}

const DUTCH = [
  'Artikel;Prijs;Aantal;Datum;Actief',
  'Bureau stoel;€ 249,95;4;03-04-2026;ja',
  '"Tafel; rond, eiken";€ 1.234,56;2;25-04-2026;nee',
  'Bureaulamp;€ 39,50;10;2026-04-05;ja',
  'Bureau stoel;€ 249,95;4;03-04-2026;ja',
  ';;0;;',
].join('\n');

describe('1+2+3 Dutch semicolon, European decimals, EUR currency', () => {
  it('parses, detects types, filters and exports correctly', async () => {
    const ds = toDataset(DUTCH);
    expect(ds.columns.map((c) => c.label)).toEqual(['Artikel', 'Prijs', 'Aantal', 'Datum', 'Actief']);
    expect(ds.columns[1]!.type).toBe('currency');
    expect(ds.columns[1]!.currencySymbol).toBe('€');
    expect(ds.columns[2]!.type).toBe('number');
    expect(ds.columns[3]!.type).toBe('date');

    // filter Prijs > 100 → rows 0,1,3 (249.95, 1234.56, 249.95)
    const f = applyView(ds, {
      filters: [{ columnId: ds.columns[1]!.id, op: 'gt', value: '100' }],
      sorts: [],
      search: '',
    });
    expect(f).toEqual([0, 1, 3]);

    // sort by Prijs desc → 1234.56 first
    const s = applyView(ds, {
      filters: [],
      sorts: [{ columnId: ds.columns[1]!.id, dir: 'desc' }],
      search: '',
    });
    expect(s[0]).toBe(1);

    // cleaning: 1 duplicate, 1 empty row (last row has Aantal=0 → not empty!)
    const stats = computeStats(ds);
    expect(stats.duplicateRows).toBe(1);
    expect(stats.emptyRows).toBe(0); // ";;0;;" is not an empty row
    expect(removeDuplicateRows(ds.rows).length).toBe(4);
    expect(removeEmptyRows(ds.rows).length).toBe(5);

    // XLSX reopen: typed values, formats, dimensions, autofilter, freeze
    const buf = await buildXlsxBuffer(ds.columns, ds.rows);
    const ws = await reopen(buf);
    expect(ws.rowCount).toBe(6); // header + 5
    expect(ws.actualRowCount).toBe(6);
    expect(ws.columnCount).toBe(5);
    expect(ws.getRow(2).getCell(2).value).toBe(249.95);
    expect(ws.getRow(3).getCell(2).value).toBe(1234.56);
    expect(ws.getRow(2).getCell(2).numFmt).toContain('€');
    expect(ws.getRow(2).getCell(4).value).toBeInstanceOf(Date);
    expect(ws.views[0]!.state).toBe('frozen');
    expect(ws.autoFilter).toBeTruthy();
    // quoted delimiter-in-field survived
    expect(String(ws.getRow(3).getCell(1).value)).toBe('Tafel; rond, eiken');
  });
});

describe('4 ambiguous dates are day-first (Dutch convention)', () => {
  it('03/04/2026 → 3 April; 25/04/2026 → 25 April; ISO stays ISO', async () => {
    const ds = toDataset('Datum;Bedrag\n03/04/2026;10\n25/04/2026;20\n2026-04-03;30');
    expect(ds.columns[0]!.type).toBe('date');
    const buf = await buildXlsxBuffer(ds.columns, ds.rows);
    const ws = await reopen(buf);
    const d1 = ws.getRow(2).getCell(1).value as Date;
    const d2 = ws.getRow(3).getCell(1).value as Date;
    const d3 = ws.getRow(4).getCell(1).value as Date;
    expect([d1.getUTCDate(), d1.getUTCMonth()]).toEqual([3, 3]); // April = month 3
    expect([d2.getUTCDate(), d2.getUTCMonth()]).toEqual([25, 3]);
    expect([d3.getUTCDate(), d3.getUTCMonth()]).toEqual([3, 3]);
    // date filter: after 2026-04-04 → only 25 April row
    const ds2 = ds;
    const f = applyView(ds2, {
      filters: [{ columnId: ds.columns[0]!.id, op: 'after', value: '2026-04-04' }],
      sorts: [],
      search: '',
    });
    expect(f).toEqual([1]);
  });
});

describe('5 empty cells + duplicates stats', () => {
  it('counts precisely', () => {
    const ds = toDataset('A,B,C\n1,,x\n1,,x\n,,\n2,3,');
    const s = computeStats(ds);
    expect(s.totalRows).toBe(4);
    expect(s.emptyRows).toBe(1);
    expect(s.duplicateRows).toBe(1);
    expect(s.emptyCells).toBe(6); // '1,,x':1 '1,,x':1 ',,':3 '2,3,':1
  });
});

describe('6 quoted delimiters + 7 unicode', () => {
  it('round-trips through CSV and XLSX', async () => {
    const csv = 'Naam,Opmerking\n"Jansen, Jan","zei ""hallo; wereld"" ✓"\n日本語,emoji 🎉 café';
    const ds = toDataset(csv);
    expect(ds.rows[0]).toEqual(['Jansen, Jan', 'zei "hallo; wereld" ✓']);
    expect(ds.rows[1]).toEqual(['日本語', 'emoji 🎉 café']);
    const out = buildCsvString(ds.columns, ds.rows);
    const reparsed = parseCsvText(out);
    expect(reparsed.rows[1]).toEqual(['Jansen, Jan', 'zei "hallo; wereld" ✓']);
    expect(reparsed.rows[2]).toEqual(['日本語', 'emoji 🎉 café']);
    const ws = await reopen(await buildXlsxBuffer(ds.columns, ds.rows));
    expect(String(ws.getRow(3).getCell(1).value)).toBe('日本語');
    expect(String(ws.getRow(3).getCell(2).value)).toBe('emoji 🎉 café');
  });
});

describe('8 formula-like values are inert in both exports', () => {
  const csv = [
    'Tekst,Getal',
    '=SUM(A1:A2),5',
    '+2+2,6',
    '-2+3,7',
    '@SUM(1+1),8',
    '"=HYPERLINK(""http://evil.example"",""klik"")",9',
  ].join('\n');

  it('CSV export prefixes formula leaders (negative number -2+3 is text here, prefixed too — safe)', () => {
    const ds = toDataset(csv);
    const out = buildCsvString(ds.columns, ds.rows);
    expect(out).not.toContain('\n=SUM');
    expect(out).not.toContain('\n@SUM');
    expect(out).not.toContain('\n=HYPERLINK');
    expect(out).toContain("'=SUM(A1:A2)");
    expect(out).toContain("'+2+2");
  });

  it('XLSX cells are stored as strings, never formulas', async () => {
    const ds = toDataset(csv);
    const ws = await reopen(await buildXlsxBuffer(ds.columns, ds.rows));
    for (let r = 2; r <= 6; r++) {
      const cell = ws.getRow(r).getCell(1);
      expect(cell.type, `row ${r} type`).toBe(ExcelJS.ValueType.String);
      expect(String(cell.value)).not.toBe('');
      expect((cell.value as { formula?: string }).formula).toBeUndefined();
    }
    expect(String(ws.getRow(2).getCell(1).value)).toBe('=SUM(A1:A2)');
    expect(ws.getRow(2).getCell(2).value).toBe(5); // numeric column still typed
  });
});

describe('9 large dataset: 50,000 rows', () => {
  it('parses, filters, sorts and exports within sane time/memory', async () => {
    const lines = ['Id;Naam;Bedrag;Datum'];
    for (let i = 1; i <= 50000; i++) {
      lines.push(`${i};Artikel ${i % 997};€ ${(i % 500) + 0.95};2026-01-${String((i % 28) + 1).padStart(2, '0')}`);
    }
    const t0 = performance.now();
    const ds = toDataset(lines.join('\n'));
    const tParse = performance.now() - t0;
    expect(ds.rows.length).toBe(50000);
    expect(ds.columns[2]!.type).toBe('currency');

    const t1 = performance.now();
    const f = applyView(ds, {
      filters: [{ columnId: ds.columns[2]!.id, op: 'gt', value: '400' }],
      sorts: [{ columnId: ds.columns[0]!.id, dir: 'desc' }],
      search: '',
    });
    const tView = performance.now() - t1;
    expect(f.length).toBeGreaterThan(9000);
    expect(f[0]).toBeGreaterThan(49000);

    const t2 = performance.now();
    const stats = computeStats(ds);
    const tStats = performance.now() - t2;
    expect(stats.totalRows).toBe(50000);

    const t3 = performance.now();
    const buf = await buildXlsxBuffer(ds.columns, ds.rows);
    const tXlsx = performance.now() - t3;
    const ws = await reopen(buf);
    expect(ws.rowCount).toBe(50001);
    expect(ws.getRow(2).getCell(1).value).toBe(1);
    console.log(
      `[50k] parse=${tParse.toFixed(0)}ms view=${tView.toFixed(0)}ms stats=${tStats.toFixed(0)}ms xlsx=${tXlsx.toFixed(0)}ms xlsxBytes=${buf.byteLength}`,
    );
    expect(tParse).toBeLessThan(60000);
  }, 180000);
});

describe('10 dataset above the 250k-cell persistence cap', () => {
  it('parses and views correctly (cap behaviour itself is browser-tested)', () => {
    const cols = Array.from({ length: 26 }, (_, i) => `Col${i + 1}`);
    const lines = [cols.join(',')];
    for (let r = 0; r < 10000; r++) {
      lines.push(Array.from({ length: 26 }, (_, c) => `${r}-${c}`).join(','));
    }
    const t0 = performance.now();
    const ds = toDataset(lines.join('\n'));
    const tParse = performance.now() - t0;
    const cells = ds.rows.length * ds.columns.length;
    expect(cells).toBe(260000);
    expect(cells).toBeGreaterThan(250000); // > PERSIST_CELL_CAP
    const s = applyView(ds, { filters: [], sorts: [], search: '9999-25' });
    expect(s).toEqual([9999]);
    console.log(`[260k cells] parse=${tParse.toFixed(0)}ms`);
  }, 180000);
});

describe('editing simulation (cell change flows into export)', () => {
  it('edited value appears typed in XLSX', async () => {
    const ds = toDataset('Product,Prijs\nLamp;€ 10,00'.replace(';', ',').replace('€ 10,00', '"€ 10,00"'));
    // simulate double-click edit of Prijs cell
    const rows = ds.rows.map((r) => [...r]);
    rows[0]![1] = '€ 12,75';
    const ws = await reopen(await buildXlsxBuffer(ds.columns, rows));
    expect(ws.getRow(2).getCell(2).value).toBe(12.75);
  });
});
