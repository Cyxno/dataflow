import { beforeEach, describe, expect, it } from 'vitest';
import { findCells, replaceInCell } from './data-engine.js';
import { addPreset, createPreset, loadPresets, removePreset } from './presets.js';
import { addProfile, createProfile, loadProfiles, removeProfile } from './profiles.js';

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

describe('cleaning profiles', () => {
  it('round-trips, dedupes ops and validates kinds', () => {
    const profile = createProfile('Weekly tidy', ['trim', 'emptyRows', 'trim']);
    expect(profile.ops).toEqual(['trim', 'emptyRows']);
    addProfile([], profile);
    expect(loadProfiles()).toHaveLength(1);
    store.set(
      'sheetslicer-cleaning-profiles-v1',
      JSON.stringify([{ id: 'x', name: 'Bad', ops: ['evilOp'], createdAt: 1 }]),
    );
    expect(loadProfiles()).toEqual([]);
    expect(removeProfile(loadProfiles(), profile.id)).toEqual([]);
  });
});
