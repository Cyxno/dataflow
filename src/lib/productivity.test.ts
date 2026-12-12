import { beforeEach, describe, expect, it } from 'vitest';
import { findCells, replaceInCell } from './data-engine.js';
import { addPreset, createPreset, loadPresets, removePreset } from './presets.js';
import {
  addProfile,
  createProfile,
  duplicateProfile,
  loadProfiles,
  removeProfile,
  renameProfile,
} from './profiles.js';
import type { TransformStep } from './transform.js';

// Minimal localStorage stub for Node test env.
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

describe('findCells / replaceInCell', () => {
  const rows = [
    ['Ada Lovelace', '36'],
    ['ada wong', '28'],
    ['Bob', 'ADA'],
  ];
  it('finds case-insensitively across all columns by default', () => {
    expect(findCells(rows, { find: 'ada' })).toEqual([
      { row: 0, col: 0 },
      { row: 1, col: 0 },
      { row: 2, col: 1 },
    ]);
  });
  it('respects case sensitivity and column scope', () => {
    expect(findCells(rows, { find: 'ada', caseSensitive: true })).toEqual([{ row: 1, col: 0 }]);
    expect(findCells(rows, { find: 'ada', columnIndex: 0 })).toHaveLength(2);
    expect(findCells(rows, { find: '' })).toEqual([]);
  });
  it('replaces in a cell honoring case sensitivity', () => {
    expect(replaceInCell('Ada ada ADA', 'ada', 'X', false)).toBe('X X X');
    expect(replaceInCell('Ada ada', 'ada', 'X', true)).toBe('Ada X');
    expect(replaceInCell('a+b a+b', 'a+b', 'c', true)).toBe('c c'); // regex-safe
  });
});

describe('filter presets', () => {
  it('round-trips through storage and deletes', () => {
    const preset = createPreset('Adults in Berlin', {
      search: 'berlin',
      filters: [{ columnId: 'age', op: 'gt', value: '18' }],
      sorts: [{ columnId: 'name', dir: 'asc' }],
    });
    const list = addPreset([], preset);
    expect(loadPresets()).toHaveLength(1);
    expect(loadPresets()[0]).toMatchObject({ name: 'Adults in Berlin', search: 'berlin' });
    expect(removePreset(list, preset.id)).toEqual([]);
    expect(loadPresets()).toEqual([]);
  });
  it('tolerates corrupt storage', () => {
    store.set('sheetslicer-filter-presets-v1', '{not json');
    expect(loadPresets()).toEqual([]);
  });
});

describe('cleaning profiles (v2 steps + v1 migration)', () => {
  it('round-trips transformation steps', () => {
    const profile = createProfile('Weekly tidy', [
      { kind: 'trimWhitespace' },
      { kind: 'upperCase', columnId: 'c1' },
    ]);
    addProfile([], profile);
    const loaded = loadProfiles();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.steps).toEqual([
      { kind: 'trimWhitespace' },
      { kind: 'upperCase', columnId: 'c1' },
    ]);
  });

  it('Fase 2 extended split/merge steps round-trip through profile storage unchanged', () => {
    const steps: TransformStep[] = [
      {
        kind: 'splitColumn', columnId: 'c1', delimiter: ' ', into: 2,
        mode: 'first', keepSource: true, outputLabels: ['First', 'Rest'],
      },
      {
        kind: 'mergeColumns', columnIds: ['c1', 'c2'], separator: ' · ', newLabel: 'Full',
        skipEmpty: true, trimValues: true, prefix: '[', suffix: ']', keepSources: true,
      },
      {
        kind: 'splitColumn', columnId: 'c3', delimiter: '', into: 2, mode: 'regex', pattern: '\\s+',
      },
    ];
    const profile = createProfile('Split & merge', [...steps]);
    addProfile([], profile);
    const loaded = loadProfiles();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.steps).toEqual(steps);
  });

  it('migrates v1 profiles (bare op strings) to steps', () => {
    store.set(
      'sheetslicer-cleaning-profiles-v1',
      JSON.stringify([
        { id: 'old-1', name: 'Legacy tidy', ops: ['trim', 'emptyRows', 'names'], createdAt: 42 },
      ]),
    );
    const loaded = loadProfiles();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.steps).toEqual([
      { kind: 'trimWhitespace' },
      { kind: 'removeEmptyRows' },
      { kind: 'normalizeColumnNames' },
    ]);
    expect(loaded[0]!.createdAt).toBe(42);
  });

  it('skips corrupt profiles and supports rename/duplicate/delete', () => {
    store.set(
      'sheetslicer-cleaning-profiles-v1',
      JSON.stringify([{ id: 'x', name: 'Bad', ops: ['evilOp'], createdAt: 1 }]),
    );
    expect(loadProfiles()).toEqual([]);

    const profile = createProfile('P1', [{ kind: 'removeEmptyRows' }]);
    const withOne = addProfile([], profile);
    const renamed = renameProfile(withOne, profile.id, 'Renamed');
    expect(renamed[0]!.name).toBe('Renamed');
    const dup = duplicateProfile(renamed, profile.id);
    expect(dup).toHaveLength(2);
    expect(dup[0]!.name).toBe('Renamed copy');
    expect(dup[0]!.id).not.toBe(profile.id);
    expect(removeProfile(dup, dup[0]!.id)).toHaveLength(1);
  });
});
