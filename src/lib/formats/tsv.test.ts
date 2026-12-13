/**
 * Fase 2 (TSV) tests: adapter contract on the shared delimited engine,
 * quoting correctness, detector TSV-vs-CSV disambiguation, and the
 * backwards-compatible import-profile `format` extension.
 */
import { describe, expect, it } from 'vitest';
import type { Column } from '../types.js';
import {
  createImportProfile,
  parseStoredProfiles,
  sanitizeSettings,
} from '../import-profiles.js';
import { CsvExportAdapter, CsvImportAdapter } from './csv-adapter.js';
import { detectFormat, primaryFormat } from './detect.js';
import { getExportAdapter, getImportAdapter } from './registry.js';
import { TsvExportAdapter, TsvImportAdapter } from './tsv-adapter.js';
import { FormatExportError, FormatImportError, ImportCancelledError } from './types.js';

const enc = new TextEncoder();
const head = (s: string) => enc.encode(s.slice(0, 8192));

const cols: Column[] = [
  { id: 'c1', label: 'Name', type: 'text', visible: true, width: 120 },
  { id: 'c2', label: 'Note', type: 'text', visible: true, width: 200 },
  { id: 'c3', label: 'City', type: 'text', visible: true, width: 120 },
];

describe('TSV import adapter', () => {
  const adapter = new TsvImportAdapter();

  it('parses tab-separated text with header detection', async () => {
    const result = await adapter.parse({
      fileName: 'people.tsv',
      text: 'name\tage\tcity\nAlice\t30\tAmsterdam\nBob\t25\tRotterdam\n',
    });
    expect(result.format).toBe('tsv');
    expect(result.sheets[0]!.labels).toEqual(['name', 'age', 'city']);
    expect(result.sheets[0]!.dataRows).toEqual([
      ['Alice', '30', 'Amsterdam'],
      ['Bob', '25', 'Rotterdam'],
    ]);
    expect(result.sheets[0]!.source).toEqual({ format: 'tsv' });
    expect(result.warnings).toEqual([]);
  });

  it('accepts the .tab extension and probes the base name', async () => {
    const probe = await adapter.probe({
      fileName: 'export.tab',
      bytes: enc.encode('a\tb\n1\t2').buffer as ArrayBuffer,
    });
    expect(probe.format).toBe('tsv');
    expect(probe.sheets).toEqual([{ name: 'export' }]);
    expect(adapter.extensions).toEqual(['.tsv', '.tab']);
    expect(adapter.mimeTypes).toEqual(['text/tab-separated-values']);
  });

  it('strips a UTF-8 BOM from the first label', async () => {
    const result = await adapter.parse({
      fileName: 'bom.tsv',
      text: '\uFEFFname\tage\nAlice\t30\n',
    });
    expect(result.sheets[0]!.labels).toEqual(['name', 'age']);
  });

  it('reads quoted fields with embedded tabs and newlines', async () => {
    const result = await adapter.parse({
      fileName: 'quoted.tsv',
      text: 'a\tb\n"x\ty"\t"line1\nline2"\n"say ""hi"""\tplain\n',
    });
    expect(result.sheets[0]!.dataRows).toEqual([
      ['x\ty', 'line1\nline2'],
      ['say "hi"', 'plain'],
    ]);
  });

  it('preserves unicode and empty fields/lines', async () => {
    const result = await adapter.parse({
      fileName: 'uni.tsv',
      text: 'pad\tnote\tplaats\ncafé\t☕\t✓ klaar\n\tλ\n\nZürich\t\t\n',
    });
    const rows = result.sheets[0]!.dataRows;
    expect(rows[0]).toEqual(['café', '☕', '✓ klaar']);
    expect(rows[1]).toEqual(['', 'λ', '']);
    // Internal empty line survives as an empty row; trailing empty line is dropped.
    expect(rows[2]).toEqual(['', '', '']);
    expect(rows[3]).toEqual(['Zürich', '', '']);
    expect(rows).toHaveLength(4);
  });

  it('supports files without a header row', async () => {
    const auto = await adapter.parse({
      fileName: 'nohead.tsv',
      text: 'Alice\t30\nBob\t25\n',
    });
    expect(auto.sheets[0]!.labels).toEqual(['Column 1', 'Column 2']);
    expect(auto.sheets[0]!.dataRows).toHaveLength(2);

    const explicit = await adapter.parse({
      fileName: 'nohead.tsv',
      text: 'name\tage\nAlice\t30\n',
      options: { hasHeader: false },
    });
    expect(explicit.sheets[0]!.labels).toEqual(['Column 1', 'Column 2']);
    expect(explicit.sheets[0]!.dataRows[0]).toEqual(['name', 'age']);
  });

  it('rejects empty files and invalid options with typed errors', async () => {
    await expect(adapter.parse({ fileName: 'empty.tsv', text: '' })).rejects.toBeInstanceOf(
      FormatImportError,
    );
    await expect(adapter.parse({ fileName: 'nl.tsv', text: '\n\n' })).rejects.toBeInstanceOf(
      FormatImportError,
    );
    await expect(
      adapter.parse({ fileName: 'x.tsv', text: 'a\tb\n', options: { delimiter: ';;' } }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(
      adapter.parse({ fileName: 'x.tsv', text: 'a\tb\n', options: 42 }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(adapter.parse({ fileName: 'x.tsv' })).rejects.toBeInstanceOf(FormatImportError);
  });

  it('honours cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      adapter.parse({ fileName: 'x.tsv', text: 'a\tb\n1\t2\n' }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(ImportCancelledError);
  });

  it('is registered in the Fase 1 registry', () => {
    expect(getImportAdapter('tsv')).toBeInstanceOf(TsvImportAdapter);
    const csv = getImportAdapter('csv');
    expect(csv).toBeInstanceOf(CsvImportAdapter);
    expect(csv.id).toBe('csv');
  });
});

describe('TSV export adapter', () => {
  const adapter = new TsvExportAdapter();
  const sheet = {
    name: 'Data',
    columns: cols,
    rows: [
      ['Alice', 'plain', 'Amsterdam'],
      ['x\ty', 'line1\nline2', 'say "hi"'],
      ['café', '', '=1+1'],
    ],
  };

  it('exports tab-separated output with header and needed-only quoting', async () => {
    const blob = await adapter.build([sheet], { format: 'tsv' });
    expect(blob.type).toBe('text/tab-separated-values;charset=utf-8');
    const text = await blob.text();
    const lines = text.split('\r\n');
    expect(lines[0]).toBe('Name\tNote\tCity');
    expect(lines[1]).toBe('Alice\tplain\tAmsterdam');
    expect(lines[2]).toBe('"x\ty"\t"line1\nline2"\t"say ""hi"""');
    // Empty middle value stays empty; formula-like value is neutralised.
    expect(lines[3]).toBe("café\t\t'=1+1");
  });

  it('omits the header when includeHeader is false', async () => {
    const blob = await adapter.build([sheet], { format: 'tsv', includeHeader: false });
    const text = await blob.text();
    expect(text.startsWith('Alice\tplain\tAmsterdam\r\n')).toBe(true);
    expect(text).not.toContain('Name\tNote');
  });

  it('rejects multi-sheet and empty exports explicitly', async () => {
    await expect(adapter.build([sheet, sheet], { format: 'tsv' })).rejects.toBeInstanceOf(
      FormatExportError,
    );
    await expect(adapter.build([], { format: 'tsv' })).rejects.toBeInstanceOf(FormatExportError);
  });

  it('honours cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      adapter.build([sheet], { format: 'tsv' }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(ImportCancelledError);
  });

  it('metadata: extension and multi-sheet capability', () => {
    expect(adapter.fileExtension).toBe('.tsv');
    expect(adapter.supportsMultiSheet).toBe(false);
    expect(getExportAdapter('tsv')).toBeInstanceOf(TsvExportAdapter);
  });
});

describe('TSV round-trips', () => {
  it('import → export → import preserves labels and tricky cells', async () => {
    const importer = new TsvImportAdapter();
    const exporter = new TsvExportAdapter();
    const source =
      'name\tnote\tcity\nAlice\t"tab\there"\tcafé\nBob\t"multi\nline"\t✓\n\t"say ""hi"""\t\n';
    const first = await importer.parse({ fileName: 'rt.tsv', text: source });
    const sheet = first.sheets[0]!;
    const columns: Column[] = sheet.labels.map((label, i) => ({
      id: `c${i}`,
      label,
      type: 'text' as const,
      visible: true,
      width: 120,
    }));
    const blob = await exporter.build(
      [{ name: sheet.name, columns, rows: sheet.dataRows }],
      { format: 'tsv' },
    );
    const roundTripped = await importer.parse({
      fileName: 'rt2.tsv',
      text: await blob.text(),
    });
    expect(roundTripped.sheets[0]!.labels).toEqual(sheet.labels);
    expect(roundTripped.sheets[0]!.dataRows).toEqual(sheet.dataRows);
  });

  it('TSV grid exports to CSV and back without corruption', async () => {
    const importer = new TsvImportAdapter();
    const csvExporter = new CsvExportAdapter();
    const csvImporter = new CsvImportAdapter();
    const parsed = await importer.parse({
      fileName: 'x.tsv',
      text: 'name\tcity\nAlice\tZürich\nBob\t✓\n',
    });
    const sheet = parsed.sheets[0]!;
    const columns: Column[] = sheet.labels.map((label, i) => ({
      id: `c${i}`,
      label,
      type: 'text' as const,
      visible: true,
      width: 120,
    }));
    const blob = await csvExporter.build(
      [{ name: sheet.name, columns, rows: sheet.dataRows }],
      { format: 'csv' },
    );
    const back = await csvImporter.parse({ fileName: 'x.csv', text: await blob.text() });
    expect(back.sheets[0]!.labels).toEqual(sheet.labels);
    expect(back.sheets[0]!.dataRows).toEqual(sheet.dataRows);
  });

  it('handles a large dataset (100k rows) within sane time', async () => {
    const importer = new TsvImportAdapter();
    const exporter = new TsvExportAdapter();
    const N = 100_000;
    const lines = ['id\tname\tnote\tamount'];
    for (let i = 0; i < N; i++) lines.push(`${i}\trow-${i}\tnote ${i}\t${i}.5`);
    const text = lines.join('\n') + '\n';

    const t0 = Date.now();
    const result = await importer.parse({ fileName: 'big.tsv', text });
    const parseMs = Date.now() - t0;
    expect(result.sheets[0]!.dataRows).toHaveLength(N);
    expect(result.sheets[0]!.dataRows[N - 1]).toEqual([String(N - 1), `row-${N - 1}`, `note ${N - 1}`, `${N - 1}.5`]);

    const columns: Column[] = result.sheets[0]!.labels.map((label, i) => ({
      id: `c${i}`,
      label,
      type: 'text' as const,
      visible: true,
      width: 120,
    }));
    const t1 = Date.now();
    const blob = await exporter.build(
      [{ name: 'big', columns, rows: result.sheets[0]!.dataRows }],
      { format: 'tsv' },
    );
    const exportMs = Date.now() - t1;
    expect((await blob.text()).length).toBeGreaterThan(text.length);
    console.log(`[tsv 100k] parse=${parseMs}ms export=${exportMs}ms`);
  }, 30_000);
});

describe('detector: TSV versus CSV', () => {
  it('classifies .tsv/.tab and the TSV MIME type as TSV', () => {
    expect(primaryFormat({ fileName: 'a.tsv' })).toMatchObject({ format: 'tsv', reason: 'extension' });
    expect(primaryFormat({ fileName: 'a.tab' })).toMatchObject({ format: 'tsv' });
    expect(
      primaryFormat({ fileName: 'blob', mimeType: 'text/tab-separated-values' }),
    ).toMatchObject({ format: 'tsv', reason: 'mime' });
  });

  it('does not misclassify ordinary comma CSV as TSV', () => {
    const commaHead = head('name,age,city\nAlice,30,Amsterdam\nBob,25,Rotterdam\n');
    expect(primaryFormat({ fileName: 'people.csv', head: commaHead })?.format).toBe('csv');
    expect(primaryFormat({ fileName: 'people.txt', head: commaHead })?.format).toBe('csv');
    const candidates = detectFormat({ fileName: 'people.csv', head: commaHead });
    expect(candidates[0]?.format).toBe('csv');
    // TSV is not promoted above CSV for comma content under a .csv name.
    expect(candidates.some((c) => c.format === 'tsv' && c.confidence === 'high')).toBe(false);
  });

  it('comma content in an ambiguous .txt surfaces CSV, tab content surfaces TSV', () => {
    expect(primaryFormat({ fileName: 'paste.txt', head: head('a,b\n1,2\n') })?.format).toBe('csv');
    expect(primaryFormat({ fileName: 'paste.txt', head: head('a\tb\n1\t2\n') })?.format).toBe('tsv');
  });
});

describe('import profiles: format extension (backwards-compatible)', () => {
  it('sanitizeSettings keeps a valid format and drops anything else', () => {
    expect(sanitizeSettings({ format: 'tsv', delimiter: '\t' }).format).toBe('tsv');
    expect(sanitizeSettings({ format: 'csv' }).format).toBe('csv');
    expect(sanitizeSettings({ format: 'json' }).format).toBeUndefined();
    expect(sanitizeSettings({ format: 42 }).format).toBeUndefined();
    const legacy = sanitizeSettings({ delimiter: ';', hasHeader: true });
    expect(legacy.format).toBeUndefined();
    expect('format' in legacy).toBe(false);
  });

  it('stored 0.4.0 profiles (no format field) load unchanged', () => {
    const raw = JSON.stringify([
      {
        id: 'p1',
        name: 'EU CSV',
        version: 1,
        createdAt: 1700000000000,
        delimiter: ';',
        hasHeader: true,
        encoding: 'utf-8',
        decimalSeparator: ',',
        thousandsSeparator: '.',
        dateFormat: 'dd/mm/yyyy',
      },
    ]);
    const profiles = parseStoredProfiles(raw);
    expect(profiles).toHaveLength(1);
    expect(profiles[0]!.format).toBeUndefined();
    expect(profiles[0]).toMatchObject({ name: 'EU CSV', delimiter: ';', decimalSeparator: ',' });
  });

  it('TSV profiles round-trip through storage shape', () => {
    const profile = createImportProfile('My TSV', {
      format: 'tsv',
      delimiter: '\t',
      hasHeader: true,
      encoding: 'utf-8',
      decimalSeparator: 'auto',
      thousandsSeparator: 'auto',
      dateFormat: '',
    });
    const profiles = parseStoredProfiles(JSON.stringify([profile]));
    expect(profiles[0]).toMatchObject({ name: 'My TSV', format: 'tsv', delimiter: '\t' });
  });
});
