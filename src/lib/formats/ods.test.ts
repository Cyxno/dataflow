/**
 * Fase 5: ODS import/export, ZIP security, round-trips and metadata.
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { buildXlsxBuffer } from '../excel.js';
import { storedRecordToWorkbook, storedToWorkbook, workbookToStored } from '../storage.js';
import type { Column, Workbook } from '../types.js';
import { uid } from '../types.js';
import { CsvExportAdapter } from './csv-adapter.js';
import {
  extractOdsParts,
  inspectZipEntries,
  ODS_MIME,
  validateZipInfos,
} from './ods-import.js';
import { generateOds } from './ods-writer.js';
import {
  ensureOdsAdaptersRegistered,
  OdsExportAdapter,
  OdsImportAdapter,
} from './ods-adapter.js';
import { XlsxExportAdapter, XlsxImportAdapter } from './xlsx-adapter.js';
import { getExportAdapter, getImportAdapter } from './registry.js';
import {
  FormatExportError,
  FormatImportError,
  ImportCancelledError,
  type ImportSheetResult,
} from './types.js';

const importer = new OdsImportAdapter();
const exporter = new OdsExportAdapter();

const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" ' +
  'office:version="1.2"';

function contentDoc(tablesXml: string, automaticStyles = ''): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-content ${NS}>${automaticStyles}` +
    `<office:body><office:spreadsheet>${tablesXml}</office:spreadsheet></office:body>` +
    `</office:document-content>`
  );
}

function makeOdsBytes(
  tablesXml: string,
  opts: { stylesXml?: string; automaticStyles?: string; mimetype?: string; content?: string } = {},
): Uint8Array {
  const files: Zippable = {
    mimetype: [strToU8(opts.mimetype ?? ODS_MIME), { level: 0 }],
    'META-INF/manifest.xml': strToU8(
      `<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">` +
        `<manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${ODS_MIME}"/>` +
        `<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`,
    ),
    'content.xml': strToU8(opts.content ?? contentDoc(tablesXml, opts.automaticStyles ?? '')),
  };
  if (opts.stylesXml) files['styles.xml'] = strToU8(opts.stylesXml);
  return zipSync(files, { level: 6 });
}

const col = (label: string, extra: Partial<Column> = {}): Column => ({
  id: uid(),
  label,
  type: 'text',
  visible: true,
  width: 120,
  ...extra,
});

async function importBytes(bytes: Uint8Array, options?: unknown) {
  return importer.parse({ fileName: 'data.ods', data: bytes, options });
}

describe('ODS import', () => {
  it('imports multiple sheets with typed cells and preserves string "00123" as text hint', async () => {
    const bytes = makeOdsBytes(
      `<table:table table:name="People">` +
        `<table:table-row>` +
        `<table:table-cell office:value-type="string"><text:p>code</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="string"><text:p>amount</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="string"><text:p>when</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="string"><text:p>ok</text:p></table:table-cell>` +
        `</table:table-row>` +
        `<table:table-row>` +
        `<table:table-cell office:value-type="string"><text:p>00123</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="float" office:value="42.5"><text:p>42.5</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="date" office:date-value="2024-01-15"><text:p>2024-01-15</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="boolean" office:boolean-value="true"><text:p>TRUE</text:p></table:table-cell>` +
        `</table:table-row>` +
        `</table:table>` +
        `<table:table table:name="Second"><table:table-row>` +
        `<table:table-cell office:value-type="string"><text:p>x</text:p></table:table-cell>` +
        `</table:table-row></table:table>`,
    );
    const result = await importBytes(bytes);
    expect(result.format).toBe('ods');
    expect(result.sheets.map((s) => s.name)).toEqual(['People', 'Second']);
    const people = result.sheets[0]!;
    expect(people.labels).toEqual(['code', 'amount', 'when', 'ok']);
    expect(people.dataRows).toEqual([['00123', '42.5', '2024-01-15', 'true']]);
    // Type hints: string column stays text (no numeric coercion downstream).
    expect(people.columnTypes).toEqual(['text', 'number', 'date', 'boolean']);
    expect(people.source).toMatchObject({ format: 'ods', formulaCells: 0 });
  });

  it('expands repeated rows/columns and trims trailing empties', async () => {
    const bytes = makeOdsBytes(
      `<table:table table:name="S">` +
        `<table:table-row table:number-rows-repeated="2">` +
        `<table:table-cell office:value-type="string"><text:p>a</text:p></table:table-cell>` +
        `<table:table-cell table:number-columns-repeated="3"/>` +
        `<table:table-cell office:value-type="string"><text:p>z</text:p></table:table-cell>` +
        `</table:table-row>` +
        `<table:table-row table:number-rows-repeated="5000"/>` +
        `</table:table>`,
    );
    const result = await importBytes(bytes, { hasHeader: true });
    const sheet = result.sheets[0]!;
    expect(sheet.labels).toEqual(['a', 'Column 2', 'Column 3', 'Column 4', 'z']);
    // Two repeated copies: first is the header, one data row remains.
    expect(sheet.dataRows).toEqual([['a', '', '', '', 'z']]);
  });

  it('imports cached formula values, counts missing cache, warns', async () => {
    const bytes = makeOdsBytes(
      `<table:table table:name="Calc">` +
        `<table:table-row><table:table-cell office:value-type="string"><text:p>total</text:p></table:table-cell></table:table-row>` +
        `<table:table-row><table:table-cell office:formula="of:=SUM(A1:A2)" office:value-type="float" office:value="7"><text:p>7</text:p></table:table-cell></table:table-row>` +
        `<table:table-row><table:table-cell office:formula="of:=NOW()"><text:p></text:p></table:table-cell></table:table-row>` +
        `</table:table>`,
    );
    const result = await importBytes(bytes);
    expect(result.sheets[0]!.stats).toMatchObject({ formulaCells: 2, formulaWithoutValue: 1 });
    expect(result.sheets[0]!.dataRows[0]).toEqual(['7']);
    // The trailing cache-less formula row is empty and trimmed (XLSX parity).
    expect(result.sheets[0]!.dataRows).toHaveLength(1);
    expect(result.warnings.join(' ')).toContain('formula');
  });

  it('keeps merged values top-left and counts merges', async () => {
    const bytes = makeOdsBytes(
      `<table:table table:name="M">` +
        `<table:table-row><table:table-cell table:number-columns-spanned="2" office:value-type="string"><text:p>wide</text:p></table:table-cell><table:covered-table-cell/></table:table-row>` +
        `<table:table-row><table:table-cell office:value-type="string"><text:p>a</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>b</text:p></table:table-cell></table:table-row>` +
        `</table:table>`,
    );
    const result = await importBytes(bytes);
    expect(result.sheets[0]!.stats?.mergedCells).toBe(1);
    expect(result.sheets[0]!.dataRows[0]).toEqual(['wide', '']);
    expect(result.warnings.join(' ')).toContain('merged');
  });

  it('detects dates via cell styles when value-type is missing', async () => {
    const styles =
      `<?xml version="1.0"?><office:document-styles ${NS}><office:styles>` +
      `<number:date-style style:name="ds1"><number:year number:style="long"/></number:date-style>` +
      `<style:style style:name="celldate" style:data-style="ds1"/>` +
      `</office:styles></office:document-styles>`;
    const bytes = makeOdsBytes(
      `<table:table table:name="D"><table:table-row>` +
        `<table:table-cell table:style-name="celldate" office:value="45292"><text:p>2024-01-01</text:p></table:table-cell>` +
        `</table:table-row></table:table>`,
      { stylesXml: styles },
    );
    const result = await importBytes(bytes);
    expect(result.sheets[0]!.dataRows).toEqual([['2024-01-01']]);
    expect(result.sheets[0]!.columnTypes).toEqual(['date']);
  });

  it('selects a subset of worksheets and validates options', async () => {
    const bytes = makeOdsBytes(
      `<table:table table:name="A"><table:table-row><table:table-cell office:value-type="string"><text:p>1</text:p></table:table-cell></table:table-row></table:table>` +
        `<table:table-row/>` +
        `<table:table table:name="B"><table:table-row><table:table-cell office:value-type="string"><text:p>2</text:p></table:table-cell></table:table-row></table:table>`,
    );
    const subset = await importBytes(bytes, { includeSheets: ['B'] });
    expect(subset.sheets.map((s) => s.name)).toEqual(['B']);
    await expect(importBytes(bytes, { includeSheets: 'B' })).rejects.toBeInstanceOf(FormatImportError);
    await expect(importBytes(bytes, { includeSheets: ['nope'] })).rejects.toBeInstanceOf(FormatImportError);
  });

  it('honours cancellation', async () => {
    const bytes = makeOdsBytes('<table:table table:name="A"/>');
    const controller = new AbortController();
    controller.abort();
    await expect(
      importer.parse({ fileName: 'x.ods', data: bytes }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(ImportCancelledError);
  });

  it('probes sheet names without converting cells', async () => {
    const bytes = makeOdsBytes(
      '<table:table table:name="Eins"/><table:table table:name="Zwei"/>',
    );
    const probe = await importer.probe({
      fileName: 'book.ods',
      bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    });
    expect(probe.sheets.map((s) => s.name)).toEqual(['Eins', 'Zwei']);
  });
});

describe('ODS ZIP security', () => {
  it('inspects headers without inflating, then extracts allowlisted parts', async () => {
    const bytes = makeOdsBytes('<table:table table:name="A"/>');
    const infos = await inspectZipEntries(bytes);
    expect(infos?.map((i) => i.name)).toContain('mimetype');
    const parts = await extractOdsParts(bytes);
    expect(parts.contentXml).toContain('<table:table');
    expect(parts.mimetype).toBe(ODS_MIME);
  });

  it('rejects non-ZIP and corrupt inputs with typed errors', async () => {
    await expect(importBytes(new TextEncoder().encode('not a zip'))).rejects.toThrow(
      /could not be read as an OpenDocument/,
    );
    const corrupt = makeOdsBytes('<table:table table:name="A"/>');
    const truncated = corrupt.slice(0, Math.floor(corrupt.length / 2));
    await expect(importBytes(truncated)).rejects.toBeInstanceOf(FormatImportError);
  });

  it('rejects archives without content.xml and with a wrong mimetype', async () => {
    const noContent = zipSync({
      mimetype: [strToU8(ODS_MIME), { level: 0 }],
      'META-INF/manifest.xml': strToU8('<manifest:manifest/>'),
    });
    await expect(importBytes(noContent)).rejects.toThrow(/no content part/);

    const wrongMime = makeOdsBytes('<table:table table:name="A"/>', {
      mimetype: 'application/vnd.ms-excel',
    });
    await expect(importBytes(wrongMime)).rejects.toThrow(/not an OpenDocument/);
  });

  it('validateZipInfos enforces entry, size and ratio caps (pure)', () => {
    const many = Array.from({ length: 600 }, (_, i) => ({
      name: `f${i}`,
      originalSize: 10,
      compression: 8,
    }));
    expect(() => validateZipInfos(many, 1024)).toThrow(/parts/);
    expect(() =>
      validateZipInfos([{ name: 'content.xml', originalSize: 300 * 1024 * 1024, compression: 8 }], 1024 * 1024),
    ).toThrow(/too large/);
    expect(() =>
      validateZipInfos([{ name: 'content.xml', originalSize: 600 * 1024 * 1024, compression: 8 }], 100 * 1024 * 1024),
    ).toThrow(/too large/);
    // Ratio bomb: 400 MB uncompressed (two entries under the per-entry
    // cap, under the total cap) from a 1 MB archive.
    expect(() =>
      validateZipInfos(
        [
          { name: 'content.xml', originalSize: 200 * 1024 * 1024, compression: 8 },
          { name: 'styles.xml', originalSize: 200 * 1024 * 1024, compression: 8 },
        ],
        1024 * 1024,
      ),
    ).toThrow(/compresses suspiciously/);
    expect(() =>
      validateZipInfos([{ name: 'content.xml', originalSize: 1000, compression: 8 }], 100_000),
    ).not.toThrow();
  });

  it('refuses repeated-row expansion bombs before materialising', async () => {
    const bytes = makeOdsBytes(
      `<table:table table:name="B"><table:table-row table:number-rows-repeated="2000000">` +
        `<table:table-cell office:value-type="string"><text:p>x</text:p></table:table-cell>` +
        `</table:table-row></table:table>`,
    );
    await expect(importBytes(bytes)).rejects.toThrow(/limit/);
  });

  it('refuses entity declarations inside content.xml', async () => {
    const bytes = makeOdsBytes('', {
      content:
        `<?xml version="1.0"?><!DOCTYPE office:document-content [<!ENTITY x SYSTEM "file:///etc/passwd">]>` +
        contentDoc('<table:table table:name="A"/>'),
    });
    await expect(importBytes(bytes)).rejects.toThrow(/entities/);
  });
});

describe('ODS export package', () => {
  it('writes mimetype first, stored, with manifest and typed cells', async () => {
    const bytes = await generateOds([
      {
        name: 'People',
        columns: [
          col('name'),
          col('age', { type: 'number' }),
          col('when', { type: 'date' }),
          col('ok', { type: 'boolean' }),
          col('share', { type: 'number', percent: true }),
          col('price', { type: 'currency', currencySymbol: '€' }),
        ],
        rows: [['Alice', '30', '2024-01-15', 'true', '25%', '12.5']],
      },
    ]);
    const infos = await inspectZipEntries(bytes);
    expect(infos?.[0]).toMatchObject({ name: 'mimetype' });
    expect(infos?.find((i) => i.name === 'mimetype')?.compression).toBe(0);
    expect(infos?.map((i) => i.name)).toEqual(
      expect.arrayContaining(['META-INF/manifest.xml', 'content.xml', 'styles.xml', 'meta.xml']),
    );
    const parts = await extractOdsParts(bytes);
    expect(parts.contentXml).toContain('office:value-type="float" office:value="30"');
    expect(parts.contentXml).toContain('office:date-value="2024-01-15"');
    expect(parts.contentXml).toContain('office:boolean-value="true"');
    expect(parts.contentXml).toContain('office:value-type="percentage" office:value="0.25"');
    expect(parts.contentXml).toContain('office:value-type="currency" office:currency="EUR"');
    expect(parts.manifestXml).toContain('manifest:full-path="content.xml"');
  });

  it('sanitises and de-duplicates sheet names', async () => {
    const bytes = await generateOds([
      { name: 'Bad/Name:One', columns: [col('a')], rows: [['1']] },
      { name: 'Bad/Name:One', columns: [col('b')], rows: [['2']] },
    ]);
    const parts = await extractOdsParts(bytes);
    expect(parts.contentXml).toContain('table:name="Bad Name One"');
    expect(parts.contentXml).toContain('table:name="Bad Name One (2)"');
  });
});

describe('ODS round-trips', () => {
  function columnsFromResult(sheet: ImportSheetResult): Column[] {
    return sheet.labels.map((label, ci) => ({
      id: uid(),
      label,
      type: sheet.columnTypes?.[ci] ?? 'text',
      visible: true,
      width: 120,
    }));
  }

  it('ODS → Workbook → ODS preserves sheets, types and values', async () => {
    const original = makeOdsBytes(
      `<table:table table:name="People">` +
        `<table:table-row>` +
        `<table:table-cell office:value-type="string"><text:p>code</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="string"><text:p>amount</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="string"><text:p>when</text:p></table:table-cell>` +
        `</table:table-row>` +
        `<table:table-row>` +
        `<table:table-cell office:value-type="string"><text:p>00123</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="float" office:value="42.5"><text:p>42.5</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="date" office:date-value="2024-01-15"><text:p>2024-01-15</text:p></table:table-cell>` +
        `</table:table-row></table:table>` +
        `<table:table table:name="Empty"><table:table-row/></table:table>`,
    );
    const first = await importBytes(original);
    const sheets = first.sheets.map((s) => ({
      name: s.name,
      columns: columnsFromResult(s),
      rows: s.dataRows,
      ...(s.source ? { source: s.source } : {}),
    }));
    const blob = await exporter.build(sheets, { format: 'ods' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const back = await importBytes(bytes);
    expect(back.sheets.map((s) => s.name)).toEqual(['People', 'Empty']);
    expect(back.sheets[0]!.labels).toEqual(['code', 'amount', 'when']);
    expect(back.sheets[0]!.dataRows).toEqual([['00123', '42.5', '2024-01-15']]);
    expect(back.sheets[0]!.columnTypes).toEqual(['text', 'number', 'date']);
  });

  it('XLSX → ODS → Workbook preserves values', async () => {
    const xlsxBytes = new Uint8Array(
      await buildXlsxBuffer(
        [col('name'), col('age', { type: 'number' })],
        [['Alice', '30'], ['Bob', '25']],
        { sheetName: 'People', styledHeaders: true, bandedRows: true, freezeHeader: true, autoFilter: true, autoWidths: true },
      ),
    );
    const xlsxImports = new XlsxImportAdapter();
    const parsed = await xlsxImports.parse({ fileName: 'p.xlsx', data: xlsxBytes });
    const sheet = parsed.sheets[0]!;
    const blob = await exporter.build(
      [{ name: sheet.name, columns: columnsFromResult(sheet), rows: sheet.dataRows }],
      { format: 'ods' },
    );
    const back = await importBytes(new Uint8Array(await blob.arrayBuffer()));
    expect(back.sheets[0]!.labels).toEqual(['name', 'age']);
    expect(back.sheets[0]!.dataRows).toEqual([
      ['Alice', '30'],
      ['Bob', '25'],
    ]);
  });

  it('ODS → XLSX and ODS → CSV preserve values', async () => {
    const bytes = makeOdsBytes(
      `<table:table table:name="D">` +
        `<table:table-row><table:table-cell office:value-type="string"><text:p>name</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="string"><text:p>city</text:p></table:table-cell></table:table-row>` +
        `<table:table-row><table:table-cell office:value-type="string"><text:p>Alice</text:p></table:table-cell>` +
        `<table:table-cell office:value-type="string"><text:p>café ☕</text:p></table:table-cell></table:table-row>` +
        `</table:table>`,
    );
    const parsed = await importBytes(bytes);
    const sheet = parsed.sheets[0]!;
    const columns = columnsFromResult(sheet);

    const xlsxBlob = await new XlsxExportAdapter().build(
      [{ name: sheet.name, columns, rows: sheet.dataRows }],
      {
        format: 'xlsx',
        excel: {
          sheetName: sheet.name,
          styledHeaders: true,
          bandedRows: true,
          freezeHeader: true,
          autoFilter: true,
          autoWidths: true,
        },
      },
    );
    const xlsxBack = await new XlsxImportAdapter().parse({
      fileName: 'back.xlsx',
      data: new Uint8Array(await xlsxBlob.arrayBuffer()),
    });
    expect(xlsxBack.sheets[0]!.dataRows).toEqual([['Alice', 'café ☕']]);

    const csvBlob = await new CsvExportAdapter().build(
      [{ name: sheet.name, columns, rows: sheet.dataRows }],
      { format: 'csv' },
    );
    expect(await csvBlob.text()).toContain('Alice,café ☕');
  });

  it('handles a large sheet (50k rows) within sane time', async () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => [`row-${i}`, String(i)]);
    const t0 = Date.now();
    const blob = await exporter.build(
      [{ name: 'Big', columns: [col('name'), col('n', { type: 'number' })], rows }],
      { format: 'ods' },
    );
    const exportMs = Date.now() - t0;
    const t1 = Date.now();
    const back = await importBytes(new Uint8Array(await blob.arrayBuffer()));
    const importMs = Date.now() - t1;
    expect(back.sheets[0]!.dataRows).toHaveLength(50_000);
    expect(back.sheets[0]!.dataRows[49_999]).toEqual(['row-49999', '49999']);
    console.log(`[ods 50k] export=${exportMs}ms import=${importMs}ms`);
  }, 60_000);
});

describe('ODS metadata, registry and edge cases', () => {
  it('rejects empty exports and honours cancellation', async () => {
    await expect(exporter.build([], { format: 'ods' })).rejects.toBeInstanceOf(FormatExportError);
    const controller = new AbortController();
    controller.abort();
    await expect(
      exporter.build(
        [{ name: 'D', columns: [col('a')], rows: [['1']] }],
        { format: 'ods' },
        { signal: controller.signal },
      ),
    ).rejects.toBeInstanceOf(ImportCancelledError);
  });

  it('provenance survives the storage round-trip', () => {
    const wb: Workbook = {
      id: 'wb-ods',
      name: 'odswb',
      sheets: [
        {
          id: 'sh1',
          name: 'Data',
          dataset: {
            id: 'ds1',
            name: 'odswb',
            columns: [
              { id: 'c1', label: 'code', type: 'text', visible: true, width: 100 },
            ],
            rows: [['00123']],
          },
          frozenColumnIds: [],
          source: { format: 'ods', formulaCells: 3, formulaWithoutValue: 1, mergedCells: 2 },
        },
      ],
      activeSheetId: 'sh1',
      createdAt: 1,
      updatedAt: 2,
    };
    const revived = JSON.parse(JSON.stringify(workbookToStored(wb)));
    const back = storedToWorkbook(storedRecordToWorkbook(revived)!);
    expect(back.sheets[0]!.source).toEqual({
      format: 'ods',
      formulaCells: 3,
      formulaWithoutValue: 1,
      mergedCells: 2,
    });
    expect(back.sheets[0]!.dataset.columns[0]!.type).toBe('text');
  });

  it('registers lazily into the shared registry', async () => {
    await ensureOdsAdaptersRegistered();
    expect(getImportAdapter('ods')).toBeInstanceOf(OdsImportAdapter);
    expect(getExportAdapter('ods')).toBeInstanceOf(OdsExportAdapter);
    await ensureOdsAdaptersRegistered();
  });
});
