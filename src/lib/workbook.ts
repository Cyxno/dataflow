/**
 * Workbook model operations (0.3 Phase A) — pure functions in the same
 * style as data-engine.ts: inputs are never mutated, results are new
 * objects (unchanged sheets/rows are shared by reference).
 *
 * A Workbook is an ordered list of Worksheets plus an activeSheetId.
 * Worksheet identity is its stable `id`; names are display labels that
 * must satisfy Excel's rules (≤31 chars, no []:*?/\ , unique
 * case-insensitively within the workbook).
 */
import type { Column, Dataset, SheetViewState, Workbook, Worksheet } from './types.js';
import { uid } from './types.js';

export const EXCEL_SHEET_NAME_MAX = 31;
const INVALID_SHEET_CHARS = /[\[\]:*?/\\]/g;

/**
 * Makes a string safe to use as a worksheet name: strips Excel's
 * forbidden characters, collapses whitespace, trims, truncates to 31
 * chars, and falls back to `fallback` when nothing usable remains.
 */
export function sanitizeSheetName(raw: string, fallback = 'Sheet'): string {
  let s = (raw ?? '').replace(INVALID_SHEET_CHARS, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '');
  if (s === '') s = fallback;
  if (s.length > EXCEL_SHEET_NAME_MAX) s = s.slice(0, EXCEL_SHEET_NAME_MAX).trim();
  return s === '' ? fallback : s;
}

/**
 * Returns a sanitized name that is unique (case-insensitive) among
 * `existing`, appending " (2)", " (3)", … as needed. When `exceptId`
 * is given, that sheet's own current name does not count as a clash
 * (rename-to-same-name case).
 */
export function uniqueSheetName(
  raw: string,
  existing: { id: string; name: string }[],
  exceptId?: string,
): string {
  const base = sanitizeSheetName(raw);
  const taken = new Set(
    existing.filter((s) => s.id !== exceptId).map((s) => s.name.toLowerCase()),
  );
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = base.slice(0, EXCEL_SHEET_NAME_MAX - suffix.length) + suffix;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export function createWorksheet(name: string, dataset: Dataset, existing: Worksheet[] = []): Worksheet {
  return {
    id: uid(),
    name: uniqueSheetName(name, existing),
    dataset,
    frozenColumnIds: [],
  };
}

/**
 * Effective frozen prefix (Phase G): walks the VISIBLE columns in
 * order and collects ids while they are in `frozenIds`, stopping at
 * the first visible non-frozen column. Hidden frozen columns don't
 * break the prefix (not rendered); unknown ids are ignored. This
 * guarantees "contiguous prefix from the first visible data column"
 * regardless of reorder/hide/delete history.
 */
export function effectiveFrozenIds(columns: Column[], frozenIds: string[]): string[] {
  const set = new Set(frozenIds);
  const out: string[] = [];
  for (const col of columns) {
    if (!col.visible) continue;
    if (!set.has(col.id)) break;
    out.push(col.id);
  }
  return out;
}

/** Freezes every visible column up to and including `targetId`. No-op (returns input) when target is not visible. */
export function freezeThroughColumn(
  columns: Column[],
  frozenIds: string[],
  targetId: string,
): string[] {
  const visible = columns.filter((c) => c.visible);
  const idx = visible.findIndex((c) => c.id === targetId);
  if (idx < 0) return frozenIds;
  return visible.slice(0, idx + 1).map((c) => c.id);
}

/** Returns a copy of the workbook with one sheet's frozen-column config replaced. */
export function setWorksheetFrozenColumnIds(
  workbook: Workbook,
  sheetId: string,
  ids: string[],
): Workbook {
  return {
    ...workbook,
    sheets: workbook.sheets.map((s) =>
      s.id === sheetId ? { ...s, frozenColumnIds: [...ids] } : s,
    ),
  };
}

/** Wraps a single dataset as a 1-sheet workbook (CSV import path). */
export function workbookFromDataset(
  name: string,
  dataset: Dataset,
  sheetName?: string,
): Workbook {
  const now = Date.now();
  const sheet: Worksheet = {
    id: uid(),
    name: uniqueSheetName(sheetName ?? name, []),
    dataset,
    frozenColumnIds: [],
  };
  return {
    id: uid(),
    name,
    sheets: [sheet],
    activeSheetId: sheet.id,
    createdAt: now,
    updatedAt: now,
  };
}

export function createWorkbook(name: string, sheets: Worksheet[]): Workbook {
  const now = Date.now();
  return {
    id: uid(),
    name,
    sheets,
    activeSheetId: sheets[0]?.id ?? '',
    createdAt: now,
    updatedAt: now,
  };
}

export function activeSheet(workbook: Workbook): Worksheet | undefined {
  return workbook.sheets.find((s) => s.id === workbook.activeSheetId) ?? workbook.sheets[0];
}

export function sheetById(workbook: Workbook, id: string): Worksheet | undefined {
  return workbook.sheets.find((s) => s.id === id);
}

export function addWorksheet(workbook: Workbook, sheet: Worksheet): Workbook {
  return {
    ...workbook,
    sheets: [...workbook.sheets, { ...sheet, name: uniqueSheetName(sheet.name, workbook.sheets) }],
    updatedAt: Date.now(),
  };
}

export function removeWorksheet(workbook: Workbook, id: string): Workbook {
  const sheets = workbook.sheets.filter((s) => s.id !== id);
  if (sheets.length === 0) return workbook; // never empty a workbook via this path
  return {
    ...workbook,
    sheets,
    activeSheetId: workbook.activeSheetId === id ? sheets[0]!.id : workbook.activeSheetId,
    updatedAt: Date.now(),
  };
}

export function renameWorksheet(workbook: Workbook, id: string, name: string): Workbook {
  return {
    ...workbook,
    sheets: workbook.sheets.map((s) =>
      s.id === id ? { ...s, name: uniqueSheetName(name, workbook.sheets, id) } : s,
    ),
    updatedAt: Date.now(),
  };
}

export function moveWorksheet(workbook: Workbook, id: string, toIndex: number): Workbook {
  const from = workbook.sheets.findIndex((s) => s.id === id);
  if (from < 0) return workbook;
  const target = Math.max(0, Math.min(workbook.sheets.length - 1, toIndex));
  const sheets = [...workbook.sheets];
  const [moved] = sheets.splice(from, 1);
  sheets.splice(target, 0, moved!);
  return { ...workbook, sheets, updatedAt: Date.now() };
}

/** Replaces one sheet's dataset (editor edits), keeping its id/name and all other sheets by reference. */
export function replaceSheetDataset(workbook: Workbook, sheetId: string, dataset: Dataset): Workbook {
  return {
    ...workbook,
    sheets: workbook.sheets.map((s) => (s.id === sheetId ? { ...s, dataset } : s)),
    updatedAt: Date.now(),
  };
}

/** Total cell count across all sheets (storage cap + warnings). */
export function workbookCellCount(workbook: Workbook): number {
  return workbook.sheets.reduce(
    (sum, s) => sum + s.dataset.rows.length * Math.max(1, s.dataset.columns.length),
    0,
  );
}

export function workbookRowCount(workbook: Workbook): number {
  return workbook.sheets.reduce((sum, s) => sum + s.dataset.rows.length, 0);
}

/**
 * Builds worksheets from parsed datasets, sanitizing and de-duplicating
 * names against each other (invalid/duplicate Excel names from imports
 * become valid unique sheet names). Datasets are referenced, not copied.
 */
export function worksheetsFromDatasets(entries: { name: string; dataset: Dataset }[]): Worksheet[] {
  const sheets: Worksheet[] = [];
  for (const entry of entries) {
    sheets.push({
      id: uid(),
      name: uniqueSheetName(entry.name, sheets),
      dataset: entry.dataset,
      frozenColumnIds: [],
    });
  }
  return sheets;
}

/**
 * Appends worksheets built from datasets to an existing workbook
 * (e.g. “add sheet from file”), activating the first appended sheet.
 * Names are sanitized against the workbook's existing sheets.
 */
export function appendDatasetsToWorkbook(
  workbook: Workbook,
  entries: { name: string; dataset: Dataset }[],
): Workbook {
  const added: Worksheet[] = [];
  const taken = [...workbook.sheets];
  for (const entry of entries) {
    const sheet: Worksheet = {
      id: uid(),
      name: uniqueSheetName(entry.name, taken),
      dataset: entry.dataset,
      frozenColumnIds: [],
    };
    taken.push(sheet);
    added.push(sheet);
  }
  if (added.length === 0) return workbook;
  return {
    ...workbook,
    sheets: [...workbook.sheets, ...added],
    activeSheetId: added[0]!.id,
    updatedAt: Date.now(),
  };
}

/**
 * Unique label for a duplicated column: "Name copy", "Name copy 2", …
 * (case-insensitive against existing labels).
 */
export function uniqueCopyLabel(existingLabels: string[], baseLabel: string): string {
  const taken = new Set(existingLabels.map((l) => l.toLowerCase()));
  const first = `${baseLabel} copy`;
  if (!taken.has(first.toLowerCase())) return first;
  for (let n = 2; ; n++) {
    const candidate = `${baseLabel} copy ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export function createSheetViewState(): SheetViewState {
  return { search: '', filters: [], sorts: [], history: [], redoStack: [], scrollRowIndex: 0 };
}

/* ------------------------------------------------------------------ */
/* Undo/redo snapshot stacks (Phase B)                                 */
/*                                                                     */
/* Snapshots are JSON strings of { columns, rows } (the 0.2 format).  */
/* Both stacks share one character budget: a 500k-row snapshot is     */
/* ~42 MB of JSON, so uncapped stacks could retain gigabytes. The    */
/* budget drops OLDEST history entries first, then oldest redo       */
/* entries (furthest future), always keeping the newest undo point.  */
/* ------------------------------------------------------------------ */

export const HISTORY_CHAR_BUDGET = 64_000_000;
export const HISTORY_MAX_ENTRIES = 30;

function trimStacks(
  history: string[],
  redoStack: string[],
): { history: string[]; redoStack: string[] } {
  let h = history;
  let r = redoStack;
  let total = h.reduce((s, x) => s + x.length, 0) + r.reduce((s, x) => s + x.length, 0);
  while (h.length > 1 && total > HISTORY_CHAR_BUDGET) {
    total -= h[0]!.length;
    h = h.slice(1);
  }
  while (r.length > 1 && total > HISTORY_CHAR_BUDGET) {
    total -= r[0]!.length;
    r = r.slice(1);
  }
  return { history: h, redoStack: r };
}

/** Records a new change: pushes the pre-change snapshot and clears redo (a new edit invalidates the forward history). */
export function pushHistorySnapshot(
  history: string[],
  redoStack: string[],
  snapshot: string,
): { history: string[]; redoStack: string[] } {
  void redoStack; // cleared by definition
  const next = [...history.slice(-(HISTORY_MAX_ENTRIES - 1)), snapshot];
  return trimStacks(next, []);
}

/** One undo step: pops the newest history snapshot and pushes the current state onto redo. */
export function undoSnapshotStep(
  history: string[],
  redoStack: string[],
  currentSnapshot: string,
): { history: string[]; redoStack: string[]; restored: string | null } {
  if (history.length === 0) return { history, redoStack, restored: null };
  const restored = history[history.length - 1]!;
  const trimmed = trimStacks(history.slice(0, -1), [...redoStack, currentSnapshot]);
  return { ...trimmed, restored };
}

/** One redo step (mirror of undo): pops the newest redo snapshot and pushes current state onto history. */
export function redoSnapshotStep(
  history: string[],
  redoStack: string[],
  currentSnapshot: string,
): { history: string[]; redoStack: string[]; restored: string | null } {
  if (redoStack.length === 0) return { history, redoStack, restored: null };
  const restored = redoStack[redoStack.length - 1]!;
  const trimmed = trimStacks([...history, currentSnapshot], redoStack.slice(0, -1));
  return { ...trimmed, restored };
}
