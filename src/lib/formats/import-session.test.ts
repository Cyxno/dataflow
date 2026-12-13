/**
 * Fase 6: import routing classification.
 */
import { describe, expect, it } from 'vitest';
import { classifyImportFiles, isDelimitedFile } from './import-session.js';

const f = (name: string, type = '') => ({ name, type });

describe('classifyImportFiles', () => {
  it('routes several delimited files to the merge wizard', () => {
    expect(classifyImportFiles([f('a.csv'), f('b.tsv')]).route).toBe('merge');
    expect(classifyImportFiles([f('a.csv'), f('b.txt'), f('c.tab')]).route).toBe('merge');
  });

  it('routes a single delimited file to the unified wizard', () => {
    expect(classifyImportFiles([f('a.csv')]).route).toBe('wizard');
    expect(classifyImportFiles([f('a.tsv')]).route).toBe('wizard');
  });

  it('routes structured and mixed multi-file sets to the wizard (never merge)', () => {
    expect(classifyImportFiles([f('a.json'), f('b.json')]).route).toBe('wizard');
    expect(classifyImportFiles([f('a.csv'), f('b.json')]).route).toBe('wizard');
    expect(classifyImportFiles([f('a.xlsx'), f('b.ods')]).route).toBe('wizard');
    expect(classifyImportFiles([f('a.xml'), f('b.csv'), f('c.tsv')]).route).toBe('wizard');
  });

  it('counts unsupported files but still routes supported ones', () => {
    const result = classifyImportFiles([f('a.csv'), f('evil.exe'), f('b.json')]);
    expect(result.route).toBe('wizard');
    expect(result.supported).toHaveLength(2);
    expect(result.invalidCount).toBe(1);
  });

  it('refuses fully unsupported sets (incl. legacy .xls)', () => {
    expect(classifyImportFiles([f('old.xls')]).route).toBe('invalid');
    expect(classifyImportFiles([f('x.exe'), f('y.bin')]).route).toBe('invalid');
    expect(classifyImportFiles([]).route).toBe('invalid');
  });

  it('recognises delimited MIME types', () => {
    expect(isDelimitedFile(f('noext', 'text/tab-separated-values'))).toBe(true);
    expect(isDelimitedFile(f('noext', 'text/csv'))).toBe(true);
    expect(isDelimitedFile(f('data.json', 'application/json'))).toBe(false);
  });
});
