import { beforeEach, describe, expect, it } from 'vitest';
import { DB_NAME, STORE } from './storage.js';
import { loadImportProfiles } from './import-profiles.js';

/**
 * Compatibility guards for the SheetSlicer → DataFlow rebrand.
 *
 * Existing users' workbooks and profiles live under legacy identifiers
 * (`sheetslicer` IndexedDB database, `sheetslicer-*` localStorage keys).
 * Those identifiers are FROZEN: renaming any of them silently orphans
 * user data because every loader fails soft to an empty list. The seeds
 * below use literal strings — deliberately NOT the app's constants — so
 * a rename in app code fails here instead of passing vacuously.
 */

describe('frozen persistence identifiers', () => {
  it('keeps the legacy IndexedDB name and store', () => {
    expect(DB_NAME).toBe('sheetslicer');
    expect(STORE).toBe('projects');
  });
});

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

describe('legacy localStorage keys still feed the loaders', () => {
  it('reads import profiles stored under the literal legacy key (0.4.0 shape, no format field)', () => {
    store.set(
      'sheetslicer-import-profiles-v1',
      JSON.stringify([
        {
          id: 'p1',
          name: 'Legacy semicolon',
          version: 1,
          createdAt: 1,
          delimiter: ';',
          hasHeader: true,
          encoding: 'utf-8',
          decimalSeparator: ',',
          thousandsSeparator: '.',
          dateFormat: '',
        },
      ]),
    );
    const profiles = loadImportProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ name: 'Legacy semicolon', delimiter: ';', decimalSeparator: ',' });
    expect(profiles[0]?.format).toBeUndefined();
  });
});
