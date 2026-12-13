/**
 * Fase 9: cross-format round-trip matrix (all six formats).
 *
 * Each route exports a canonical typed grid through format A, imports
 * it back (mimicking App.buildDataset typing), exports through B and
 * imports again. Assertions compare sheet names (where the format
 * carries them), column labels/order and string-grid values.
 * Classifications (exact / semantic / expected loss) are stated per
 * route — no route claims format equivalence it does not have.
 */
import { describe, expect, it } from 'vitest';
import { detectType } from '../data-engine.js';
import { DEFAULT_EXCEL_OPTIONS } from '../excel.js';
import type { Column } from '../types.js';
import { uid } from '../types.js';
import { CsvExportAdapter, CsvImportAdapter } from './csv-adapter.js';
import { JsonExportAdapter, JsonImportAdapter } from './json-adapter.js';
import { OdsExportAdapter, OdsImportAdapter } from './ods-adapter.js';
import { TsvExportAdapter, TsvImportAdapter } from './tsv-adapter.js';
import { XmlExportAdapter, XmlImportAdapter } from './xml-adapter.js';
import { XlsxExportAdapter, XlsxImportAdapter } from './xlsx-adapter.js';
import type { ImportSheetResult } from './types.js';

type Format = 'csv' | 'tsv' | 'xlsx' | 'json' | 'xml' | 'ods';

interface GridSheet {
  name: string;
  columns: Column[];
  rows: string[][];
}

const col = (label: string, type: Column['type'], extra: Partial<Column> = {}): Column => ({
  id: uid(),
  label,
  type,
  visible: true,
  width: 140,
  ...extra,
});

function canonicalSheets(twoSheets: boolean): GridSheet[] {
  const people: GridSheet = {
    name: 'People',
    columns: [
      col('code', 'text'),
      col('name', 'text'),
      col('amount', 'number'),
      col('when', 'date'),
      col('active', 'boolean'),
      col('address.city', 'text', { sourcePath: 'address.city', sourceKind: 'value' }),
    ],
    rows: [
      ['00123', 'Zoë ☕ <&>', '42.5', '2024-01-15', 'true', 'Amsterdam'],
      ['A07', 'Bob "B"\tin\nnew', '1000', '2024-02-29', 'false', 'Rotterdam'],
      ['00999', '', '', '', '', ''],
    ],
  };
  if (!twoSheets) return [people];
  return [
    people,
    {
      name: 'Orders',
      columns: [col('id', 'number'), col('total', 'number')],
      rows: [
        ['1', '99.5'],
        ['2', '0'],
      ],
    },
  ];
}

function columnsFromResult(sheet: ImportSheetResult): Column[] {
  return sheet.labels.map((label, ci) => {
    const detected = detectType(sheet.dataRows.map((r) => r[ci] ?? ''));
    const src = sheet.columnSources?.[ci];
    return {
      id: uid(),
      label,
      type: sheet.columnTypes?.[ci] ?? detected.type,
      visible: true,
      width: 140,
      ...(detected.currencySymbol ? { currencySymbol: detected.currencySymbol } : {}),
      ...(detected.percent ? { percent: true } : {}),
      ...(src ? { sourcePath: src.path, sourceKind: src.kind } : {}),
    };
  });
}

async function exportGrid(format: Format, sheets: GridSheet[]): Promise<Uint8Array> {
  const inputs = sheets.map((s) => ({
    name: s.name,
    columns: s.columns,
    rows: s.rows,
    ...(s.columns === undefined ? {} : {}),
  }));
  switch (format) {
    case 'csv': {
      const blob = await new CsvExportAdapter().build([inputs[0]!], { format: 'csv' });
      return new Uint8Array(await blob.arrayBuffer());
    }
    case 'tsv': {
      const blob = await new TsvExportAdapter().build([inputs[0]!], { format: 'tsv' });
      return new Uint8Array(await blob.arrayBuffer());
    }
    case 'xlsx': {
      const blob = await new XlsxExportAdapter().build(inputs, {
        format: 'xlsx',
        excel: { ...DEFAULT_EXCEL_OPTIONS, sheetName: sheets[0]!.name },
      });
      return new Uint8Array(await blob.arrayBuffer());
    }
    case 'json': {
      const blob = await new JsonExportAdapter().build(inputs, {
        format: 'json',
        multiSheet: sheets.length > 1 ? 'keyed-object' : 'active',
      });
      return new Uint8Array(await blob.arrayBuffer());
    }
    case 'xml': {
      const blob = await new XmlExportAdapter().build(inputs, { format: 'xml' });
      return new Uint8Array(await blob.arrayBuffer());
    }
    case 'ods': {
      const blob = await new OdsExportAdapter().build(inputs, { format: 'ods' });
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
}

async function importGrid(format: Format, bytes: Uint8Array): Promise<GridSheet[]> {
  const text = new TextDecoder().decode(bytes);
  let result;
  switch (format) {
    case 'csv':
      result = await new CsvImportAdapter().parse({ fileName: 'data.csv', text });
      break;
    case 'tsv':
      result = await new TsvImportAdapter().parse({ fileName: 'data.tsv', text });
      break;
    case 'json':
      result = await new JsonImportAdapter().parse({ fileName: 'data.json', text });
      break;
    case 'xml':
      result = await new XmlImportAdapter().parse({ fileName: 'data.xml', text });
      break;
    case 'xlsx':
      result = await new XlsxImportAdapter().parse({ fileName: 'data.xlsx', data: bytes });
      break;
    case 'ods':
      result = await new OdsImportAdapter().parse({ fileName: 'data.ods', data: bytes });
      break;
  }
  return result.sheets.map((s) => ({
    name: s.name,
    columns: columnsFromResult(s),
    rows: s.dataRows,
  }));
}

async function hop(grid: GridSheet[], format: Format): Promise<GridSheet[]> {
  return importGrid(format, await exportGrid(format, grid));
}

/** Labels+rows only (single-sheet routes lose the sheet name by format design). */
function projectValues(grid: GridSheet[]) {
  // Escaped separators in labels (JSON/XML path escaping) compare equal
  // to the plain dotted label — CSV/XLSX headers cannot distinguish them.
  const unescape = (l: string) => l.replace(/\\(.)/g, '$1');
  return grid.map((s) => ({ labels: s.columns.map((c) => unescape(c.label)), rows: s.rows }));
}

function project(grid: GridSheet[]) {
  const unescape = (l: string) => l.replace(/\\(.)/g, '$1');
  return grid.map((s) => ({
    name: s.name,
    labels: s.columns.map((c) => unescape(c.label)),
    rows: s.rows,
  }));
}

describe('cross-format matrix (Fase 9)', () => {
  it('CSV → XLSX → CSV (semantic: types re-detected, values equal)', async () => {
    const canonical = canonicalSheets(false);
    const back = await hop(await hop(canonical, 'csv'), 'xlsx');
    const roundTripped = await hop(back, 'csv');
    expect(projectValues(roundTripped)).toEqual(projectValues(canonical));
  });

  it('CSV → JSON → CSV (semantic)', async () => {
    const canonical = canonicalSheets(false);
    const back = await hop(await hop(canonical, 'csv'), 'json');
    const roundTripped = await hop(back, 'csv');
    expect(projectValues(roundTripped)).toEqual(projectValues(canonical));
  });

  it('CSV → XML → CSV (semantic)', async () => {
    const canonical = canonicalSheets(false);
    const back = await hop(await hop(canonical, 'csv'), 'xml');
    const roundTripped = await hop(back, 'csv');
    expect(projectValues(roundTripped)).toEqual(projectValues(canonical));
  });

  it('CSV → ODS → CSV (semantic)', async () => {
    const canonical = canonicalSheets(false);
    const back = await hop(await hop(canonical, 'csv'), 'ods');
    const roundTripped = await hop(back, 'csv');
    expect(projectValues(roundTripped)).toEqual(projectValues(canonical));
  });

  it('XLSX → JSON → XLSX (multi-sheet semantic, keyed object)', async () => {
    const canonical = canonicalSheets(true);
    const back = await hop(await hop(canonical, 'xlsx'), 'json');
    expect(back.map((s) => s.name)).toEqual(['People', 'Orders']);
    const roundTripped = await hop(back, 'xlsx');
    expect(project(roundTripped)).toEqual(project(canonical));
  });

  it('XLSX → XML → XLSX (EXPECTED LOSS: XML import is single-table; auto-detect keeps one sheet)', async () => {
    const canonical = canonicalSheets(true);
    const back = await hop(await hop(canonical, 'xlsx'), 'xml');
    // Documented Fase-4 semantics: one record element = one worksheet.
    expect(back).toHaveLength(1);
    expect(back[0]!.rows).toEqual(canonical[0]!.rows);
    expect(back[0]!.columns.map((c) => c.label.replace(/\\(.)/g, '$1'))).toEqual(
      canonical[0]!.columns.map((c) => c.label),
    );
  });

  it('XLSX → ODS → XLSX (exact grid equality, multi-sheet)', async () => {
    const canonical = canonicalSheets(true);
    const back = await hop(await hop(canonical, 'xlsx'), 'ods');
    const roundTripped = await hop(back, 'xlsx');
    expect(project(roundTripped)).toEqual(project(canonical));
  });

  it('JSON → XML → JSON (semantic; nesting via sourcePath rebuilt)', async () => {
    const canonical = canonicalSheets(false);
    const viaJson = await hop(canonical, 'json');
    const viaXml = await hop(viaJson, 'xml');
    // Structural check on the XML hop output re-exported as JSON:
    const jsonBytes = await exportGrid('json', viaXml);
    const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as Record<string, unknown>[];
    expect(parsed[0]).toMatchObject({
      code: '00123',
      name: 'Zoë ☕ <&>',
      amount: 42.5,
      active: true,
      address: { city: 'Amsterdam' },
    });
    const back = await hop(viaXml, 'json');
    expect(projectValues(back)).toEqual(projectValues(canonical));
  });

  it('JSON → ODS → JSON (semantic)', async () => {
    const canonical = canonicalSheets(false);
    const back = await hop(await hop(canonical, 'json'), 'ods');
    const roundTripped = await hop(back, 'json');
    expect(projectValues(roundTripped)).toEqual(projectValues(canonical));
  });

  it('XML → ODS → XML (semantic)', async () => {
    const canonical = canonicalSheets(false);
    const back = await hop(await hop(canonical, 'xml'), 'ods');
    const roundTripped = await hop(back, 'xml');
    expect(projectValues(roundTripped)).toEqual(projectValues(canonical));
  });

  it('TSV → XLSX → TSV (semantic)', async () => {
    const canonical = canonicalSheets(false);
    const back = await hop(await hop(canonical, 'tsv'), 'xlsx');
    const roundTripped = await hop(back, 'tsv');
    expect(projectValues(roundTripped)).toEqual(projectValues(canonical));
  });

  it('ODS → XLSX → ODS (exact grid equality, multi-sheet)', async () => {
    const canonical = canonicalSheets(true);
    const back = await hop(await hop(canonical, 'ods'), 'xlsx');
    const roundTripped = await hop(back, 'ods');
    expect(project(roundTripped)).toEqual(project(canonical));
  });

  it('percent values survive XLSX ↔ ODS (25% stays 25%)', async () => {
    const grid: GridSheet[] = [
      {
        name: 'Pct',
        columns: [col('share', 'number', { percent: true })],
        rows: [['25%'], ['50%']],
      },
    ];
    const viaOds = await hop(grid, 'ods');
    expect(viaOds[0]!.rows).toEqual([['25%'], ['50%']]);
    const back = await hop(viaOds, 'xlsx');
    expect(back[0]!.rows).toEqual([['25%'], ['50%']]);
  });

  it('DOCUMENTED LIMITATION: all-numeric codes lose leading zeros without a text-type hint', async () => {
    // Mirrors App behaviour: detectType sees only numbers → number column.
    // ODS import is the exception (columnTypes hint keeps text).
    const grid: GridSheet[] = [
      {
        name: 'Codes',
        columns: [col('code', 'text')],
        rows: [['00123'], ['007']],
      },
    ];
    const viaXlsx = await hop(grid, 'xlsx');
    // First import still carries the verbatim text, but the column is
    // now typed number — the loss lands on the NEXT export:
    expect(viaXlsx[0]!.columns[0]!.type).toBe('number');
    const viaXlsx2 = await hop(viaXlsx, 'xlsx');
    expect(viaXlsx2[0]!.rows).toEqual([['123'], ['7']]);
    const viaOds = await hop(grid, 'ods');
    expect(viaOds[0]!.rows).toEqual([['00123'], ['007']]);
    expect(viaOds[0]!.columns[0]!.type).toBe('text');
  });
});
