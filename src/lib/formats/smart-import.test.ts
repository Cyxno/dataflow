/**
 * Smart Import Detection — engine unit tests (0.8.0 Fase E).
 * Grids are plain string[][] as produced by the XLSX/ODS/CSV parsers;
 * each test names the opdracht scenario it covers.
 */
import { describe, expect, it } from 'vitest';
import {
  analyzeGrid,
  applySmartDetection,
  contentBounds,
  rangeLabelOf,
  resolveSmartSelection,
  summarizeDetection,
  validateSmartSelection,
  type MergedRange,
} from './smart-import.js';

function apply(rows: string[][], opts: Parameters<typeof applySmartDetection>[2] = {}, merged?: MergedRange[]) {
  const detection = analyzeGrid(rows, merged ? { mergedRanges: merged } : {});
  return { detection, applied: applySmartDetection(rows, detection, opts) };
}

describe('bounds: formatting is not content', () => {
  it('scenario 9/17: empty and whitespace-only grids have no bounds', () => {
    expect(contentBounds([])).toBeNull();
    expect(contentBounds([['', ' '], ['', '']])).toBeNull();
    const d = analyzeGrid([['', '']], { styledCells: 42 });
    expect(d.status).toBe('empty');
    expect(d.styledOnly).toBe(true);
    expect(d.blocks).toEqual([]);
  });

  it('scenario 8: leading/trailing empty rows and columns are trimmed from bounds', () => {
    const rows = [
      ['', '', '', ''],
      ['', '', 'Naam', 'Leeftijd'],
      ['', '', 'Anna', '31'],
      ['', '', '', ''],
    ];
    expect(contentBounds(rows)).toEqual({ firstRow: 1, lastRow: 2, firstCol: 2, lastCol: 3 });
    const { applied } = apply(rows);
    expect(applied.labels).toEqual(['Naam', 'Leeftijd']);
    expect(applied.dataRows).toEqual([['Anna', '31']]);
  });

  it('keeps meaningful empty cells inside the dataset', () => {
    const { applied } = apply([
      ['Naam', 'Leeftijd', 'Plaats'],
      ['Anna', '', 'Amsterdam'],
      ['Bram', '42', ''],
    ]);
    expect(applied.labels).toEqual(['Naam', 'Leeftijd', 'Plaats']);
    expect(applied.dataRows).toEqual([
      ['Anna', '', 'Amsterdam'],
      ['Bram', '42', ''],
    ]);
  });
});

describe('header detection', () => {
  it('scenario 1: normal table with header in row 1 (no regression)', () => {
    const { detection, applied } = apply([
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
      ['Bram', '42'],
    ]);
    expect(applied.usedHeaderRow).toBe(0);
    expect(detection.blocks[0]!.confidence).toBe('high');
    expect(applied.labels).toEqual(['Naam', 'Leeftijd']);
    expect(applied.dataRows).toEqual([['Anna', '31'], ['Bram', '42']]);
  });

  it('scenario 2: header in row 3 under a title and a blank row', () => {
    const { applied } = apply([
      ['Jaaroverzicht 2026', ''],
      ['', ''],
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
      ['Bram', '42'],
    ]);
    expect(applied.usedHeaderRow).toBe(2);
    expect(applied.labels).toEqual(['Naam', 'Leeftijd']);
    expect(applied.dataRows).toEqual([['Anna', '31'], ['Bram', '42']]);
  });

  it('scenario 3/5: header in row 5 under key-value metadata', () => {
    const { applied } = apply([
      ['Rapportage', 'Q4'],
      ['Bron', 'Exact Online'],
      ['Datum', '2026-12-01'],
      ['', ''],
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
      ['Bram', '42'],
    ]);
    expect(applied.usedHeaderRow).toBe(4);
    expect(applied.labels).toEqual(['Naam', 'Leeftijd']);
    expect(applied.dataRows).toHaveLength(2);
  });

  it('scenario 4: single-cell report title directly above the header', () => {
    const { applied } = apply([
      ['Jaaroverzicht 2026', ''],
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
    ]);
    expect(applied.usedHeaderRow).toBe(1);
    expect(applied.dataRows).toEqual([['Anna', '31']]);
  });

  it('scenario 6: several empty rows above the table', () => {
    const { applied } = apply([
      ['', ''],
      ['', ''],
      ['', ''],
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
    ]);
    expect(applied.usedHeaderRow).toBe(3);
    expect(applied.dataRows).toEqual([['Anna', '31']]);
  });

  it('scenario 11: merged title range does not win over the real header', () => {
    const merged: MergedRange[] = [{ top: 0, left: 0, bottom: 0, right: 2 }];
    const { detection, applied } = apply(
      [
        ['Jaaroverzicht 2026', '', ''],
        ['Naam', 'Leeftijd', 'Plaats'],
        ['Anna', '31', 'Amsterdam'],
      ],
      {},
      merged,
    );
    expect(applied.usedHeaderRow).toBe(1);
    expect(detection.blocks[0]!.mergedAbove).toBe(1);
    const titleCandidate = detection.blocks[0]!.candidates.find((c) => c.rowIndex === 0);
    expect(titleCandidate?.signals.penalties).toContain('merged-title');
  });

  it('scenario 12: merged cells inside data keep the top-left value once', () => {
    const merged: MergedRange[] = [{ top: 1, left: 0, bottom: 3, right: 0 }];
    const { detection, applied } = apply(
      [
        ['Categorie', 'Product'],
        ['Meubels', 'Stoel'],
        ['', 'Tafel'],
        ['', 'Bank'],
      ],
      {},
      merged,
    );
    expect(applied.labels).toEqual(['Categorie', 'Product']);
    // No duplication: the merged category appears exactly once.
    expect(applied.dataRows.flat().filter((v) => v === 'Meubels')).toHaveLength(1);
    expect(detection.blocks[0]!.mergedInside).toBe(1);
  });

  it('scenario 13: duplicate column names are still a header (deduped)', () => {
    const { applied } = apply([
      ['Naam', 'Naam', ''],
      ['Anna', 'Piet', '7'],
      ['Bram', 'Klaas', '9'],
    ]);
    expect(applied.usedHeaderRow).toBe(0);
    expect(applied.labels).toEqual(['Naam', 'Naam (2)', 'Column 3']);
  });

  it('scenario 14: partially empty header row', () => {
    const { applied } = apply([
      ['Naam', '', 'Leeftijd'],
      ['Anna', 'x', '31'],
      ['Bram', 'y', '42'],
    ]);
    expect(applied.usedHeaderRow).toBe(0);
    expect(applied.labels).toEqual(['Naam', 'Column 2', 'Leeftijd']);
  });

  it('all-text columns: header row 1 is recognised (legacy parity)', () => {
    const { applied } = apply([
      ['Naam', 'Woonplaats'],
      ['Anna', 'Amsterdam'],
      ['Bram', 'Utrecht'],
    ]);
    expect(applied.usedHeaderRow).toBe(0);
    expect(applied.dataRows).toHaveLength(2);
  });

  it('no-header data: a data-shaped first row stays data (TSV regression)', () => {
    const { applied } = apply([
      ['Alice', '30'],
      ['Bob', '25'],
    ]);
    expect(applied.usedHeaderRow).toBeNull();
    expect(applied.labels).toEqual(['Column 1', 'Column 2']);
    expect(applied.dataRows).toEqual([['Alice', '30'], ['Bob', '25']]);
  });

  it('single-row grid is data, never a header (legacy parity)', () => {
    const { applied } = apply([['Alleen dit']]);
    expect(applied.usedHeaderRow).toBeNull();
    expect(applied.dataRows).toEqual([['Alleen dit']]);
  });

  it('confidence levels: clean numeric contrast is high, ambiguous all-text is medium', () => {
    const strong = analyzeGrid([
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
      ['Bram', '42'],
      ['Piet', '55'],
    ]);
    expect(strong.blocks[0]!.confidence).toBe('high');
    const weak = analyzeGrid([
      ['Naam', 'Woonplaats'],
      ['Anna', 'Amsterdam'],
      ['Bram', 'Utrecht'],
      ['Piet', 'Groningen'],
    ]);
    expect(weak.blocks[0]!.confidence).toBe('medium');
    expect(weak.blocks[0]!.candidates.length).toBeGreaterThan(0);
  });
});

describe('multiple tables and continuations', () => {
  it('scenario 7: an empty row between data rows does not split the table', () => {
    const { detection, applied } = apply([
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
      ['', ''],
      ['Bram', '42'],
      ['Piet', '55'],
    ]);
    expect(detection.blocks).toHaveLength(1);
    expect(applied.dataRows).toEqual([['Anna', '31'], ['', ''], ['Bram', '42'], ['Piet', '55']]);
  });

  it('scenario 15: two tables on one sheet become two blocks', () => {
    const rows = [
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
      ['', ''],
      ['Product', 'Prijs'],
      ['Stoel', '249.95'],
      ['Tafel', '499'],
    ];
    const detection = analyzeGrid(rows);
    expect(detection.blocks).toHaveLength(2);
    expect(detection.blocks[1]!.headerRow).toBe(3);
    const second = applySmartDetection(rows, detection, { blockIndex: 1 });
    expect(second.labels).toEqual(['Product', 'Prijs']);
    expect(second.dataRows).toEqual([['Stoel', '249.95'], ['Tafel', '499']]);
    const first = applySmartDetection(rows, detection, { blockIndex: 0 });
    expect(first.dataRows).toEqual([['Anna', '31']]);
  });

  it('summary: range labels and block counts for the preview panel', () => {
    const rows = [
      ['', '', '', ''],
      ['', 'Titel', '', ''],
      ['', 'Naam', 'Leeftijd', ''],
      ['', 'Anna', '31', ''],
    ];
    const detection = analyzeGrid(rows);
    const summary = summarizeDetection(detection, 0, 2);
    // Range starts at the header row (preamble title row 2 excluded).
    expect(summary.rangeLabel).toBe(rangeLabelOf(2, 3, 1, 2));
    expect(summary.rangeLabel).toBe('B3:C4');
    expect(summary.headerRow).toBe(3);
    expect(summary.detectedHeaderRow).toBe(3);
    expect(summary.firstDataRow).toBe(4);
    expect(summary.blockCount).toBe(1);
  });
});

describe('manual overrides and validation', () => {
  const rows = [
    ['Jaaroverzicht 2026', ''],
    ['Naam', 'Leeftijd'],
    ['Anna', '31'],
    ['Bram', '42'],
  ];

  it('explicit headerRow override wins over detection', () => {
    const { applied } = apply(rows, { headerRow: 1 });
    expect(applied.usedHeaderRow).toBe(1);
    expect(applied.labels).toEqual(['Naam', 'Leeftijd']);
  });

  it('explicit no-header override treats the detected header row as data', () => {
    const { applied } = apply(rows, { headerRow: null });
    expect(applied.usedHeaderRow).toBeNull();
    // Manual "no header" restores the whole block incl. preamble rows.
    expect(applied.dataRows).toEqual([
      ['Jaaroverzicht 2026', ''],
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
      ['Bram', '42'],
    ]);
  });

  it('legacy hasHeader=true maps to the first content row, not sheet row 1', () => {
    const withLeading = [
      ['', ''],
      ['Naam', 'Leeftijd'],
      ['Anna', '31'],
    ];
    const { applied } = apply(withLeading, resolveSmartSelection({ hasHeader: true }));
    expect(applied.usedHeaderRow).toBe(1);
    expect(applied.labels).toEqual(['Naam', 'Leeftijd']);
  });

  it('validation rejects out-of-range blockIndex and headerRow', () => {
    const detection = analyzeGrid(rows);
    expect(validateSmartSelection({ blockIndex: 5 }, detection)).toBe('blockIndex');
    expect(validateSmartSelection({ headerRow: 99 }, detection)).toBe('headerRow');
    expect(validateSmartSelection({ headerRow: 0 }, detection)).toBeNull();
    expect(validateSmartSelection({}, detection)).toBeNull();
  });
});

describe('performance guard', () => {
  it('analyses a 250k-row grid without quadratic blow-up', () => {
    const rows: string[][] = [['Naam', 'Leeftijd']];
    for (let i = 0; i < 250_000; i++) rows.push([`Naam ${i}`, String(i % 90)]);
    const start = performance.now();
    const detection = analyzeGrid(rows);
    const elapsed = performance.now() - start;
    expect(detection.blocks[0]!.headerRow).toBe(0);
    expect(detection.blocks[0]!.rowCount).toBe(250_000);
    // Generous ceiling: this is a regression tripwire, not a benchmark.
    expect(elapsed).toBeLessThan(5000);
  });
});
