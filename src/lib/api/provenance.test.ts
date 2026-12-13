import { describe, expect, it } from 'vitest';
import {
  sanitizeSheetSource,
  storedToWorkbook,
  workbookToStored,
} from '../storage.js';
import type { Workbook } from '../types.js';
import { apiGridUnchanged, buildApiProvenance, computeApiGridHash } from './provenance.js';

describe('computeApiGridHash (ADR-0001 pinned domain)', () => {
  it('is deterministic and 8-char lowercase hex', () => {
    const a = computeApiGridHash(['id', 'name'], [['1', 'x']]);
    const b = computeApiGridHash(['id', 'name'], [['1', 'x']]);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}$/);
  });

  it('changes when a cell, label or row count changes', () => {
    const base = computeApiGridHash(['id'], [['1']]);
    expect(computeApiGridHash(['id'], [['2']])).not.toBe(base);
    expect(computeApiGridHash(['name'], [['1']])).not.toBe(base);
    expect(computeApiGridHash(['id'], [['1'], ['1']])).not.toBe(base);
  });

  it('separates cell boundaries (no join collisions)', () => {
    expect(computeApiGridHash(['ab', 'c'], [])).not.toBe(computeApiGridHash(['a', 'bc'], []));
    expect(computeApiGridHash(['a'], [['b', 'c']])).not.toBe(computeApiGridHash(['a'], [['bc']]));
  });

  it('apiGridUnchanged honors undefined/empty expected hash', () => {
    expect(apiGridUnchanged(['a'], [['1']], undefined)).toBe(false);
    expect(apiGridUnchanged(['a'], [['1']], '')).toBe(false);
    const h = computeApiGridHash(['a'], [['1']]);
    expect(apiGridUnchanged(['a'], [['1']], h)).toBe(true);
    expect(apiGridUnchanged(['a'], [['2']], h)).toBe(false);
  });
});

describe('API provenance sanitizer + storage round-trip', () => {
  it('keeps API fields on a json source, drops malformed ones field-wise', () => {
    const clean = sanitizeSheetSource({
      format: 'json',
      apiOrigin: 'https://api.example.com:8443',
      apiFetchedAt: 1700000000000.9,
      apiConnectionId: 'conn-1',
      apiGridHash: 'deadbeef',
    });
    expect(clean).toMatchObject({
      format: 'json',
      apiOrigin: 'https://api.example.com:8443',
      apiFetchedAt: 1700000000000,
      apiConnectionId: 'conn-1',
      apiGridHash: 'deadbeef',
    });

    const dirty = sanitizeSheetSource({
      format: 'json',
      apiOrigin: '',
      apiFetchedAt: -5,
      apiConnectionId: 42,
      apiGridHash: null,
    });
    expect(dirty).toEqual({ format: 'json' });
  });

  it('survives workbookToStored/storedToWorkbook round-trip', () => {
    const fields = buildApiProvenance({
      origin: 'https://api.example.com',
      fetchedAt: 1700000000123,
      connectionId: 'conn-9',
      labels: ['id', 'city'],
      rows: [['1', 'Amsterdam']],
    });
    const wb: Workbook = {
      id: 'wb1',
      name: 'API wb',
      createdAt: 1,
      updatedAt: 2,
      activeSheetId: 's1',
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          frozenColumnIds: [],
          dataset: {
            id: 's1',
            name: 'Sheet1',
            columns: [
              { id: 'c1', label: 'id', type: 'number', visible: true, width: 60 },
              { id: 'c2', label: 'city', type: 'text', visible: true, width: 60 },
            ],
            rows: [['1', 'Amsterdam']],
          },
          source: { format: 'json', rootPath: 'data', ...fields },
        },
      ],
    };
    const restored = storedToWorkbook(workbookToStored(wb));
    expect(restored.sheets[0]?.source).toMatchObject({
      format: 'json',
      rootPath: 'data',
      apiOrigin: 'https://api.example.com',
      apiFetchedAt: 1700000000123,
      apiConnectionId: 'conn-9',
      apiGridHash: fields.apiGridHash,
    });
    const sheet = restored.sheets[0]!;
    expect(
      apiGridUnchanged(
        sheet.dataset.columns.map((c) => c.label),
        sheet.dataset.rows,
        sheet.source?.apiGridHash,
      ),
    ).toBe(true);
  });

  it('legacy records without API fields still load (source undefined or plain json)', () => {
    expect(sanitizeSheetSource({ format: 'json', rootPath: 'items' })).toEqual({
      format: 'json',
      rootPath: 'items',
    });
    expect(sanitizeSheetSource({ id: 'x' })).toBeUndefined();
  });
});
