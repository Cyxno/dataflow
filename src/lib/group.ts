/**
 * Group & aggregate (0.4.0 Fase 3) — pure functions, no UI.
 *
 * Groups rows by one or more key columns (exact cell-string identity,
 * collision-safe JSON-tuple encoding) and computes any number of
 * aggregates per group in a single Map-based pass. Default order is
 * first occurrence, which makes results deterministic for a given
 * input order. The input dataset is never mutated and no row copies
 * are made: group accumulators only hold scalars, distinct-value sets
 * (distinctCount) and parsed numbers (median only).
 *
 * Numeric aggregates reuse data-engine's parseNumber (European
 * formats, currency symbols, percents). Empty cells are missing data
 * and are ignored silently; non-empty unparseable values are skipped
 * — never coerced to zero — and counted per aggregate spec in the
 * stats so the UI can report them honestly. Results serialize
 * canonically (no grouping separators, no trailing zeros) and carry
 * currency metadata over from currency source columns.
 */
import { compareValues, normalizeColumnNames, parseNumber } from './data-engine.js';
import type { Column, Dataset } from './types.js';
import { uid } from './types.js';

export type AggregateFn =
  | 'count'
  | 'countNonEmpty'
  | 'sum'
  | 'average'
  | 'min'
  | 'max'
  | 'median'
  | 'distinctCount'
  | 'first'
  | 'last';

export const AGGREGATE_FNS: AggregateFn[] = [
  'count', 'countNonEmpty', 'sum', 'average', 'min', 'max',
  'median', 'distinctCount', 'first', 'last',
];

const NUMERIC_FNS = new Set<AggregateFn>(['sum', 'average', 'min', 'max', 'median']);

export interface AggregateSpec {
  fn: AggregateFn;
  /** Source column for column-based aggregates; unused (and not required) for 'count'. */
  columnId?: string;
  /** Output column label (trimmed; falls back to the fn name when empty). */
  label: string;
}

export type GroupSort =
  | { kind: 'firstOccurrence' }
  | { kind: 'groupKey'; dir: 'asc' | 'desc' }
  | { kind: 'aggregate'; index: number; dir: 'asc' | 'desc' };

export interface GroupPlan {
  groupByColumnIds: string[];
  aggregates: AggregateSpec[];
  /**
   * Rows whose group key is empty in every key column (trim-empty):
   * 'group' (default, D6) forms one blank-label group; 'exclude' skips them.
   */
  emptyKey?: 'group' | 'exclude';
  sort?: GroupSort;
  /** Name for the resulting dataset (sheet-name suggestion for the caller). */
  name?: string;
}

export interface GroupStats {
  inputRows: number;
  outputRows: number;
  excludedEmptyKeyRows: number;
  /** Non-empty unparseable values skipped per aggregate spec, aligned with plan.aggregates. */
  skippedByAggregate: number[];
}

export interface GroupResult {
  dataset: Dataset;
  stats: GroupStats;
}

interface Accumulator {
  countRows: number;
  sum: number;
  numericCount: number;
  min: number;
  max: number;
  /** Median only: parsed numbers (the single intentional per-group allocation). */
  values: number[] | null;
  distinct: Set<string> | null;
  first: string;
  last: string;
  nonEmpty: number;
}

function newAccumulator(fn: AggregateFn): Accumulator {
  return {
    countRows: 0,
    sum: 0,
    numericCount: 0,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
    values: fn === 'median' ? [] : null,
    distinct: fn === 'distinctCount' ? new Set<string>() : null,
    first: '',
    last: '',
    nonEmpty: 0,
  };
}

/** Canonical plain number string: no grouping, no trailing zeros (same rule as transform). */
function plainNumber(n: number): string {
  return String(Math.round(n * 1e10) / 1e10);
}

function withCurrencyPrefix(formatted: string, col: Column | undefined): string {
  if (!col || col.type !== 'currency') return formatted;
  return `${col.currencySymbol ?? '€'}${formatted}`;
}

function resolveIndex(dataset: Dataset, columnId: string, what: string): number {
  const idx = dataset.columns.findIndex((c) => c.id === columnId);
  if (idx < 0) throw new Error(`${what} column not found: ${columnId}`);
  return idx;
}

export function groupAggregate(dataset: Dataset, plan: GroupPlan): GroupResult {
  if (plan.groupByColumnIds.length === 0) {
    throw new Error('At least one group-by column is required.');
  }
  if (plan.aggregates.length === 0) {
    throw new Error('At least one aggregate is required.');
  }
  const keyIndexes = plan.groupByColumnIds.map((id) => resolveIndex(dataset, id, 'Group-by'));
  const specIndexes = plan.aggregates.map((spec) =>
    spec.fn === 'count' ? -1 : resolveIndex(dataset, spec.columnId ?? '', 'Aggregate'),
  );
  const sort = plan.sort ?? { kind: 'firstOccurrence' as const };
  if (sort.kind === 'aggregate' && (sort.index < 0 || sort.index >= plan.aggregates.length)) {
    throw new Error(`Sort aggregate index out of range: ${sort.index}`);
  }
  const emptyKey = plan.emptyKey ?? 'group';
  const skippedByAggregate = plan.aggregates.map(() => 0);

  interface GroupEntry {
    keyValues: string[];
    order: number;
    accs: Accumulator[];
  }
  const groups = new Map<string, GroupEntry>();
  let excludedEmptyKeyRows = 0;

  dataset.rows.forEach((row) => {
    const rawKeyValues = keyIndexes.map((ci) => row[ci] ?? '');
    const isEmptyKey = rawKeyValues.every((v) => v.trim() === '');
    if (isEmptyKey && emptyKey === 'exclude') {
      excludedEmptyKeyRows++;
      return;
    }
    // Trim-empty keys ('' or whitespace-only) are one blank group (D6):
    // canonicalize their identity and display label to empty strings.
    const keyValues = isEmptyKey ? keyIndexes.map(() => '') : rawKeyValues;
    const encoded = JSON.stringify(keyValues);
    let entry = groups.get(encoded);
    if (!entry) {
      entry = {
        keyValues,
        order: groups.size,
        accs: plan.aggregates.map((s) => newAccumulator(s.fn)),
      };
      groups.set(encoded, entry);
    }
    plan.aggregates.forEach((spec, ai) => {
      const acc = entry.accs[ai]!;
      const ci = specIndexes[ai]!;
      if (ci < 0) {
        acc.countRows++;
        return;
      }
      const value = row[ci] ?? '';
      if (spec.fn === 'countNonEmpty') {
        if (value.trim() !== '') acc.nonEmpty++;
        return;
      }
      if (spec.fn === 'first') {
        if (acc.countRows === 0) acc.first = value;
        acc.countRows++;
        return;
      }
      if (spec.fn === 'last') {
        acc.last = value;
        acc.countRows++;
        return;
      }
      if (spec.fn === 'distinctCount') {
        if (value !== '') acc.distinct!.add(value);
        acc.countRows++;
        return;
      }
      // Numeric aggregation (sum/average/min/max/median).
      acc.countRows++;
      if (value.trim() === '') return; // missing data: ignored, not "skipped"
      const n = parseNumber(value);
      if (n === null) {
        skippedByAggregate[ai] = skippedByAggregate[ai]! + 1;
        return;
      }
      acc.sum += n;
      acc.numericCount++;
      if (n < acc.min) acc.min = n;
      if (n > acc.max) acc.max = n;
      acc.values?.push(n);
    });
  });

  // Output columns: group keys keep their source identity/metadata (new label via plan order);
  // aggregates get fresh ids, numeric types, and currency metadata where semantic.
  const outputColumns: Column[] = [];
  keyIndexes.forEach((ci) => {
    outputColumns.push({ ...dataset.columns[ci]! });
  });
  plan.aggregates.forEach((spec, ai) => {
    const src = specIndexes[ai]! >= 0 ? dataset.columns[specIndexes[ai]!]! : undefined;
    const base: Column = {
      id: uid(),
      label: spec.label.trim() || spec.fn,
      type: 'number',
      visible: true,
      width: 140,
    };
    if (spec.fn === 'first' || spec.fn === 'last') {
      outputColumns.push({ ...src!, id: base.id, label: base.label, width: base.width });
    } else if (src?.type === 'currency' && NUMERIC_FNS.has(spec.fn)) {
      outputColumns.push({ ...base, type: 'currency', currencySymbol: src.currencySymbol ?? '€' });
    } else {
      outputColumns.push(base);
    }
  });
  const labels = normalizeColumnNames(outputColumns.map((c) => c.label));
  outputColumns.forEach((c, i) => {
    c.label = labels[i]!;
  });

  const aggregateCell = (spec: AggregateSpec, acc: Accumulator, outCol: Column): string => {
    switch (spec.fn) {
      case 'count':
        return String(acc.countRows);
      case 'countNonEmpty':
        return String(acc.nonEmpty);
      case 'distinctCount':
        return String(acc.distinct!.size);
      case 'first':
        return acc.first;
      case 'last':
        return acc.last;
      case 'sum':
        return acc.numericCount ? withCurrencyPrefix(plainNumber(acc.sum), outCol) : '';
      case 'average':
        return acc.numericCount ? withCurrencyPrefix(plainNumber(acc.sum / acc.numericCount), outCol) : '';
      case 'min':
        return acc.numericCount ? withCurrencyPrefix(plainNumber(acc.min), outCol) : '';
      case 'max':
        return acc.numericCount ? withCurrencyPrefix(plainNumber(acc.max), outCol) : '';
      case 'median': {
        if (!acc.values || acc.values.length === 0) return '';
        const sorted = [...acc.values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
        return withCurrencyPrefix(plainNumber(median), outCol);
      }
    }
  };

  const keyCount = keyIndexes.length;
  interface OutRow { cells: string[]; order: number; entry: GroupEntry }
  const outRows: OutRow[] = [...groups.values()].map((entry) => ({
    entry,
    order: entry.order,
    cells: [
      ...entry.keyValues,
      ...plan.aggregates.map((spec, ai) => aggregateCell(spec, entry.accs[ai]!, outputColumns[keyCount + ai]!)),
    ],
  }));

  if (sort.kind === 'groupKey') {
    const dirMul = sort.dir === 'asc' ? 1 : -1;
    outRows.sort((a, b) => {
      for (let k = 0; k < keyCount; k++) {
        const c = compareValues(a.cells[k]!, b.cells[k]!, dataset.columns[keyIndexes[k]!]!.type);
        if (c !== 0) {
          const ea = (a.cells[k] ?? '').trim() === '';
          const eb = (b.cells[k] ?? '').trim() === '';
          if (ea || eb) return ea && eb ? 0 : ea ? 1 : -1; // empties last regardless of direction
          return c * dirMul;
        }
      }
      return a.order - b.order;
    });
  } else if (sort.kind === 'aggregate') {
    const dirMul = sort.dir === 'asc' ? 1 : -1;
    const ci = keyCount + sort.index;
    const colType = outputColumns[ci]!.type;
    outRows.sort((a, b) => {
      const av = a.cells[ci] ?? '';
      const bv = b.cells[ci] ?? '';
      const ea = av.trim() === '';
      const eb = bv.trim() === '';
      if (ea || eb) {
        if (ea && eb) return a.order - b.order;
        return ea ? 1 : -1; // empties last regardless of direction
      }
      const c = compareValues(av, bv, colType);
      return c !== 0 ? c * dirMul : a.order - b.order;
    });
  }

  return {
    dataset: {
      id: uid(),
      name: plan.name?.trim() || 'Grouped',
      columns: outputColumns,
      rows: outRows.map((r) => r.cells),
    },
    stats: {
      inputRows: dataset.rows.length,
      outputRows: outRows.length,
      excludedEmptyKeyRows,
      skippedByAggregate,
    },
  };
}
