/**
 * Fase 3: JSON adapter contract, round-trip and safety tests.
 */
import { describe, expect, it } from 'vitest';
import { detectType } from '../data-engine.js';
import {
  storedRecordToWorkbook,
  storedToWorkbook,
  workbookToStored,
} from '../storage.js';
import type { Column, SheetSourceMetadata, Workbook } from '../types.js';
import { uid } from '../types.js';
import { JsonExportAdapter, JsonImportAdapter } from './json-adapter.js';
import { getExportAdapter, getImportAdapter } from './registry.js';
import {
  FormatExportError,
  FormatImportError,
  ImportCancelledError,
  type ImportSheetResult,
} from './types.js';

const importer = new JsonImportAdapter();
const exporter = new JsonExportAdapter();

/** Mirrors App.buildDataset: typed columns from labels/rows + Fase 3 sources. */
function columnsFromResult(sheet: ImportSheetResult): Column[] {
  return sheet.labels.map((label, ci) => {
    const detected = detectType(sheet.dataRows.map((r) => r[ci] ?? ''));
    const src = sheet.columnSources?.[ci];
    return {
      id: uid(),
      label,
      type: detected.type,
      visible: true,
      width: 120,
      ...(detected.currencySymbol ? { currencySymbol: detected.currencySymbol } : {}),
      ...(detected.percent ? { percent: true } : {}),
      ...(src ? { sourcePath: src.path, sourceKind: src.kind } : {}),
    };
  });
}

async function importText(text: string, options?: unknown): Promise<ImportSheetResult> {
  const result = await importer.parse({ fileName: 'data.json', text, options });
  return result.sheets[0]!;
}

describe('JSON import', () => {
  it('imports a flat array of objects', async () => {
    const sheet = await importText('[{"name":"Alice","age":30},{"name":"Bob","age":25}]');
    expect(sheet.labels).toEqual(['name', 'age']);
    expect(sheet.dataRows).toEqual([
      ['Alice', '30'],
      ['Bob', '25'],
    ]);
    expect(sheet.source).toMatchObject({ format: 'json', rootPath: '' });
    expect(sheet.columnSources).toEqual([
      { path: 'name', kind: 'value' },
      { path: 'age', kind: 'value' },
    ]);
  });

  it('flattens nested objects and preserves source paths', async () => {
    const sheet = await importText(
      '[{"name":"Alice","address":{"city":"Amsterdam","postcode":"1011AB"}}]',
    );
    expect(sheet.labels).toEqual(['name', 'address.city', 'address.postcode']);
    expect(sheet.columnSources?.map((c) => c.path)).toEqual([
      'name',
      'address.city',
      'address.postcode',
    ]);
  });

  it('imports from a data property and warns about ignored root keys', async () => {
    const result = await importer.parse({
      fileName: 'root.json',
      text: '{"meta":{"page":1},"data":[{"name":"Alice"}],"total":1}',
    });
    expect(result.sheets[0]!.labels).toEqual(['name']);
    expect(result.sheets[0]!.source).toMatchObject({ rootPath: 'data' });
    expect(result.warnings.join(' ')).toContain('meta');
    expect(result.warnings.join(' ')).toContain('total');
  });

  it('honours an explicit rootPath into nested wrappers', async () => {
    const sheet = await importText('{"result":{"items":[{"sku":"X1"}]}}', {
      rootPath: 'result.items',
    });
    expect(sheet.labels).toEqual(['sku']);
    expect(sheet.dataRows).toEqual([['X1']]);
    expect(sheet.source?.rootPath).toBe('result.items');
  });

  it('explicit rootPath "" means the document root, overriding the data preference', async () => {
    const sheet = await importText('{"data":[{"name":"Alice"}],"other":1}', { rootPath: '' });
    expect(sheet.labels).toEqual(['data', 'other']);
    expect(sheet.dataRows[0]![1]).toBe('1');
    expect(sheet.source?.rootPath).toBe('');
  });

  it('imports a single object as one record', async () => {
    const sheet = await importText('{"name":"Alice","age":30}');
    expect(sheet.dataRows).toEqual([['Alice', '30']]);
  });

  it('imports primitive arrays into a single value column', async () => {
    const sheet = await importText('[1,"two",true,null]');
    expect(sheet.labels).toEqual(['value']);
    expect(sheet.dataRows).toEqual([['1'], ['two'], ['true'], ['']]);
    expect(sheet.source?.primitiveArray).toBe(true);
  });

  it('marks nulls and unifies missing keys as empty cells', async () => {
    const sheet = await importText('[{"a":1,"b":null},{"a":2}]');
    expect(sheet.labels).toEqual(['a', 'b']);
    expect(sheet.dataRows).toEqual([
      ['1', ''],
      ['2', ''],
    ]);
    expect(sheet.source?.nullsPresent).toBe(true);
  });

  it('keeps arrays as JSON strings by default; expand-safe indexes them', async () => {
    const text = '[{"id":1,"tags":["a","b"]}]';
    const sheet = await importText(text);
    expect(sheet.labels).toEqual(['id', 'tags']);
    expect(sheet.dataRows).toEqual([['1', '["a","b"]']]);
    expect(sheet.columnSources?.[1]).toEqual({ path: 'tags', kind: 'json' });

    const expanded = await importText(text, { arrayHandling: 'expand-safe' });
    expect(expanded.labels).toEqual(['id', 'tags.0', 'tags.1']);
    expect(expanded.dataRows).toEqual([['1', 'a', 'b']]);
  });

  it('separate-sheet mode puts nested arrays on their own worksheet with parent index', async () => {
    const result = await importer.parse({
      fileName: 'orders.json',
      text: '[{"id":1,"items":[{"sku":"A"},{"sku":"B"}]},{"id":2,"items":[{"sku":"C"}]}]',
      options: { arrayHandling: 'separate-sheet' },
    });
    expect(result.sheets).toHaveLength(2);
    expect(result.sheets[0]!.labels).toEqual(['id']);
    expect(result.sheets[0]!.dataRows).toEqual([['1'], ['2']]);
    const items = result.sheets[1]!;
    expect(items.name).toBe('items');
    expect(items.labels[0]).toBe('__parentIndex');
    expect(items.dataRows.map((r) => r[0])).toEqual(['1', '1', '2']);
    expect(result.warnings.join(' ')).toContain('items');
  });

  it('handles empty array and empty object as empty datasets', async () => {
    const emptyArr = await importer.parse({ fileName: 'e.json', text: '[]' });
    expect(emptyArr.sheets[0]).toMatchObject({ labels: [], dataRows: [] });
    expect(emptyArr.warnings.join(' ')).toContain('empty');

    const emptyObj = await importText('{}');
    expect(emptyObj.labels).toEqual([]);
  });

  it('handles unicode, special characters and custom separators', async () => {
    const sheet = await importText('[{"café":"☕ ✓","a_b":1,"nested":{"x_y":2}}]', {
      separator: '_',
    });
    expect(sheet.labels).toContain('nested_x\\_y');
    expect(sheet.dataRows[0]![sheet.labels.indexOf('café')]).toBe('☕ ✓');
  });

  it('applies maxDepth with a truncation warning', async () => {
    const result = await importer.parse({
      fileName: 'deep.json',
      text: '[{"a":{"b":{"c":{"d":1}}}}]',
      options: { maxDepth: 1 },
    });
    expect(result.sheets[0]!.labels).toEqual(['a']);
    expect(result.sheets[0]!.dataRows).toEqual([['{"b":{"c":{"d":1}}}']]);
    expect(result.warnings.join(' ')).toContain('depth');
  });

  it('rejects invalid JSON with location info', async () => {
    await expect(importer.parse({ fileName: 'bad.json', text: '{bad' })).rejects.toThrow(
      FormatImportError,
    );
    await expect(importer.parse({ fileName: 'bad.json', text: '{\n"a": }' })).rejects.toThrow(
      /line 2/,
    );
  });

  it('rejects top-level primitives and null with an explanation', async () => {
    for (const text of ['"hello"', '42', 'true', 'null']) {
      await expect(importer.parse({ fileName: 'p.json', text })).rejects.toThrow(/primitive/);
    }
  });

  it('rejects excessive column expansion and invalid options', async () => {
    const wide: Record<string, number> = {};
    for (let i = 0; i < 600; i++) wide[`k${i}`] = i;
    await expect(
      importer.parse({ fileName: 'wide.json', text: JSON.stringify([wide]) }),
    ).rejects.toThrow(/512/);
    await expect(
      importer.parse({ fileName: 'x.json', text: '[]', options: { separator: '::' } }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(
      importer.parse({ fileName: 'x.json', text: '[]', options: { maxDepth: 999 } }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(
      importer.parse({ fileName: 'x.json', text: '[]', options: { arrayHandling: 'explode' } }),
    ).rejects.toBeInstanceOf(FormatImportError);
  });

  it('survives deeply nested JSON input (build the string iteratively)', async () => {
    let text = '{"leaf":1}';
    for (let i = 0; i < 300; i++) text = `{"next":${text}}`;
    const result = await importer.parse({ fileName: 'deep.json', text: `[${text}]` });
    // Descends to the default maxDepth (16 segments), then truncates.
    expect(result.sheets[0]!.labels[0]).toBe(Array(16).fill('next').join('.'));
    expect(result.warnings.join(' ')).toContain('depth');
  });

  it('honours cancellation and probes root candidates', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      importer.parse({ fileName: 'x.json', text: '[{"a":1}]' }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(ImportCancelledError);

    const probe = await importer.probe({
      fileName: 'wrap.json',
      bytes: enc().buffer as ArrayBuffer,
    });
    expect(probe.format).toBe('json');
    expect(probe.recordCandidates).toEqual(['', 'data', 'users']);

    function enc() {
      return new TextEncoder().encode('{"data":[],"users":[{"id":1}]}');
    }
  });

  it('is registered in the Fase 1 registry', () => {
    expect(getImportAdapter('json')).toBeInstanceOf(JsonImportAdapter);
    expect(getExportAdapter('json')).toBeInstanceOf(JsonExportAdapter);
  });
});

describe('JSON export', () => {
  const textCol = (label: string, extra: Partial<Column> = {}): Column => ({
    id: uid(),
    label,
    type: 'text',
    visible: true,
    width: 100,
    ...extra,
  });

  it('exports flat objects with type-aware conversion (text stays text)', async () => {
    const blob = await exporter.build(
      [
        {
          name: 'Data',
          columns: [
            textCol('code'),
            textCol('age', { type: 'number' }),
            textCol('active', { type: 'boolean' }),
            textCol('when', { type: 'date' }),
          ],
          rows: [['007', '30', 'true', '2024-01-15']],
        },
      ],
      { format: 'json' },
    );
    expect(await blob.text()).toBe(
      '[{"code":"007","age":30,"active":true,"when":"2024-01-15"}]\n',
    );
  });

  it('unflattens nested paths from sourcePath', async () => {
    const blob = await exporter.build(
      [
        {
          name: 'Data',
          columns: [
            textCol('name'),
            textCol('address.city', { sourcePath: 'address.city' }),
          ],
          rows: [['Alice', 'Amsterdam']],
        },
      ],
      { format: 'json' },
    );
    expect(JSON.parse(await blob.text())).toEqual([
      { name: 'Alice', address: { city: 'Amsterdam' } },
    ]);
  });

  it('pretty-prints on request', async () => {
    const blob = await exporter.build(
      [{ name: 'D', columns: [textCol('a')], rows: [['1']] }],
      { format: 'json', pretty: true },
    );
    expect(await blob.text()).toContain('[\n  {\n    "a": "1"\n  }\n]\n');
  });

  it('honours emptyAs modes and defaults by provenance', async () => {
    const sheet = {
      name: 'D',
      columns: [textCol('a'), textCol('b')],
      rows: [['1', '']],
    };
    const omit = await exporter.build([sheet], { format: 'json', emptyAs: 'omit' });
    expect(JSON.parse(await omit.text())).toEqual([{ a: '1' }]);

    const asNull = await exporter.build([sheet], { format: 'json', emptyAs: 'null' });
    expect(JSON.parse(await asNull.text())).toEqual([{ a: '1', b: null }]);

    const asEmpty = await exporter.build([sheet], { format: 'json', emptyAs: 'empty-string' });
    expect(JSON.parse(await asEmpty.text())).toEqual([{ a: '1', b: '' }]);

    // Default: JSON-sourced sheets keep nulls; plain sheets omit.
    const jsonSheet = { ...sheet, source: { format: 'json' } as SheetSourceMetadata };
    const byMeta = await exporter.build([jsonSheet], { format: 'json' });
    expect(JSON.parse(await byMeta.text())).toEqual([{ a: '1', b: null }]);
    const plain = await exporter.build([sheet], { format: 'json' });
    expect(JSON.parse(await plain.text())).toEqual([{ a: '1' }]);
  });

  it('exports multiple sheets as a keyed object; requires explicit choice', async () => {
    const s1 = { name: 'One', columns: [textCol('a')], rows: [['1']] };
    const s2 = { name: 'Two', columns: [textCol('b')], rows: [['2']] };
    const blob = await exporter.build([s1, s2], { format: 'json', multiSheet: 'keyed-object' });
    expect(JSON.parse(await blob.text())).toEqual({ One: [{ a: '1' }], Two: [{ b: '2' }] });

    await expect(exporter.build([s1, s2], { format: 'json' })).rejects.toBeInstanceOf(
      FormatExportError,
    );
    await expect(exporter.build([], { format: 'json' })).rejects.toBeInstanceOf(FormatExportError);
  });

  it('reconstructs primitive arrays when provenance says so', async () => {
    const blob = await exporter.build(
      [
        {
          name: 'Vals',
          columns: [textCol('value', { type: 'number' })],
          rows: [['1'], ['2.5'], ['']],
          source: { format: 'json', primitiveArray: true },
        },
      ],
      { format: 'json' },
    );
    expect(JSON.parse(await blob.text())).toEqual([1, 2.5, null]);
  });

  it('parses JSON-kind cells back into structures, keeps bad JSON as text', async () => {
    const blob = await exporter.build(
      [
        {
          name: 'D',
          columns: [textCol('payload', { sourceKind: 'json' })],
          rows: [['{"a":1}'], ['[1,2]'], ['{not json']],
        },
      ],
      { format: 'json' },
    );
    expect(JSON.parse(await blob.text())).toEqual([
      { payload: { a: 1 } },
      { payload: [1, 2] },
      { payload: '{not json' },
    ]);
  });

  it('falls back to flat keys on path conflicts and warns once', async () => {
    const warnings: string[] = [];
    const blob = await exporter.build(
      [
        {
          name: 'D',
          columns: [
            textCol('a'),
            textCol('a.b', { sourcePath: 'a.b' }),
          ],
          rows: [['flat', 'nested']],
        },
      ],
      { format: 'json' },
      { onWarning: (m) => warnings.push(m) },
    );
    const parsed = JSON.parse(await blob.text()) as Record<string, unknown>[];
    expect(parsed[0]).toMatchObject({ a: 'flat' });
    expect(parsed[0]!['a.b']).toBe('nested');
    expect(warnings.join(' ')).toContain('a');
  });

  it('honours cancellation and custom separators', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      exporter.build(
        [{ name: 'D', columns: [textCol('a')], rows: [['1']] }],
        { format: 'json' },
        { signal: controller.signal },
      ),
    ).rejects.toBeInstanceOf(ImportCancelledError);

    const blob = await exporter.build(
      [
        {
          name: 'D',
          columns: [textCol('addr_city', { sourcePath: 'addr_city' })],
          rows: [['Amsterdam']],
        },
      ],
      { format: 'json', flattenSeparator: '_' },
    );
    expect(JSON.parse(await blob.text())).toEqual([{ addr: { city: 'Amsterdam' } }]);
  });
});

describe('JSON round-trips', () => {
  async function roundTrip(text: string, options?: unknown) {
    const result = await importer.parse({ fileName: 'rt.json', text, options });
    const sheet = result.sheets[0]!;
    const columns = columnsFromResult(sheet);
    const blob = await exporter.build(
      [
        {
          name: sheet.name,
          columns,
          rows: sheet.dataRows,
          ...(sheet.source ? { source: sheet.source } : {}),
        },
      ],
      { format: 'json', ...(options ? {} : {}) },
    );
    return JSON.parse(await blob.text()) as unknown;
  }

  it('flat objects round-trip exactly', async () => {
    const original = [
      { name: 'Alice', age: 30, active: true },
      { name: 'Bob', age: 25, active: false },
    ];
    expect(await roundTrip(JSON.stringify(original))).toEqual(original);
  });

  it('nested objects and arrays round-trip exactly', async () => {
    const original = [
      { name: 'Alice', address: { city: 'Amsterdam', postcode: '1011AB' }, tags: ['x', 'y'] },
      { name: 'Bob', address: { city: 'Rotterdam', postcode: '3011AB' }, tags: [] },
    ];
    expect(await roundTrip(JSON.stringify(original))).toEqual(original);
  });

  it('nulls round-trip (JSON provenance defaults empty cells to null)', async () => {
    const original = [{ a: 1, b: null }, { a: 2, b: 'x' }];
    expect(await roundTrip(JSON.stringify(original))).toEqual(original);
  });

  it('documented: missing keys come back as null under the JSON default', async () => {
    const back = (await roundTrip('[{"a":1,"b":2},{"a":3}]')) as Record<string, unknown>[];
    expect(back[1]).toEqual({ a: 3, b: null });
  });

  it('handles a large dataset (50k records) within sane time', async () => {
    const records = Array.from({ length: 50_000 }, (_, i) => ({
      id: i,
      name: `row-${i}`,
      nested: { ok: i % 2 === 0 },
    }));
    const text = JSON.stringify(records);
    const t0 = Date.now();
    const result = await importer.parse({ fileName: 'big.json', text });
    const parseMs = Date.now() - t0;
    expect(result.sheets[0]!.dataRows).toHaveLength(50_000);

    const columns = columnsFromResult(result.sheets[0]!);
    const t1 = Date.now();
    const blob = await exporter.build(
      [
        {
          name: 'big',
          columns,
          rows: result.sheets[0]!.dataRows,
          ...(result.sheets[0]!.source ? { source: result.sheets[0]!.source } : {}),
        },
      ],
      { format: 'json' },
    );
    const exportMs = Date.now() - t1;
    const back = JSON.parse(await blob.text()) as unknown[];
    expect(back).toHaveLength(50_000);
    expect(back[49_999]).toEqual({ id: 49_999, name: 'row-49999', nested: { ok: false } });
    console.log(`[json 50k] parse=${parseMs}ms export=${exportMs}ms`);
  }, 30_000);
});

describe('JSON metadata persistence', () => {
  it('source metadata and column paths survive the storage round-trip', () => {
    const wb: Workbook = {
      id: 'wb-json',
      name: 'jsonwb',
      sheets: [
        {
          id: 'sh1',
          name: 'Data',
          dataset: {
            id: 'ds1',
            name: 'jsonwb',
            columns: [
              {
                id: 'c1',
                label: 'address.city',
                type: 'text',
                visible: true,
                width: 120,
                sourcePath: 'address.city',
                sourceKind: 'value',
              },
            ],
            rows: [['Amsterdam']],
          },
          frozenColumnIds: [],
          source: {
            format: 'json',
            rootPath: 'data',
            flattenSeparator: '.',
            arrayHandling: 'expand-safe',
            nullsPresent: true,
            primitiveArray: true,
          },
        },
      ],
      activeSheetId: 'sh1',
      createdAt: 1,
      updatedAt: 2,
    };
    const revived = JSON.parse(JSON.stringify(workbookToStored(wb)));
    const back = storedToWorkbook(storedRecordToWorkbook(revived)!);
    expect(back.sheets[0]!.source).toEqual({
      format: 'json',
      rootPath: 'data',
      flattenSeparator: '.',
      arrayHandling: 'expand-safe',
      nullsPresent: true,
      primitiveArray: true,
    });
    expect(back.sheets[0]!.dataset.columns[0]).toMatchObject({
      sourcePath: 'address.city',
      sourceKind: 'value',
    });
    expect(uid()).not.toBe(uid());
  });
});
