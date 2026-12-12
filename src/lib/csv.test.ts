import { describe, expect, it } from 'vitest';
import {
  buildCsvString,
  detectDelimiter,
  guessHasHeader,
  parseCsvText,
  splitHeader,
} from './csv.js';
import type { Column } from './types.js';

describe('delimiter detection', () => {
  it('detects comma', () => {
    expect(detectDelimiter('a,b,c\n1,2,3\n4,5,6')).toBe(',');
  });
  it('detects semicolon (European exports)', () => {
    expect(detectDelimiter('a;b;c\n1,5;2,5;3,5\n4,5;5,5;6,5')).toBe(';');
  });
  it('detects tab', () => {
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t');
  });
});

describe('parseCsvText', () => {
  it('parses quoted fields containing the delimiter', () => {
    const r = parseCsvText('name,note\n"Smith, John","said ""hi"""');
    expect(r.rows[1]).toEqual(['Smith, John', 'said "hi"']);
  });
  it('handles UTF-8 BOM', () => {
    const r = parseCsvText('\uFEFFa,b\n1,2');
    expect(r.rows[0]).toEqual(['a', 'b']);
  });
  it('preserves empty cells and unicode', () => {
    const r = parseCsvText('a,b,c\n,Héllo wörld ✓,');
    expect(r.rows[1]).toEqual(['', 'Héllo wörld ✓', '']);
  });
  it('pads ragged rows to a uniform width', () => {
    const r = parseCsvText('a,b,c\n1,2\n1,2,3,4');
    const widths = new Set(r.rows.map((row) => row.length));
    expect(widths.size).toBe(1);
  });
  it('reports an empty file in plain language', () => {
    const r = parseCsvText('');
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0]).toMatch(/empty/i);
  });
  it('parses very large files without stack overflow (300k rows)', () => {
    const lines = ['a,b'];
    for (let i = 0; i < 300_000; i++) lines.push(`${i},x`);
    const r = parseCsvText(lines.join('\n'));
    expect(r.rows.length).toBe(300_001);
    expect(r.rows[300_000]).toEqual(['299999', 'x']);
  });

  it('drops trailing blank lines from a final newline', () => {
    const r = parseCsvText('a,b\n1,2\n\n');
    expect(r.rows.length).toBeLessThanOrEqual(2);
  });
});

describe('guessHasHeader / splitHeader', () => {
  it('detects a text header above numeric data', () => {
    expect(guessHasHeader([['Name', 'Age'], ['Ada', '36']])).toBe(true);
  });
  it('does not treat numeric first row as header', () => {
    expect(guessHasHeader([['1', '2'], ['3', '4']])).toBe(false);
  });
  it('dedupes duplicate labels and fills blanks', () => {
    const { labels } = splitHeader([['A', 'A', ''], ['1', '2', '3']], true);
    expect(labels).toEqual(['A', 'A (2)', 'Column 3']);
  });
  it('generates labels when no header', () => {
    const { labels, dataRows } = splitHeader([['1', '2']], false);
    expect(labels).toEqual(['Column 1', 'Column 2']);
    expect(dataRows).toEqual([['1', '2']]);
  });
});

describe('buildCsvString', () => {
  const cols: Column[] = [
    { id: '1', label: 'Name', type: 'text', visible: true, width: 100 },
    { id: '2', label: 'Note', type: 'text', visible: true, width: 100 },
  ];
  it('quotes fields containing separators', () => {
    const out = buildCsvString(cols, [['Smith, John', 'x']]);
    expect(out).toContain('"Smith, John"');
  });
  it('neutralises spreadsheet formula injection', () => {
    const out = buildCsvString(cols, [['=SUM(A1:A2)', '@evil']]);
    expect(out).not.toMatch(/^=SUM/m);
    expect(out).toContain("'@evil");
  });
  it('supports semicolon delimiter', () => {
    const out = buildCsvString(cols, [['a', 'b']], { delimiter: ';' });
    expect(out.split('\r\n')[0]).toBe('Name;Note');
  });
});
