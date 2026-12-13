/**
 * Fase 1 contract tests for the unified format architecture:
 * detector ranking, registry behaviour, CSV/XLSX adapter contracts
 * (regression-pinned to 0.4.0 behaviour), and the additive metadata
 * model through storage round-trips (with and without metadata,
 * including hand-built 0.4.0-shaped records).
 */
import { describe, expect, it } from 'vitest';
import { buildXlsxBuffer } from '../excel.js';
import {
  sanitizeSheetSource,
  storedRecordToWorkbook,
  storedToWorkbook,
  workbookToStored,
  type StoredWorkbook,
} from '../storage.js';
import type { Column, Workbook } from '../types.js';
import { uid } from '../types.js';
import { CsvExportAdapter, CsvImportAdapter } from './csv-adapter.js';
import { detectFormat, hasZipSignature, primaryFormat, sniffZipEntries } from './detect.js';
import {
  getExportAdapter,
  getImportAdapter,
  hasExportAdapter,
  hasImportAdapter,
  registerImportAdapter,
  registeredExportFormats,
  registeredImportFormats,
} from './registry.js';
import {
  FormatExportError,
  FormatImportError,
  FormatNotRegisteredError,
  ImportCancelledError,
} from './types.js';
import { XlsxExportAdapter, XlsxImportAdapter } from './xlsx-adapter.js';
import { DEFAULT_EXCEL_OPTIONS } from '../excel.js';

const enc = new TextEncoder();
const head = (s: string) => enc.encode(s.slice(0, 8192));

const sampleColumns: Column[] = [
  { id: 'c1', label: 'Name', type: 'text', visible: true, width: 120 },
  { id: 'c2', label: 'Age', type: 'number', visible: true, width: 80 },
];

/* ------------------------------------------------------------------ */
/* Detector                                                            */
/* ------------------------------------------------------------------ */

describe('format detector', () => {
  it('classifies ZIP packages by entry content, not filename', () => {
    const xlsx = primaryFormat({
      fileName: 'misnamed.csv',
      zipEntries: ['xl/workbook.xml', 'xl/worksheets/sheet1.xml'],
    });
    expect(xlsx).toMatchObject({ format: 'xlsx', confidence: 'high', reason: 'zip-workbook' });

    const ods = primaryFormat({
      fileName: 'data.xlsx',
      zipEntries: ['mimetype', 'META-INF/manifest.xml', 'content.xml'],
    });
    expect(ods).toMatchObject({ format: 'ods', confidence: 'high', reason: 'zip-ods' });
  });

  it('sniffs JSON and XML from content', () => {
    expect(primaryFormat({ fileName: 'blob', head: head('  [{"a":1}]') })?.format).toBe('json');
    expect(primaryFormat({ fileName: 'blob', head: head('{"data":[]}') })?.format).toBe('json');
    expect(
      primaryFormat({ fileName: 'blob', head: head('<?xml version="1.0"?><root/>') })?.format,
    ).toBe('xml');
    expect(primaryFormat({ fileName: 'blob', head: head('<customers><customer/></customers>') })?.format).toBe('xml');
  });

  it('uses extension and legacy .txt behaviour', () => {
    expect(primaryFormat({ fileName: 'people.tsv' })).toMatchObject({ format: 'tsv' });
    expect(primaryFormat({ fileName: 'people.tab' })).toMatchObject({ format: 'tsv' });
    expect(primaryFormat({ fileName: 'notes.txt' })).toMatchObject({
      format: 'csv',
      confidence: 'low',
      reason: 'legacy-txt',
    });
    expect(primaryFormat({ fileName: 'book.ods' })).toMatchObject({ format: 'ods', confidence: 'high' });
    expect(primaryFormat({ fileName: 'data.json' })).toMatchObject({ format: 'json', confidence: 'high' });
  });

  it('scores tab-delimited text above the legacy txt fallback', () => {
    const winner = primaryFormat({ fileName: 'paste.txt', head: head('a\tb\tc\n1\t2\t3\n') });
    expect(winner).toMatchObject({ format: 'tsv', reason: 'delimiter-tab' });
  });

  it('returns no candidates for unknown input', () => {
    expect(detectFormat({ fileName: 'archive.xyz' })).toEqual([]);
    expect(primaryFormat({ fileName: 'archive.xyz' })).toBeNull();
  });

  it('content beats a misleading extension', () => {
    const winner = primaryFormat({ fileName: 'data.csv', head: head('[{"a":1}]') });
    expect(winner?.format).toBe('json');
  });

  it('sniffZipEntries lists entries without inflating, and rejects non-zips', async () => {
    const buffer = await buildXlsxBuffer(sampleColumns, [['Ada', '36']], {
      ...DEFAULT_EXCEL_OPTIONS,
      sheetName: 'Data',
    });
    const bytes = new Uint8Array(buffer);
    expect(hasZipSignature(bytes)).toBe(true);
    const entries = await sniffZipEntries(bytes);
    expect(entries).toContain('xl/workbook.xml');
    expect(await sniffZipEntries(enc.encode('not a zip'))).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

describe('adapter registry', () => {
  it('registers CSV, TSV, JSON and XLSX by default', () => {
    expect(registeredImportFormats().sort()).toEqual(['csv', 'json', 'tsv', 'xlsx']);
    expect(registeredExportFormats().sort()).toEqual(['csv', 'json', 'tsv', 'xlsx']);
    expect(getImportAdapter('csv')).toBeInstanceOf(CsvImportAdapter);
    expect(getImportAdapter('xlsx')).toBeInstanceOf(XlsxImportAdapter);
    expect(getExportAdapter('csv')).toBeInstanceOf(CsvExportAdapter);
    expect(getExportAdapter('xlsx')).toBeInstanceOf(XlsxExportAdapter);
  });

  it('future formats are detectable but not registered yet (ods; xml is lazy)', () => {
    // XML registers lazily (see xml-adapter.ensureXmlAdaptersRegistered)
    // so fast-xml-parser stays out of the main bundle.
    expect(hasImportAdapter('xml')).toBe(false);
    expect(hasExportAdapter('xml')).toBe(false);
    for (const f of ['ods'] as const) {
      expect(hasImportAdapter(f)).toBe(false);
      expect(hasExportAdapter(f)).toBe(false);
      expect(() => getImportAdapter(f)).toThrow(FormatNotRegisteredError);
      expect(() => getExportAdapter(f)).toThrow(FormatNotRegisteredError);
    }
  });

  it('rejects duplicate registration loudly', () => {
    expect(() => registerImportAdapter(new CsvImportAdapter())).toThrow(/already registered/);
  });
});

/* ------------------------------------------------------------------ */
/* CSV adapter (0.4.0 regression contract)                             */
/* ------------------------------------------------------------------ */

describe('CSV import adapter', () => {
  const adapter = new CsvImportAdapter();

  it('parses with auto-detected delimiter and header (0.4.0 behaviour)', async () => {
    const result = await adapter.parse({
      fileName: 'people.csv',
      text: 'name;age\nAlice;30\nBob;25\n',
    });
    expect(result.format).toBe('csv');
    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0]!.labels).toEqual(['name', 'age']);
    expect(result.sheets[0]!.dataRows).toEqual([
      ['Alice', '30'],
      ['Bob', '25'],
    ]);
    expect(result.sheets[0]!.source).toEqual({ format: 'csv' });
    expect(result.failedSheets).toEqual([]);
    expect(result.totalCells).toBe(4);
  });

  it('honours explicit delimiter / hasHeader options', async () => {
    const result = await adapter.parse({
      fileName: 'people.csv',
      text: 'Alice,30\nBob,25\n',
      options: { hasHeader: false },
    });
    expect(result.sheets[0]!.labels).toEqual(['Column 1', 'Column 2']);
    expect(result.sheets[0]!.dataRows).toHaveLength(2);
  });

  it('strips BOM and probes without parsing', async () => {
    const probe = await adapter.probe({
      fileName: 'people.csv',
      bytes: enc.encode('\uFEFFa,b\n1,2').buffer as ArrayBuffer,
    });
    expect(probe.sheets).toEqual([{ name: 'people' }]);
    const parsed = await adapter.parse({ fileName: 'bom.csv', text: '\uFEFFa,b\n1,2\n' });
    expect(parsed.sheets[0]!.labels).toEqual(['a', 'b']);
  });

  it('rejects empty files and invalid options with typed errors', async () => {
    await expect(adapter.parse({ fileName: 'empty.csv', text: '' })).rejects.toBeInstanceOf(
      FormatImportError,
    );
    await expect(
      adapter.parse({ fileName: 'x.csv', text: 'a,b\n', options: { delimiter: ';;' } }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(
      adapter.parse({ fileName: 'x.csv', text: 'a,b\n', options: 'nope' }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(adapter.parse({ fileName: 'x.csv' })).rejects.toBeInstanceOf(FormatImportError);
  });

  it('honours cancellation before parsing', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      adapter.parse({ fileName: 'x.csv', text: 'a,b\n1,2\n' }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(ImportCancelledError);
  });
});

describe('CSV export adapter', () => {
  const adapter = new CsvExportAdapter();
  const sheet = { name: 'Data', columns: sampleColumns, rows: [['Alice', '30'], ['=1+1', '25']] };

  it('exports header + sanitised rows (0.4.0 behaviour)', async () => {
    const blob = await adapter.build([sheet], { format: 'csv' });
    const text = await blob.text();
    expect(text).toContain('Name,Age\r\n');
    expect(text).toContain('Alice,30\r\n');
    expect(text).toContain("'=1+1"); // formula-injection neutralised
  });

  it('supports header-less output and custom delimiters', async () => {
    const blob = await adapter.build([sheet], { format: 'csv', delimiter: '\t', includeHeader: false });
    const text = await blob.text();
    expect(text.startsWith('Alice\t30\r\n')).toBe(true);
    expect(text).not.toContain('Name');
  });

  it('rejects multi-sheet and empty exports explicitly', async () => {
    await expect(adapter.build([sheet, sheet], { format: 'csv' })).rejects.toBeInstanceOf(
      FormatExportError,
    );
    await expect(adapter.build([], { format: 'csv' })).rejects.toBeInstanceOf(FormatExportError);
  });
});

/* ------------------------------------------------------------------ */
/* XLSX adapter (0.4.0 regression contract)                            */
/* ------------------------------------------------------------------ */

describe('XLSX adapters', () => {
  const importer = new XlsxImportAdapter();
  const exporter = new XlsxExportAdapter();

  async function sampleBytes(): Promise<Uint8Array> {
    const buffer = await buildXlsxBuffer(sampleColumns, [['Ada', '36'], ['Bob', '28']], {
      ...DEFAULT_EXCEL_OPTIONS,
      sheetName: 'People',
    });
    return new Uint8Array(buffer);
  }

  it('probes sheet names from a real workbook', async () => {
    const bytes = await sampleBytes();
    const probe = await importer.probe({
      fileName: 'people.xlsx',
      bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    });
    expect(probe.format).toBe('xlsx');
    expect(probe.sheets.map((s) => s.name)).toEqual(['People']);
    expect(probe.sheets[0]!.target).toBeTruthy();
  });

  it('parses single-sheet workbooks into the unified result', async () => {
    const bytes = await sampleBytes();
    const result = await importer.parse(
      { fileName: 'people.xlsx', data: bytes },
      {},
    );
    expect(result.format).toBe('xlsx');
    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0]!.name).toBe('People');
    expect(result.sheets[0]!.labels).toEqual(['Name', 'Age']);
    expect(result.sheets[0]!.dataRows).toEqual([
      ['Ada', '36'],
      ['Bob', '28'],
    ]);
    expect(result.sheets[0]!.source?.format).toBe('xlsx');
    expect(result.sheets[0]!.stats?.formulaCells).toBe(0);
  });

  it('rejects non-workbook bytes with a typed error', async () => {
    await expect(
      importer.parse({ fileName: 'fake.xlsx', data: enc.encode('hello') }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(
      importer.parse({ fileName: 'fake.xlsx', data: enc.encode('hello'), options: { mode: 'everything' } }),
    ).rejects.toBeInstanceOf(FormatImportError);
  });

  it('exports via the existing writer and round-trips through import', async () => {
    const blob = await exporter.build(
      [{ name: 'People', columns: sampleColumns, rows: [['Ada', '36'], ['Bob', '28']] }],
      { format: 'xlsx', excel: { ...DEFAULT_EXCEL_OPTIONS, sheetName: 'People' } },
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(bytes[0]).toBe(0x50); // PK zip signature — the custom writer ran
    const back = await importer.parse({ fileName: 'roundtrip.xlsx', data: bytes });
    expect(back.sheets[0]!.labels).toEqual(['Name', 'Age']);
    expect(back.sheets[0]!.dataRows).toEqual([
      ['Ada', '36'],
      ['Bob', '28'],
    ]);
  });

  it('rejects empty multi-sheet exports before touching the writer', async () => {
    await expect(
      exporter.build([], { format: 'xlsx', excel: { ...DEFAULT_EXCEL_OPTIONS } }),
    ).rejects.toBeInstanceOf(FormatExportError);
  });
});

/* ------------------------------------------------------------------ */
/* Metadata model + storage compatibility                              */
/* ------------------------------------------------------------------ */

function workbookWithMetadata(): Workbook {
  const columns: Column[] = [
    { id: 'c1', label: 'address.city', type: 'text', visible: true, width: 120, sourcePath: 'address.city', sourceKind: 'value' },
    { id: 'c2', label: '@id', type: 'number', visible: true, width: 80, sourcePath: '@id', sourceKind: 'attribute' },
  ];
  return {
    id: 'wb-meta',
    name: 'meta',
    sheets: [
      {
        id: 'sh1',
        name: 'Data',
        dataset: { id: 'ds1', name: 'meta', columns, rows: [['Amsterdam', '1']] },
        frozenColumnIds: [],
        source: {
          format: 'xml',
          rootElement: 'customers',
          recordElement: 'customer',
          attributePrefix: '@',
          namespaces: [{ prefix: 'ns', uri: 'https://example.invalid/ns' }],
        },
      },
    ],
    activeSheetId: 'sh1',
    createdAt: 1,
    updatedAt: 2,
  };
}

describe('metadata storage round-trip', () => {
  it('preserves worksheet source and column paths through IndexedDB-shaped storage', () => {
    const stored = workbookToStored(workbookWithMetadata());
    // Simulate the structured-clone boundary of IndexedDB.
    const revived = JSON.parse(JSON.stringify(stored)) as StoredWorkbook;
    const wb = storedToWorkbook(storedRecordToWorkbook(revived)!);
    expect(wb.sheets[0]!.source).toEqual({
      format: 'xml',
      rootElement: 'customers',
      recordElement: 'customer',
      attributePrefix: '@',
      namespaces: [{ prefix: 'ns', uri: 'https://example.invalid/ns' }],
    });
    expect(wb.sheets[0]!.dataset.columns[0]).toMatchObject({
      sourcePath: 'address.city',
      sourceKind: 'value',
    });
    expect(wb.sheets[0]!.dataset.columns[1]).toMatchObject({
      sourcePath: '@id',
      sourceKind: 'attribute',
    });
  });

  it('loads 0.4.0-shaped records (no source anywhere) without loss', () => {
    const legacy: StoredWorkbook = {
      version: 2,
      id: 'wb-old',
      name: 'old',
      sheets: [
        {
          id: 'sh-old',
          name: 'Sheet',
          columns: sampleColumns,
          rows: [['Ada', '36']],
        },
      ],
      activeSheetId: 'sh-old',
      createdAt: 1,
      updatedAt: 2,
      totalCells: 2,
    };
    const wb = storedToWorkbook(storedRecordToWorkbook(legacy)!);
    expect(wb.sheets[0]!.source).toBeUndefined();
    expect(wb.sheets[0]!.dataset.columns).toEqual(sampleColumns);
    expect(wb.sheets[0]!.dataset.rows).toEqual([['Ada', '36']]);
  });

  it('drops junk source metadata field-by-field instead of failing the load', () => {
    const stored = workbookToStored(workbookWithMetadata());
    (stored.sheets[0] as unknown as Record<string, unknown>).source = {
      format: 'xml',
      rootElement: 42,
      namespaces: [{ prefix: 'ns' }, null, { prefix: 'ok', uri: 'urn:x' }],
      formulaCells: -3,
      recordElement: 'customer',
    };
    const revived = storedRecordToWorkbook(JSON.parse(JSON.stringify(stored)) as StoredWorkbook);
    const wb = storedToWorkbook(revived!);
    expect(wb.sheets[0]!.source).toEqual({
      format: 'xml',
      recordElement: 'customer',
      namespaces: [{ prefix: 'ok', uri: 'urn:x' }],
    });
  });

  it('sanitizeSheetSource is tolerant and total', () => {
    expect(sanitizeSheetSource(undefined)).toBeUndefined();
    expect(sanitizeSheetSource('xml')).toBeUndefined();
    expect(sanitizeSheetSource({ format: 'yaml' })).toBeUndefined();
    expect(sanitizeSheetSource({})).toBeUndefined();
    expect(sanitizeSheetSource({ format: 'json', rootPath: 'data', arrayHandling: 'explode' })).toEqual({
      format: 'json',
      rootPath: 'data',
    });
  });

  it('new workbook ids stay unique per sheet dataset construction', () => {
    expect(uid()).not.toBe(uid());
  });
});
