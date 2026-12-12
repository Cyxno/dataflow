import { beforeEach, describe, expect, it } from 'vitest';
import {
  addImportProfile,
  applyImportProfileRows,
  createImportProfile,
  decodeCsvBytes,
  duplicateImportProfile,
  loadImportProfiles,
  normalizeDateString,
  normalizeNumericString,
  parseStoredProfiles,
  removeImportProfile,
  renameImportProfile,
  sanitizeSettings,
  DEFAULT_IMPORT_SETTINGS,
  type ImportProfileSettings,
} from './import-profiles.js';

function stubStorage() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage;
  return store;
}

beforeEach(() => stubStorage());

describe('profile storage', () => {
  it('create → add → load round-trips through localStorage', () => {
    const p = createImportProfile('EU', { ...DEFAULT_IMPORT_SETTINGS, delimiter: ';', decimalSeparator: ',' });
    const list = addImportProfile([], p);
    expect(list).toHaveLength(1);
    const loaded = loadImportProfiles();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.name).toBe('EU');
    expect(loaded[0]!.delimiter).toBe(';');
    expect(loaded[0]!.decimalSeparator).toBe(',');
    expect(loaded[0]!.version).toBe(1);
  });

  it('rename, duplicate and remove', () => {
    let list = addImportProfile([], createImportProfile('A', DEFAULT_IMPORT_SETTINGS));
    const id = list[0]!.id;
    list = renameImportProfile(list, id, 'B');
    expect(list[0]!.name).toBe('B');
    list = duplicateImportProfile(list, id);
    expect(list).toHaveLength(2);
    expect(list[1]!.name).toBe('B copy');
    expect(list[1]!.id).not.toBe(id);
    list = removeImportProfile(list, id);
    expect(list).toHaveLength(1);
    expect(loadImportProfiles()).toHaveLength(1);
  });

  it('tolerates junk: invalid JSON, non-array, bad entries, bad fields', () => {
    expect(parseStoredProfiles('not json')).toEqual([]);
    expect(parseStoredProfiles('{"a":1}')).toEqual([]);
    expect(parseStoredProfiles(null)).toEqual([]);
    const parsed = parseStoredProfiles(
      JSON.stringify([
        { name: 'Ok', delimiter: ';', encoding: 'bogus-codec', decimalSeparator: 'x', extra: 1 },
        { name: '' },
        { noName: true },
        'junk',
        { name: 'Second', delimiter: 'too-long', hasHeader: 'yes' },
      ]),
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0]!.encoding).toBe('utf-8'); // unsupported label → utf-8
    expect(parsed[0]!.decimalSeparator).toBe('auto');
    expect(parsed[0]!.delimiter).toBe(';');
    expect(parsed[1]!.delimiter).toBe('auto'); // multi-char coerced
    expect(parsed[1]!.hasHeader).toBeNull();
  });

  it('sanitizeSettings coerces each field safely', () => {
    const s = sanitizeSettings({ delimiter: '\t', hasHeader: false, thousandsSeparator: ' ', dateFormat: 'dd/mm/yyyy' });
    expect(s.delimiter).toBe('\t');
    expect(s.hasHeader).toBe(false);
    expect(s.thousandsSeparator).toBe(' ');
    expect(sanitizeSettings(null)).toEqual(DEFAULT_IMPORT_SETTINGS);
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_IMPORT_SETTINGS);
  });
});

describe('numeric normalization', () => {
  it('EU format: 1.234,56 → 1234.56', () => {
    expect(normalizeNumericString('1.234,56', ',', '.')).toBe('1234.56');
    expect(normalizeNumericString('12,5', ',', '.')).toBe('12.5');
    expect(normalizeNumericString('-3,75', ',', '.')).toBe('-3.75');
  });

  it('US format: 1,234.56 → 1234.56', () => {
    expect(normalizeNumericString('1,234.56', '.', ',')).toBe('1234.56');
    expect(normalizeNumericString('42', '.', ',')).toBe('42');
  });

  it('space thousands separator', () => {
    expect(normalizeNumericString('1 234,5', ',', ' ')).toBe('1234.5');
  });

  it('rejects non-matching shapes', () => {
    expect(normalizeNumericString('abc', ',', '.')).toBeNull();
    expect(normalizeNumericString('12a', ',', '.')).toBeNull();
    expect(normalizeNumericString('1.2.3', ',', '.')).toBeNull();
    expect(normalizeNumericString('', ',', '.')).toBeNull();
    expect(normalizeNumericString('1,5', 'auto', '.')).toBeNull();
  });

  it('auto thousands accepts common groupings', () => {
    expect(normalizeNumericString('1.234,56', ',', 'auto')).toBe('1234.56');
    expect(normalizeNumericString('1,234.56', '.', 'auto')).toBe('1234.56');
  });
});

describe('date normalization', () => {
  it('dd/mm/yyyy → ISO', () => {
    expect(normalizeDateString('15/01/2024', 'dd/mm/yyyy')).toBe('2024-01-15');
    expect(normalizeDateString('01.02.2024', 'dd.MM.yyyy')).toBe('2024-02-01');
    expect(normalizeDateString('2024-01-15', 'yyyy-mm-dd')).toBe('2024-01-15');
  });

  it('with time parts', () => {
    expect(normalizeDateString('15/01/2024 13:45', 'dd/mm/yyyy HH:mm')).toBe('2024-01-15T13:45');
    expect(normalizeDateString('15/01/2024 13:45:07', 'dd/mm/yyyy HH:mm:ss')).toBe('2024-01-15T13:45:07');
  });

  it('rejects mismatches and impossible months', () => {
    expect(normalizeDateString('2024-01-15', 'dd/mm/yyyy')).toBeNull();
    expect(normalizeDateString('15/13/2024', 'dd/mm/yyyy')).toBeNull();
    expect(normalizeDateString('hello', 'dd/mm/yyyy')).toBeNull();
    expect(normalizeDateString('15/01/2024', '')).toBeNull();
  });
});

describe('applyImportProfileRows', () => {
  const settings: ImportProfileSettings = {
    delimiter: 'auto',
    hasHeader: true,
    encoding: 'utf-8',
    decimalSeparator: ',',
    thousandsSeparator: '.',
    dateFormat: 'dd/mm/yyyy',
  };

  it('normalizes dates and numbers, leaves other cells and rows untouched', () => {
    const rows = [
      ['15/01/2024', '1.234,56', 'plain'],
      ['x', 'y', 'z'],
    ];
    const out = applyImportProfileRows(rows, settings);
    expect(out[0]).toEqual(['2024-01-15', '1234.56', 'plain']);
    expect(out[1]).toBe(rows[1]);
    expect(rows[0]![0]).toBe('15/01/2024'); // original untouched
  });

  it('auto settings are a no-op (same reference)', () => {
    const rows = [['1,5']];
    expect(applyImportProfileRows(rows, DEFAULT_IMPORT_SETTINGS)).toBe(rows);
  });
});

describe('encoding', () => {
  it('decodes windows-1252 bytes and falls back for unknown labels', () => {
    const bytes = new Uint8Array([0x63, 0x61, 0x66, 0xe9]).buffer; // café in latin-1
    expect(decodeCsvBytes(bytes, 'windows-1252')).toBe('café');
    expect(decodeCsvBytes(bytes, 'iso-8859-1')).toBe('café');
    expect(decodeCsvBytes(bytes, 'bogus-codec')).toBe('caf�');
  });
});
