import { describe, expect, it } from 'vitest';
import { diffGrids } from './refresh-diff.js';

describe('diffGrids', () => {
  it('identical grids: all unchanged', () => {
    const d = diffGrids(['id', 'city'], [['1', 'AMS']], ['id', 'city'], [['1', 'AMS']]);
    expect(d).toMatchObject({ addedRows: 0, removedRows: 0, changedRows: 0, unchangedRows: 1 });
    expect(d.addedColumns).toEqual([]);
    expect(d.removedColumns).toEqual([]);
  });

  it('counts added/removed/changed rows positionally', () => {
    const d = diffGrids(
      ['id', 'city'],
      [
        ['1', 'AMS'],
        ['2', 'RTM'],
        ['3', 'UTR'],
      ],
      ['id', 'city'],
      [
        ['1', 'AMS'],
        ['2', 'Eindhoven'],
        ['3', 'UTR'],
        ['4', 'GRN'],
      ],
    );
    expect(d.unchangedRows).toBe(2);
    expect(d.changedRows).toBe(1);
    expect(d.addedRows).toBe(1);
    expect(d.removedRows).toBe(0);
  });

  it('removed rows when new payload shrinks', () => {
    const d = diffGrids(['id'], [['1'], ['2']], ['id'], [['1']]);
    expect(d.removedRows).toBe(1);
    expect(d.unchangedRows).toBe(1);
  });

  it('schema changes: added/removed columns aligned by label', () => {
    const d = diffGrids(
      ['id', 'old'],
      [['1', 'x']],
      ['id', 'new'],
      [['1', 'y']],
    );
    expect(d.addedColumns).toEqual(['new']);
    expect(d.removedColumns).toEqual(['old']);
    expect(d.commonColumns).toEqual(['id']);
    // 'id' cell unchanged → row unchanged despite schema churn.
    expect(d.unchangedRows).toBe(1);
  });

  it('reordered columns align by label, not position', () => {
    const d = diffGrids(['a', 'b'], [['1', '2']], ['b', 'a'], [['2', '1']]);
    expect(d.changedRows).toBe(0);
    expect(d.unchangedRows).toBe(1);
  });
});
