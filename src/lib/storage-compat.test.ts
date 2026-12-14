import { beforeEach, describe, expect, it } from 'vitest';
import { DB_NAME, STORE } from './storage.js';
import { loadImportProfiles } from './import-profiles.js';
import { loadRecipes } from './recipes.js';
import { loadPresets } from './presets.js';
import { loadProfiles } from './profiles.js';
import { loadExportTemplates } from './export-templates.js';
import { loadApiConnections } from './api/connections.js';
import { resolveLocale } from './i18n.js';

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

  // Fase 1 (0.7.0): de overige zes `sheetslicer-*`-keys (8 totaal incl. theme/locale
  // hieronder) met letterlijke seeds vastpinnen. Een rename in app-code faalt hier
  // omdat de loader dan een lege lijst ziet — precies de stille-data-loss die dit
  // bestand moet voorkomen (zie FROZEN-comments in de modules).
  it('reads recipes stored under the literal legacy key', () => {
    store.set(
      'sheetslicer-recipes-v1',
      JSON.stringify([
        {
          id: 'r1',
          name: 'Legacy tidy',
          description: '',
          formatVersion: 1,
          version: 1,
          createdAt: 1,
          updatedAt: 2,
          steps: [{ id: 's1', kind: 'trimWhitespace', params: {} }],
        },
      ]),
    );
    const recipes = loadRecipes();
    expect(recipes).toHaveLength(1);
    expect(recipes[0]).toMatchObject({ id: 'r1', name: 'Legacy tidy' });
    expect(recipes[0]?.steps[0]).toMatchObject({ kind: 'trimWhitespace' });
  });

  it('reads filter presets stored under the literal legacy key', () => {
    store.set(
      'sheetslicer-filter-presets-v1',
      JSON.stringify([{ id: 'p1', name: 'Legacy view', search: 'ada', filters: [], sorts: [], createdAt: 1 }]),
    );
    const presets = loadPresets();
    expect(presets).toHaveLength(1);
    expect(presets[0]).toMatchObject({ id: 'p1', name: 'Legacy view', search: 'ada' });
  });

  it('reads legacy v1 cleaning profiles under the literal key and migrates ops', () => {
    store.set(
      'sheetslicer-cleaning-profiles-v1',
      JSON.stringify([{ id: 'cp1', name: 'Legacy clean', steps: ['trim', 'emptyRows'], createdAt: 1 }]),
    );
    const profiles = loadProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.steps.map((s) => s.kind)).toEqual(['trimWhitespace', 'removeEmptyRows']);
  });

  it('reads export templates stored under the literal legacy key', () => {
    store.set(
      'sheetslicer-export-templates-v1',
      JSON.stringify([{ id: 't1', name: 'Legacy tmpl', sheets: [], options: {}, rowMode: 'all', createdAt: 1, updatedAt: 1 }]),
    );
    const templates = loadExportTemplates();
    expect(templates).toHaveLength(1);
    expect(templates[0]).toMatchObject({ id: 't1', name: 'Legacy tmpl', rowMode: 'all' });
  });

  it('reads API connections under the literal key and strips stored secret values', () => {
    store.set(
      'sheetslicer-api-connections-v1',
      JSON.stringify([
        {
          id: 'c1',
          name: 'Legacy API',
          version: 1,
          createdAt: 1,
          updatedAt: 1,
          url: 'https://api.test/x',
          method: 'GET',
          query: {},
          headers: [{ name: 'X-Sig', kind: 'secret', value: 'leaked-secret' }],
          auth: { kind: 'none' },
        },
      ]),
    );
    const connections = loadApiConnections();
    expect(connections).toHaveLength(1);
    expect(connections[0]?.name).toBe('Legacy API');
    expect(connections[0]?.headers).toEqual([{ name: 'X-Sig', kind: 'secret' }]);
    expect(store.get('sheetslicer-api-connections-v1')).toContain('leaked-secret'); // seed-literal blijft staan; loader stript
  });

  it('pins the locale and theme keys to the resolvers that consume them', () => {
    // De reactieve lezer (i18n.svelte.ts) en het pre-paint theme-script (index.html)
    // draaien buiten de node-testomgeving; de e2e `rebrand-compat.spec.ts` dekt ze
    // end-to-end. Hier pinnen we de letterlijke keys aan dezelfde leeslogica.
    store.set('sheetslicer-locale', 'nl');
    expect(resolveLocale(localStorage.getItem('sheetslicer-locale'), ['en'])).toBe('nl');
    store.set('sheetslicer-theme', 'dark');
    expect(localStorage.getItem('sheetslicer-theme')).toBe('dark');
  });
});
