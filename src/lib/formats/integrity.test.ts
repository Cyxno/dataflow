/**
 * Fase 9: data-integrity + security contract tests.
 * Covers the full chain spots the per-format suites do not:
 * undo snapshot provenance, legacy storage shapes, column-count caps,
 * ZIP-bomb refusal on the XLSX path (header inspection before
 * inflate), prototype-pollution resistance and formula injection.
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { storedRecordToWorkbook, storedToWorkbook } from '../storage.js';
import type { Column } from '../types.js';
import { uid } from '../types.js';
import { pushHistorySnapshot, undoSnapshotStep } from '../workbook.js';
import { listXlsxSheets, parseXlsxSheet } from '../xlsx-import.js';
import { CsvExportAdapter, CsvImportAdapter } from './csv-adapter.js';
import { JsonExportAdapter, JsonImportAdapter } from './json-adapter.js';
import { OdsImportAdapter } from './ods-adapter.js';

const col = (label: string, extra: Partial<Column> = {}): Column => ({
  id: uid(),
  label,
  type: 'text',
  visible: true,
  width: 120,
  ...extra,
});

describe('data integrity (Fase 9)', () => {
  it('undo snapshots preserve column sourcePath/sourceKind', () => {
    const columns = [
      col('address.city', { sourcePath: 'address.city', sourceKind: 'value' }),
      col('@id', { sourcePath: '@id', sourceKind: 'attribute' }),
    ];
    const snapshot = JSON.stringify({ columns, rows: [['Amsterdam', '1']] });
    const { history } = pushHistorySnapshot([], [], snapshot);
    const step = undoSnapshotStep(history, [], JSON.stringify({ columns: [], rows: [] }));
    const restored = JSON.parse(step.restored!) as { columns: Column[] };
    expect(restored.columns[0]).toMatchObject({ sourcePath: 'address.city', sourceKind: 'value' });
    expect(restored.columns[1]).toMatchObject({ sourcePath: '@id', sourceKind: 'attribute' });
  });

  it('loads legacy v1 records (0.2/0.3 shape) with safe defaults', () => {
    const v1 = {
      id: 'legacy-1',
      name: 'old',
      columns: [{ id: 'c1', label: 'Name', type: 'text', visible: true, width: 100 }],
      rows: [['Ada']],
      updatedAt: 1700000000000,
      rowCount: 1,
    };
    const stored = storedRecordToWorkbook(v1);
    expect(stored).not.toBeNull();
    const wb = storedToWorkbook(stored!);
    expect(wb.sheets[0]!.frozenColumnIds).toEqual([]);
    expect(wb.sheets[0]!.source).toBeUndefined();
    expect(wb.sheets[0]!.dataset.rows).toEqual([['Ada']]);
  });

  it('empty and duplicate column names are normalised deterministically (CSV)', async () => {
    const result = await new CsvImportAdapter().parse({
      fileName: 'x.csv',
      text: ',a,a,\n1,2,3,4\n',
      options: { hasHeader: true },
    });
    expect(result.sheets[0]!.labels).toEqual(['Column 1', 'a', 'a (2)', 'Column 4']);
  });

  it('unicode column names survive JSON import and export', async () => {
    const importer = new JsonImportAdapter();
    const parsed = await importer.parse({
      fileName: 'u.json',
      text: '[{"café☕":"ok","名前":"値"}]',
    });
    expect(parsed.sheets[0]!.labels).toEqual(['café☕', '名前']);
    const blob = await new JsonExportAdapter().build(
      [
        {
          name: 'D',
          columns: parsed.sheets[0]!.labels.map((l) => col(l)),
          rows: parsed.sheets[0]!.dataRows,
        },
      ],
      { format: 'json' },
    );
    expect(JSON.parse(await blob.text())).toEqual([{ 'café☕': 'ok', '名前': '値' }]);
  });

  it('very long values survive CSV → JSON → CSV', async () => {
    const long = 'x'.repeat(100_000);
    const csvText = `note\n${long}\n`;
    const csv = await new CsvImportAdapter().parse({ fileName: 'l.csv', text: csvText });
    const sheet = csv.sheets[0]!;
    const blob = await new JsonExportAdapter().build(
      [{ name: sheet.name, columns: [col('note')], rows: sheet.dataRows }],
      { format: 'json' },
    );
    const back = await new JsonImportAdapter().parse({
      fileName: 'l.json',
      text: await blob.text(),
    });
    expect(back.sheets[0]!.dataRows[0]![0]).toBe(long);
  });

  it('512 JSON columns import; 513 are refused by the cap', async () => {
    const importer = new JsonImportAdapter();
    const make = (n: number) => {
      const rec: Record<string, number> = {};
      for (let i = 0; i < n; i++) rec[`k${i}`] = i;
      return JSON.stringify([rec]);
    };
    const ok = await importer.parse({ fileName: 'w.json', text: make(512) });
    expect(ok.sheets[0]!.labels).toHaveLength(512);
    await expect(importer.parse({ fileName: 'w.json', text: make(513) })).rejects.toThrow(/512/);
  });
});

describe('security: ZIP handling (Fase 9)', () => {
  it('refuses an XLSX zip-bomb on header metadata, before inflating', () => {
    const bomb = zipSync({
      'xl/workbook.xml': strToU8(
        '<?xml version="1.0"?><workbook xmlns:r="urn:x"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/worksheets/sheet1.xml': strToU8('x'.repeat(30 * 1024 * 1024)),
    });
    expect(bomb.length).toBeLessThan(1024 * 1024);
    expect(() => listXlsxSheets(bomb)).toThrow(/compresses suspiciously/);
  });

  it('refuses XLSX archives with excessive entry counts', () => {
    const files: Record<string, Uint8Array> = {
      'xl/workbook.xml': strToU8('<?xml version="1.0"?><workbook><sheets/></workbook>'),
    };
    for (let i = 0; i < 600; i++) files[`xl/extra${i}.xml`] = strToU8('<x/>');
    const bytes = zipSync(files);
    expect(() => listXlsxSheets(bytes)).toThrow(/parts/);
  });

  it('rejects corrupt central directories without hanging', () => {
    const good = zipSync({
      'xl/workbook.xml': strToU8('<?xml version="1.0"?><workbook><sheets/></workbook>'),
    });
    const corrupt = new Uint8Array(good);
    // Scramble the End-of-Central-Directory signature region.
    for (let i = corrupt.length - 30; i < corrupt.length - 18; i++) corrupt[i] = 0xff;
    expect(() => listXlsxSheets(corrupt)).toThrow(/could not be read|does not look like/);
    expect(() => parseXlsxSheet(corrupt, 'xl/worksheets/sheet1.xml')).toThrow();
  });

  it('refuses an ODS ratio bomb through the adapter', async () => {
    const bytes = zipSync({
      mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }],
      'content.xml': strToU8(`<?xml version="1.0"?><x>${'y'.repeat(5 * 1024 * 1024)}</x>`),
    });
    await expect(
      new OdsImportAdapter().parse({ fileName: 'bomb.ods', data: bytes }),
    ).rejects.toThrow(/compresses suspiciously/);
  });
});

describe('security: prototype pollution & traversal (Fase 9)', () => {
  it('JSON __proto__ keys stay inert data end-to-end', async () => {
    const importer = new JsonImportAdapter();
    const parsed = await importer.parse({
      fileName: 'p.json',
      text: '[{"__proto__":{"polluted":true},"a":1}]',
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const sheet = parsed.sheets[0]!;
    // The nested object flattens to a dotted path — still inert data.
    expect(sheet.labels).toContain('__proto__.polluted');
    const blob = await new JsonExportAdapter().build(
      [
        {
          name: 'D',
          columns: sheet.labels.map((l, i) =>
            col(l, {
              sourcePath: sheet.columnSources?.[i]?.path ?? l,
              sourceKind: sheet.columnSources?.[i]?.kind ?? 'value',
            }),
          ),
          rows: sheet.dataRows,
        },
      ],
      { format: 'json' },
    );
    const out = JSON.parse(await blob.text()) as Record<string, unknown>[];
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(out[0], '__proto__')).toBe(true);
  });

  it('rootPath traversal cannot reach Object.prototype', async () => {
    const importer = new JsonImportAdapter();
    await expect(
      importer.parse({
        fileName: 'p.json',
        text: '{"a":1}',
        options: { rootPath: '__proto__' },
      }),
    ).rejects.toThrow(/No value exists/);
    await expect(
      importer.parse({
        fileName: 'p.json',
        text: '{"a":1}',
        options: { rootPath: 'constructor.prototype' },
      }),
    ).rejects.toThrow(/No value exists/);
  });
});

describe('security: CSV formula injection (Fase 9)', () => {
  it('neutralises =,+,-,@ and tab-prefixed values, keeps negatives', async () => {
    const blob = await new CsvExportAdapter().build(
      [
        {
          name: 'D',
          columns: [col('v')],
          rows: [['=2+5'], ['+cmd'], ['-2'], ['@SUM(A1)'], ['\t=x'], ['normal']],
        },
      ],
      { format: 'csv' },
    );
    const text = await blob.text();
    const lines = text.split('\r\n');
    expect(lines[1]).toBe("'=2+5");
    expect(lines[2]).toBe("'+cmd");
    expect(lines[3]).toBe('-2'); // legit negative number: unchanged by design
    expect(lines[4]).toBe("'@SUM(A1)");
    // CSV (comma): the apostrophe prefix is the protection; tab is data.
    expect(lines[5]).toBe("'\t=x");
    expect(lines[6]).toBe('normal');

    // TSV: the same value must additionally be quoted (tab = delimiter).
    const { TsvExportAdapter } = await import('./tsv-adapter.js');
    const tsvBlob = await new TsvExportAdapter().build(
      [{ name: 'D', columns: [col('v')], rows: [['\t=x']] }],
      { format: 'tsv' },
    );
    expect(await tsvBlob.text()).toContain(`"'\t=x"`);
  });
});
