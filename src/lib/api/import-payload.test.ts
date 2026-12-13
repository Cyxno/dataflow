import { describe, expect, it } from 'vitest';
import { JsonExportAdapter } from '../formats/json-adapter.js';
import type { ApiFetchPage } from './execute.js';
import { applyApiProvenance, assembleApiPayload, parseApiPayload } from './import-payload.js';
import { apiGridUnchanged } from './provenance.js';

function page(body: unknown, recordsCount: number, url = 'https://api.test/x'): ApiFetchPage {
  return { url, body, recordsCount };
}

describe('assembleApiPayload', () => {
  it('single page passes body verbatim', () => {
    const a = assembleApiPayload([page({ data: [{ id: 1 }] }, 1)]);
    expect(a.multiPage).toBe(false);
    expect(JSON.parse(a.text)).toEqual({ data: [{ id: 1 }] });
  });

  it('multi-page concatenates records arrays at recordsPath', () => {
    const a = assembleApiPayload(
      [page({ items: [{ id: 1 }, { id: 2 }] }, 2), page({ items: [{ id: 3 }] }, 1)],
      'items',
    );
    expect(a.multiPage).toBe(true);
    expect(a.recordsCount).toBe(3);
    expect(JSON.parse(a.text)).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it('multi-page with a page missing the records array fails (no partial)', () => {
    expect(() =>
      assembleApiPayload([page({ items: [1] }, 1), page({ nope: [] }, 0)], 'items'),
    ).toThrowError(expect.objectContaining({ kind: 'invalid-pagination' }));
  });

  it('empty pages rejected', () => {
    expect(() => assembleApiPayload([])).toThrowError(expect.objectContaining({ kind: 'invalid-pagination' }));
  });
});

describe('parseApiPayload + provenance (JSON machinery reuse)', () => {
  it('envelope root selection parses nested records with column sources', async () => {
    const assembled = assembleApiPayload([
      page({ meta: { total: 2 }, data: [{ id: 1, user: { city: 'AMS' } }, { id: 2, user: { city: 'RTM' } }] }, 2),
    ]);
    const result = await parseApiPayload(assembled, { rootPath: 'data' });
    expect(result.sheets).toHaveLength(1);
    const sheet = result.sheets[0]!;
    expect(sheet.labels).toContain('user.city');
    expect(sheet.dataRows).toEqual([
      ['1', 'AMS'],
      ['2', 'RTM'],
    ]);
    expect(sheet.source?.format).toBe('json');
    expect(sheet.source?.rootPath).toBe('data');
  });

  it('multi-page merged array parses as root records', async () => {
    const assembled = assembleApiPayload(
      [page({ items: [{ id: 1 }] }, 1), page({ items: [{ id: 2 }] }, 1)],
      'items',
    );
    const result = await parseApiPayload(assembled, {});
    expect(result.sheets[0]?.dataRows).toEqual([['1'], ['2']]);
  });

  it('applyApiProvenance stamps origin/hash per sheet; hash matches grid', async () => {
    const assembled = assembleApiPayload([page([{ id: 1, name: 'x' }], 1)]);
    const parsed = await parseApiPayload(assembled, {});
    const stamped = applyApiProvenance(parsed, {
      origin: 'https://api.test',
      fetchedAt: 1700000000000,
      connectionId: 'conn-1',
    });
    const sheet = stamped.sheets[0]!;
    expect(sheet.source?.format).toBe('json');
    expect(sheet.source?.apiOrigin).toBe('https://api.test');
    expect(sheet.source?.apiFetchedAt).toBe(1700000000000);
    expect(sheet.source?.apiConnectionId).toBe('conn-1');
    expect(apiGridUnchanged(sheet.labels, sheet.dataRows, sheet.source?.apiGridHash)).toBe(true);
    // Original result untouched (pure).
    expect(parsed.sheets[0]?.source?.apiOrigin).toBeUndefined();
  });

  it('JSON export round-trips API sheet (nested reconstruction + nulls)', async () => {
    const assembled = assembleApiPayload([
      page({ data: [{ id: 1, note: null, user: { city: 'AMS' } }] }, 1),
    ]);
    const parsed = await parseApiPayload(assembled, { rootPath: 'data' });
    const stamped = applyApiProvenance(parsed, {
      origin: 'https://api.test',
      fetchedAt: 1700000000000,
    });
    const exporter = new JsonExportAdapter();
    const sheet = stamped.sheets[0]!;
    const blob = await exporter.build(
      [
        {
          name: sheet.name,
          columns: sheet.labels.map((label, i) => ({
            id: `c${i}`,
            label,
            // Mirrors buildDataset's detectType outcome for this fixture.
            type: label === 'id' ? ('number' as const) : ('text' as const),
            visible: true,
            width: 100,
            sourcePath: sheet.columnSources?.[i]?.path ?? label,
            sourceKind: sheet.columnSources?.[i]?.kind ?? ('value' as const),
          })),
          rows: sheet.dataRows,
          ...(sheet.source ? { source: sheet.source } : {}),
        },
      ],
      { format: 'json', pretty: true },
    );
    const text = await blob.text();
    const out = JSON.parse(text) as Array<Record<string, unknown>>;
    expect(Array.isArray(out)).toBe(true);
    expect(out[0]).toMatchObject({ id: 1, user: { city: 'AMS' } });
    expect((out[0] as Record<string, unknown>).note).toBeNull();
  });
});
