import { describe, expect, it } from 'vitest';
import { uid, type Column, type Dataset } from './types.js';
import { computeQuality, computeQualityChunked, columnFindings } from './quality.js';

function makeDs(columns: { id: string; label: string; type: Column['type'] }[], rows: string[][]): Dataset {
  return {
    id: uid(),
    name: 't',
    columns: columns.map((c) => ({ visible: true, width: 120, ...c })),
    rows,
  };
}

describe('computeQuality', () => {
  it('counts empties, whitespace-only and padded separately', () => {
    const ds = makeDs([{ id: 'c1', label: 'A', type: 'text' }], [
      ['x'], [''], ['  '], [' y '], ['x'],
    ]);
    const q = computeQuality(ds).columns[0]!;
    expect(q.emptyCells).toBe(1);
    expect(q.whitespaceCells).toBe(1);
    expect(q.paddedCells).toBe(1);
    expect(q.duplicateValues).toBe(1);
    expect(q.duplicateOccurrences).toBe(1);
    expect(q.uniqueValues).toBe(2);
  });

  it('keeps empties out of duplicate counting', () => {
    const ds = makeDs([{ id: 'c1', label: 'A', type: 'text' }], [[''], [''], ['  '], ['  ']]);
    const q = computeQuality(ds).columns[0]!;
    expect(q.duplicateValues).toBe(0);
    expect(q.emptyCells).toBe(2);
    expect(q.whitespaceCells).toBe(2);
  });

  it('detects invalid dates in date columns and mixed formats', () => {
    const ds = makeDs([{ id: 'c1', label: 'D', type: 'date' }], [
      ['2024-01-15'], ['2024-02-15'], ['15/01/2024'], ['not-a-date'], [''],
    ]);
    const q = computeQuality(ds).columns[0]!;
    expect(q.invalidDates).toBe(1);
    expect(q.mixedDateFormats).toBe(1); // one slash value vs two ISO
    expect(q.deviatingValues).toBe(1);
  });

  it('detects numeric inconsistencies with locale decimal formats', () => {
    const ds = makeDs([{ id: 'c1', label: 'N', type: 'number' }], [
      ['1.5'], ['1.234,56'], ['abc'], ['12%'], [''],
    ]);
    const q = computeQuality(ds).columns[0]!;
    // parseNumber accepts 1.5, 1.234,56 (EU) and 12% (percent-aware) → only 'abc' fails
    expect(q.inconsistentNumbers).toBe(1);
  });

  it('flags mixed types in text columns via date/numeric dominance only when dominant', () => {
    const ds = makeDs([{ id: 'c1', label: 'D', type: 'text' }], [
      ['2024-01-01'], ['2024-02-01'], ['2024-03-01'], ['hello'], ['2024-04-01'],
    ]);
    const q = computeQuality(ds).columns[0]!;
    expect(q.invalidDates).toBe(1); // 'hello' invalid in a date-dominant text column
    expect(q.deviatingValues).toBe(0); // text columns don't claim deviation
  });

  it('detects case variants', () => {
    const ds = makeDs([{ id: 'c1', label: 'C', type: 'text' }], [['Ada'], ['ada'], ['ADA'], ['Bob']]);
    const q = computeQuality(ds).columns[0]!;
    expect(q.caseVariantValues).toBe(3);
  });

  it('empty worksheet and all-empty columns are handled', () => {
    const ds = makeDs([{ id: 'c1', label: 'A', type: 'text' }], []);
    const r = computeQuality(ds);
    expect(r.scannedRows).toBe(0);
    expect(r.columns[0]!.emptyCells).toBe(0);

    const ds2 = makeDs([{ id: 'c1', label: 'A', type: 'text' }], [[''], [''], ['']]);
    const q2 = computeQuality(ds2).columns[0]!;
    expect(q2.emptyCells).toBe(3);
    expect(q2.uniqueValues).toBe(0);
  });

  it('caps scanning and flags sampled reports', () => {
    const rows = Array.from({ length: 10 }, () => ['x']);
    const ds = makeDs([{ id: 'c1', label: 'A', type: 'text' }], rows);
    const r = computeQuality(ds, 4);
    expect(r.scannedRows).toBe(4);
    expect(r.sampled).toBe(true);
    expect(r.totalRows).toBe(10);
  });

  it('findings split facts vs indications', () => {
    const ds = makeDs([{ id: 'c1', label: 'D', type: 'date' }], [['2024-01-01'], ['bad'], [''], [' x ']]);
    const findings = columnFindings(computeQuality(ds).columns[0]!);
    const byKind = Object.fromEntries(findings.map((f) => [f.kind, f]));
    expect(byKind.empty!.certain).toBe(true);
    expect(byKind.padded!.certain).toBe(true);
    expect(byKind.invalidDates!.certain).toBe(false);
  });
});

describe('computeQualityChunked', () => {
  it('matches synchronous results', async () => {
    const ds = makeDs(
      [
        { id: 'c1', label: 'A', type: 'text' },
        { id: 'c2', label: 'N', type: 'number' },
      ],
      [['x', '1'], ['x', 'zz'], ['', '2']],
    );
    const sync = computeQuality(ds);
    const chunked = await computeQualityChunked(ds, () => false);
    expect(chunked).toEqual(sync);
  });

  it('aborts when stale (superseded by newer analysis)', async () => {
    const ds = makeDs([{ id: 'c1', label: 'A', type: 'text' }], [['x']]);
    let calls = 0;
    const result = await computeQualityChunked(ds, () => ++calls > 0);
    expect(result).toBeNull();
  });
});

describe('performance smoke', () => {
  it('250k rows × 4 columns completes quickly', () => {
    const rows: string[][] = [];
    for (let i = 0; i < 250_000; i++) {
      rows.push([`id-${i % 1000}`, String(i), i % 97 === 0 ? '' : `2024-01-${String((i % 28) + 1).padStart(2, '0')}`, i % 2 ? ' x' : 'x']);
    }
    const ds = makeDs(
      [
        { id: 'a', label: 'A', type: 'text' },
        { id: 'b', label: 'B', type: 'number' },
        { id: 'c', label: 'C', type: 'date' },
        { id: 'd', label: 'D', type: 'text' },
      ],
      rows,
    );
    const started = Date.now();
    const report = computeQuality(ds);
    const elapsed = Date.now() - started;
    expect(report.columns).toHaveLength(4);
    expect(report.columns[2]!.emptyCells).toBeGreaterThan(0);
    // generous bound: guards against accidental quadratic blowups only
    expect(elapsed).toBeLessThan(5000);
  }, 30_000);
});
