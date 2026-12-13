/**
 * Flatten/unflatten engine (0.5.0 Fase 3) — pure and iterative.
 *
 * Converts one nested record (JSON object, later XML element) into a
 * flat list of path → cell entries, and back. Design invariants:
 *
 *  - NO row multiplication: arrays never explode into records. They are
 *    kept as compact JSON strings (default), expanded by index in
 *    'expand-safe' mode, or handed to the caller as separate collections
 *    in 'separate-sheet' mode.
 *  - Lossless paths: separator characters and backslashes inside a key
 *    are backslash-escaped in segments, so {"a.b":1} and {a:{b:2}}
 *    flatten to DIFFERENT paths ('a\\.b' vs 'a.b' with '.' separator)
 *    and unflatten splits only on unescaped separators.
 *  - Depth-bounded: containers deeper than `maxDepth` become JSON
 *    strings (counted in `truncatedPaths`) instead of recursing forever.
 *  - Prototype-safe: unflatten builds through Maps and
 *    `Object.fromEntries`, so '__proto__'/'constructor'/'prototype'
 *    keys become plain own properties, never pollution.
 */

export type ArrayHandling = 'json-string' | 'expand-safe' | 'separate-sheet';

export interface FlattenOptions {
  /** Path separator (single character; default '.'). */
  separator?: string;
  /** Nesting levels to descend (root record keys are level 1). Default 16. */
  maxDepth?: number;
  /** How arrays are represented. Default 'json-string'. */
  arrayHandling?: ArrayHandling;
}

export interface FlattenEntry {
  /** Escape-safe joined path (see module header). */
  path: string;
  segments: string[];
  /** Grid text: scalars verbatim-ish, containers as compact JSON. */
  text: string;
  kind: 'value' | 'json';
  /** Source value was JSON null (grid text is ''). */
  isNull: boolean;
}

export interface SeparateArray {
  segments: string[];
  path: string;
  items: unknown[];
}

export interface FlattenResult {
  entries: FlattenEntry[];
  separateArrays: SeparateArray[];
  /** Containers replaced by JSON strings because of maxDepth. */
  truncatedPaths: number;
}

export const DEFAULT_MAX_DEPTH = 16;
export const HARD_MAX_DEPTH = 64;

function escapeSegment(segment: string, separator: string): string {
  let out = '';
  for (const ch of segment) {
    if (ch === '\\' || ch === separator) out += '\\';
    out += ch;
  }
  return out;
}

export function joinPath(segments: readonly string[], separator = '.'): string {
  return segments.map((s) => escapeSegment(s, separator)).join(separator);
}

/** Splits an escaped path back into raw segments (inverse of joinPath). */
export function splitPath(path: string, separator = '.'): string[] {
  if (path === '') return [];
  const segments: string[] = [];
  let current = '';
  for (let i = 0; i < path.length; i++) {
    const ch = path[i]!;
    if (ch === '\\' && i + 1 < path.length) {
      current += path[++i];
    } else if (ch === separator) {
      segments.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  segments.push(current);
  return segments;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function scalarText(v: unknown): { text: string; isNull: boolean } {
  if (v === null) return { text: '', isNull: true };
  if (typeof v === 'string') return { text: v, isNull: false };
  if (typeof v === 'number' || typeof v === 'boolean') return { text: String(v), isNull: false };
  return { text: '', isNull: false };
}

function jsonText(v: unknown): string {
  try {
    return JSON.stringify(v) ?? '';
  } catch {
    // Cyclic structures cannot come from JSON.parse, but programmatic
    // callers might pass them — never throw out of the flattener.
    return '';
  }
}

interface StackItem {
  value: unknown;
  segments: string[];
  depth: number;
}

/**
 * Flattens one record object. Non-object top-level values are treated
 * by the caller (see json-adapter record normalisation); a non-object
 * here yields a single 'value' entry so the function stays total.
 */
export function flattenRecord(
  record: unknown,
  options: FlattenOptions = {},
): FlattenResult {
  const separator = options.separator ?? '.';
  const maxDepth = Math.min(
    HARD_MAX_DEPTH,
    Math.max(0, Math.floor(options.maxDepth ?? DEFAULT_MAX_DEPTH)),
  );
  const arrayHandling: ArrayHandling = options.arrayHandling ?? 'json-string';

  const entries: FlattenEntry[] = [];
  const separateArrays: SeparateArray[] = [];
  let truncatedPaths = 0;

  const pushJson = (segments: string[], value: unknown) => {
    entries.push({
      path: joinPath(segments, separator),
      segments,
      text: jsonText(value),
      kind: 'json',
      isNull: false,
    });
  };

  if (!isPlainObject(record) && !Array.isArray(record)) {
    const { text, isNull } = scalarText(record);
    entries.push({
      path: 'value',
      segments: ['value'],
      text,
      kind: 'value',
      isNull,
    });
    return { entries, separateArrays, truncatedPaths };
  }

  const stack: StackItem[] = [{ value: record, segments: [], depth: 0 }];
  while (stack.length > 0) {
    const item = stack.pop()!;
    const { value, segments, depth } = item;

    if (Array.isArray(value)) {
      if (value.length === 0) {
        pushJson(segments, value);
        continue;
      }
      if (arrayHandling === 'separate-sheet' && segments.length > 0) {
        separateArrays.push({
          segments,
          path: joinPath(segments, separator),
          items: value,
        });
        continue;
      }
      if (arrayHandling === 'expand-safe') {
        if (depth >= maxDepth) {
          truncatedPaths++;
          pushJson(segments, value);
          continue;
        }
        // Push reversed so index order is preserved in output.
        for (let i = value.length - 1; i >= 0; i--) {
          stack.push({ value: value[i], segments: [...segments, String(i)], depth: depth + 1 });
        }
        continue;
      }
      // 'json-string' (and separate-sheet at the root): keep verbatim.
      pushJson(segments, value);
      continue;
    }

    if (isPlainObject(value)) {
      const keys = Object.keys(value);
      if (segments.length > 0 && depth >= maxDepth) {
        truncatedPaths++;
        pushJson(segments, value);
        continue;
      }
      if (keys.length === 0 && segments.length > 0) {
        pushJson(segments, value);
        continue;
      }
      for (let i = keys.length - 1; i >= 0; i--) {
        const key = keys[i]!;
        stack.push({ value: value[key], segments: [...segments, key], depth: depth + 1 });
      }
      continue;
    }

    const { text, isNull } = scalarText(value);
    const rawSegs = segments.length > 0 ? segments : ['value'];
    entries.push({
      path: joinPath(rawSegs, separator),
      segments: rawSegs,
      text,
      kind: 'value',
      isNull,
    });
  }

  return { entries, separateArrays, truncatedPaths };
}

export interface GridColumn {
  path: string;
  segments: string[];
  entryKind: 'value' | 'json';
}

/**
 * Flattens many records into one aligned string grid (shared by the
 * XML adapter; the JSON adapter keeps its separate-sheet-aware
 * builder). Columns appear in first-seen order; missing paths are
 * empty cells. Throws RangeError when `maxColumns` would be exceeded
 * so callers can map it to their typed error.
 */
export function flattenRecordsToGrid(
  records: readonly unknown[],
  options: FlattenOptions & { maxColumns?: number } = {},
): { columns: GridColumn[]; rows: string[][]; truncatedPaths: number } {
  const maxColumns = options.maxColumns ?? 512;
  const columns: GridColumn[] = [];
  const columnIndex = new Map<string, number>();
  const rows: string[][] = [];
  let truncatedPaths = 0;

  for (const record of records) {
    const flat = flattenRecord(record, options);
    truncatedPaths += flat.truncatedPaths;
    const row = new Array<string>(columns.length).fill('');
    for (const entry of flat.entries) {
      let idx = columnIndex.get(entry.path);
      if (idx === undefined) {
        if (columns.length >= maxColumns) {
          throw new RangeError(`column-limit-${maxColumns}`);
        }
        idx = columns.length;
        columnIndex.set(entry.path, idx);
        columns.push({ path: entry.path, segments: entry.segments, entryKind: entry.kind });
        for (const r of rows) while (r.length <= idx) r.push('');
      }
      while (row.length <= idx) row.push('');
      row[idx] = entry.text;
    }
    rows.push(row);
  }
  for (const row of rows) while (row.length < columns.length) row.push('');
  return { columns, rows, truncatedPaths };
}

/* ------------------------------------------------------------------ */
/* Unflatten                                                           */
/* ------------------------------------------------------------------ */

type Tree = Map<string, Tree | { leaf: unknown }>;

function isLeaf(node: Tree | { leaf: unknown }): node is { leaf: unknown } {
  return !(node instanceof Map);
}

/**
 * Rebuilds a nested record from path/value pairs. Conflicts (a path
 * used as both leaf and parent, or assigned twice) keep the FIRST
 * value in entry order; the losing entry indexes are returned in
 * `conflictedEntries` so callers can fall back to flat keys for
 * exactly those columns without disturbing the winner.
 */
export function unflattenEntries(
  entries: readonly { segments: readonly string[]; value: unknown }[],
  separator = '.',
): { value: Record<string, unknown>; conflicts: string[]; conflictedEntries: number[] } {
  const root: Tree = new Map();
  const conflicts: string[] = [];
  const conflictSet = new Set<string>();
  const conflictedEntries: number[] = [];

  const markConflict = (segments: readonly string[]) => {
    const p = joinPath(segments, separator);
    if (!conflictSet.has(p)) {
      conflictSet.add(p);
      conflicts.push(p);
    }
  };

  for (let entryIndex = 0; entryIndex < entries.length; entryIndex++) {
    const entry = entries[entryIndex]!;
    const segs = entry.segments;
    if (segs.length === 0) continue;
    let node: Tree = root;
    let conflicted = false;
    for (let i = 0; i < segs.length - 1; i++) {
      const seg = segs[i]!;
      const child = node.get(seg);
      if (child === undefined) {
        const created: Tree = new Map();
        node.set(seg, created);
        node = created;
      } else if (isLeaf(child)) {
        markConflict(segs.slice(0, i + 1));
        conflicted = true;
        break;
      } else {
        node = child;
      }
    }
    if (conflicted) {
      conflictedEntries.push(entryIndex);
      continue;
    }
    const last = segs[segs.length - 1]!;
    const existing = node.get(last);
    if (existing !== undefined) {
      // Leaf over leaf, or leaf over an existing subtree: first wins.
      markConflict(segs);
      conflictedEntries.push(entryIndex);
      continue;
    }
    node.set(last, { leaf: entry.value });
  }

  const build = (tree: Tree): Record<string, unknown> => {
    const pairs: [string, unknown][] = [];
    for (const [key, node] of tree) {
      pairs.push([key, isLeaf(node) ? node.leaf : build(node)]);
    }
    // fromEntries defines own properties (no __proto__ setters run).
    return Object.fromEntries(pairs);
  };

  return { value: build(root), conflicts, conflictedEntries };
}
