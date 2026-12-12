import { describe, expect, it } from 'vitest';
import {
  applyDuplicateRemoval,
  findDuplicateGroups,
  normalizeDuplicateValue,
  removeDuplicates,
} from './duplicates.js';
import type { Dataset } from './types.js';

function ds(rows: string[][], labels = ['ID', 'Email', 'Name']): Dataset {
  return {
    id: 'ds-1',
    name: 'test',
    columns: labels.map((label, i) => ({
      id: `c${i + 1}`,
      label,
      type: 'text' as const,
      visible: true,
      width: 100,
    })),
    rows,
  };
}

describe('findDuplicateGroups — comparison modes', () => {
  it('finds exact duplicates on a single key column', () => {
    const report = findDuplicateGroups(
      ds([
        ['1', 'a@example.com', 'Jan'],
        ['2', 'b@example.com', 'Piet'],
        ['3', 'a@example.com', 'Jan'],
      ]),
      { keyColumnIds: ['c2'], caseSensitive: true },
    );
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0]!.rowIndexes).toEqual([0, 2]);
    expect(report.duplicateRows).toBe(1);
    expect(report.totalRows).toBe(3);
  });

  it('case-insensitive is the default (spec example: email)', () => {
    const report = findDuplicateGroups(
      ds([
        ['1', 'test@example.com', 'Jan'],
        ['2', 'TEST@example.com', 'Jan'],
        ['3', 'info@example.com', 'Piet'],
      ]),
      { keyColumnIds: ['c2'] },
    );
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0]!.rowIndexes).toEqual([0, 1]);
    expect(report.groups[0]!.key).toEqual(['test@example.com']);
  });

  it('caseSensitive: true keeps differently-cased keys apart', () => {
    const report = findDuplicateGroups(
      ds([
        ['1', 'test@example.com', 'Jan'],
        ['2', 'TEST@example.com', 'Jan'],
      ]),
      { keyColumnIds: ['c2'], caseSensitive: true },
    );
    expect(report.groups).toHaveLength(0);
  });

  it('whitespace normalization collapses trim/collapse differences only when enabled', () => {
    const data = ds([
      ['1', ' Jan  Jansen ', 'x'],
      ['2', 'Jan Jansen', 'y'],
    ]);
    const off = findDuplicateGroups(data, { keyColumnIds: ['c2'], caseSensitive: true });
    expect(off.groups).toHaveLength(0);
    const on = findDuplicateGroups(data, {
      keyColumnIds: ['c2'],
      caseSensitive: true,
      normalizeWhitespace: true,
    });
    expect(on.groups).toHaveLength(1);
    expect(on.groups[0]!.rowIndexes).toEqual([0, 1]);
  });

  it('normalized-text comparison folds diacritics and compatibility forms', () => {
    const data = ds([
      ['1', 'José', 'x'],
      ['2', 'JOSE', 'y'],
      ['3', 'ﬁle', 'z'], // 'ﬁ' ligature → NFKC 'fi'
      ['4', 'file', 'w'],
      ['5', 'Josef', 'v'],
    ]);
    const report = findDuplicateGroups(data, { keyColumnIds: ['c2'], normalizeText: true });
    expect(report.groups.map((g) => g.rowIndexes)).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it('normalizeDuplicateValue pipeline is deterministic', () => {
    expect(normalizeDuplicateValue('  CAFÉ  MÜLLER ', { normalizeText: true })).toBe('cafe muller');
    expect(normalizeDuplicateValue('Ab C', {})).toBe('ab c'); // default: case-insensitive
    expect(normalizeDuplicateValue('Ab C', { caseSensitive: true })).toBe('Ab C');
  });
});

describe('findDuplicateGroups — keys and shape', () => {
  it('supports multiple key columns', () => {
    const report = findDuplicateGroups(
      ds([
        ['1', 'a@x.io', 'Jan'],
        ['1', 'a@x.io', 'Piet'],
        ['1', 'b@x.io', 'Jan'],
        ['2', 'a@x.io', 'Jan'],
      ]),
      { keyColumnIds: ['c1', 'c2'] },
    );
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0]!.rowIndexes).toEqual([0, 1]);
    expect(report.keyIndexes).toEqual([0, 1]);
  });

  it('does not collide separator-containing key tuples', () => {
    const report = findDuplicateGroups(
      ds(
        [
          ['a,b', 'c'],
          ['a', 'b,c'],
          ['a,b', 'c'],
        ],
        ['A', 'B'],
      ),
      { keyColumnIds: ['c1', 'c2'], caseSensitive: true },
    );
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0]!.rowIndexes).toEqual([0, 2]);
  });

  it('reports groups in first-occurrence order (stable)', () => {
    const report = findDuplicateGroups(
      ds([
        ['x', '1', 'a'],
        ['y', '2', 'b'],
        ['y', '3', 'c'],
        ['x', '4', 'd'],
      ]),
      { keyColumnIds: ['c1'], caseSensitive: true },
    );
    expect(report.groups.map((g) => g.key[0])).toEqual(['x', 'y']);
    expect(report.groups.map((g) => g.rowIndexes)).toEqual([
      [0, 3],
      [1, 2],
    ]);
  });

  it('excludes empty keys by default and counts them', () => {
    const report = findDuplicateGroups(
      ds([
        ['', 'a', 'x'],
        [' ', 'b', 'y'],
        ['k', 'c', 'z'],
        ['k', 'd', 'w'],
      ]),
      { keyColumnIds: ['c1'], normalizeWhitespace: true },
    );
    expect(report.groups).toHaveLength(1);
    expect(report.excludedEmptyRows).toBe(2);
    expect(report.duplicateRows).toBe(1);
  });

  it("emptyKey: 'group' groups empty keys together", () => {
    const report = findDuplicateGroups(
      ds([
        ['', 'a', 'x'],
        ['', 'b', 'y'],
        ['k', 'c', 'z'],
      ]),
      { keyColumnIds: ['c1'], emptyKey: 'group' },
    );
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0]!.rowIndexes).toEqual([0, 1]);
    expect(report.excludedEmptyRows).toBe(0);
  });

  it('throws for missing key columns and empty key selection', () => {
    const data = ds([['1', 'a', 'b']]);
    expect(() => findDuplicateGroups(data, { keyColumnIds: ['nope'] })).toThrow(/not found/);
    expect(() => findDuplicateGroups(data, { keyColumnIds: [] })).toThrow(/At least one/);
  });
});

describe('applyDuplicateRemoval', () => {
  const data = () =>
    ds([
      ['1', 'a@x.io', 'Jan'],
      ['2', 'b@x.io', 'Piet'],
      ['3', 'A@x.io', 'Jan'],
      ['4', 'a@x.io', 'Jan'],
    ]);

  it('keeps the first record by default, preserving original order', () => {
    const result = removeDuplicates(data(), { keyColumnIds: ['c2'] });
    expect(result.removedIndexes).toEqual([2, 3]);
    expect(result.survivorIndexes).toEqual([0]);
    expect(result.dataset.rows.map((r) => r[0])).toEqual(['1', '2']);
  });

  it('keep: last keeps the last occurrence at its own position', () => {
    const result = removeDuplicates(data(), { keyColumnIds: ['c2'], keep: 'last' });
    expect(result.survivorIndexes).toEqual([3]);
    expect(result.removedIndexes).toEqual([0, 2]);
    expect(result.dataset.rows.map((r) => r[0])).toEqual(['2', '4']);
  });

  it('honours an explicit per-group survivor and rejects non-members', () => {
    const d = data();
    const report = findDuplicateGroups(d, { keyColumnIds: ['c2'] });
    const result = applyDuplicateRemoval(d, report, { survivors: new Map([[0, 2]]) });
    expect(result.survivorIndexes).toEqual([2]);
    expect(result.dataset.rows.map((r) => r[0])).toEqual(['2', '3']);
    expect(() => applyDuplicateRemoval(d, report, { survivors: new Map([[0, 1]]) })).toThrow(/not a member/);
  });

  it('merges missing values from duplicates into the survivor (verbatim, first non-empty wins)', () => {
    const d = ds(
      [
        ['a@x.io', '', ''],
        ['A@x.io', 'Jan', ''],
        ['a@x.io', 'Jan X', 'Amsterdam'],
      ],
      ['Email', 'Name', 'City'],
    );
    const result = removeDuplicates(d, {
      keyColumnIds: ['c1'],
      mergeMissingValues: true,
    });
    expect(result.dataset.rows).toHaveLength(1);
    expect(result.dataset.rows[0]).toEqual(['a@x.io', 'Jan', 'Amsterdam']);
    expect(result.mergedCells).toBe(2);
    // input untouched; survivor row is a copy
    expect(d.rows[0]![1]).toBe('');
    expect(result.dataset.rows[0]).not.toBe(d.rows[0]);
  });

  it('whitespace-only survivor cells count as missing when merging', () => {
    const d = ds(
      [
        ['a@x.io', '  '],
        ['a@x.io', 'Jan'],
      ],
      ['Email', 'Name'],
    );
    const result = removeDuplicates(d, { keyColumnIds: ['c1'], mergeMissingValues: true });
    expect(result.dataset.rows[0]![1]).toBe('Jan');
  });

  it('without mergeMissingValues the survivor is shared by reference', () => {
    const d = data();
    const result = removeDuplicates(d, { keyColumnIds: ['c2'] });
    expect(result.dataset.rows[0]).toBe(d.rows[0]);
    expect(result.mergedCells).toBe(0);
  });

  it('returns the identical dataset when there is nothing to do', () => {
    const d = ds([
      ['1', 'a@x.io', 'Jan'],
      ['2', 'b@x.io', 'Piet'],
    ]);
    const result = removeDuplicates(d, { keyColumnIds: ['c2'] });
    expect(result.dataset).toBe(d);
    expect(result.removedIndexes).toEqual([]);
  });

  it('never mutates the input dataset', () => {
    const d = data();
    const snapshot = JSON.stringify(d);
    removeDuplicates(d, { keyColumnIds: ['c2'], keep: 'last', mergeMissingValues: true });
    expect(JSON.stringify(d)).toBe(snapshot);
  });
});

describe('performance smoke', () => {
  it('finds and removes duplicates in 250,000 rows quickly', () => {
    const rows: string[][] = [];
    for (let i = 0; i < 250_000; i++) {
      // Every key appears exactly twice: i and i+125000, case differs.
      rows.push([String(i % 125_000), i < 125_000 ? `User${i}@example.com` : `user${i - 125_000}@example.com`]);
    }
    const data: Dataset = {
      id: 'big',
      name: 'big',
      columns: [
        { id: 'c1', label: 'N', type: 'number', visible: true, width: 80 },
        { id: 'c2', label: 'Email', type: 'text', visible: true, width: 180 },
      ],
      rows,
    };
    const t0 = performance.now();
    const result = removeDuplicates(data, { keyColumnIds: ['c2'] });
    const elapsed = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[duplicates 250k] ${Math.round(elapsed)}ms`);
    expect(result.report.groups).toHaveLength(125_000);
    expect(result.dataset.rows).toHaveLength(125_000);
    expect(elapsed).toBeLessThan(5_000);
  });
});
