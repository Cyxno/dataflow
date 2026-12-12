/** Core data model — intentionally UI/framework independent. */

export type DataType = 'text' | 'number' | 'currency' | 'date' | 'boolean';

export interface Column {
  id: string;
  label: string;
  type: DataType;
  visible: boolean;
  /** Pixel width in the editor table. */
  width: number;
  /** Currency symbol detected for currency columns (e.g. €, $, £). */
  currencySymbol?: string;
  /** True when a number column was detected from %-suffixed values. */
  percent?: boolean;
  /** Explicit Excel number-format code override (export templates). */
  formatCode?: string;
}

export interface Dataset {
  id: string;
  name: string;
  columns: Column[];
  /** Raw cell strings, each row aligned 1:1 with `columns`. */
  rows: string[][];
}

export type FilterOp =
  | 'contains'
  | 'equals'
  | 'notContains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'before'
  | 'after'
  | 'empty'
  | 'notEmpty';

export interface ColumnFilter {
  columnId: string;
  op: FilterOp;
  value: string;
}

export interface SortSpec {
  columnId: string;
  dir: 'asc' | 'desc';
}

export interface ViewOptions {
  filters: ColumnFilter[];
  sorts: SortSpec[];
  /** Global search text (matched across visible columns). */
  search: string;
}

/**
 * One worksheet inside a Workbook. The `dataset` keeps the exact 0.2.x
 * shape; worksheet identity is the stable `id` — never the name or the
 * position — so renames/reorders cannot break references.
 */
export interface Worksheet {
  id: string;
  /** Excel-safe display name (≤31 chars, unique within the workbook). */
  name: string;
  dataset: Dataset;
  /**
   * Frozen column ids (Phase G): the prefix of visible columns pinned
   * during horizontal scroll. Worksheet-level view config persisted
   * with the workbook — NOT part of the dataset itself.
   */
  frozenColumnIds: string[];
}

/**
 * A workbook: one or more worksheets plus the active sheet.
 * CSV imports create a 1-sheet workbook; XLSX imports may create many
 * (Phase B). The 0.2 single-dataset workflows operate on sheet 0.
 */
export interface Workbook {
  id: string;
  name: string;
  sheets: Worksheet[];
  activeSheetId: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Per-sheet editor view state, extracted from the Editor component in
 * Phase A (0.3) so sheets can retain their own search/filter/sort and
 * undo history independently. History snapshots are JSON strings of
 * `{ columns, rows }`, exactly as the 0.2 Editor stored them.
 */
export interface SheetViewState {
  search: string;
  filters: ColumnFilter[];
  sorts: SortSpec[];
  /** Undo snapshot stack (per sheet — never shared across sheets). */
  history: string[];
  /** Redo snapshot stack: futures captured by undo, cleared by any new change. */
  redoStack: string[];
  /** First visible row index in the current view (scroll restore). */
  scrollRowIndex: number;
}

export interface DatasetStats {
  totalRows: number;
  totalColumns: number;
  emptyCells: number;
  duplicateRows: number;
  emptyRows: number;
  emptyColumns: string[];
  typeCounts: Record<DataType, number>;
}

export const DATA_TYPE_LABELS: Record<DataType, string> = {
  text: 'Text',
  number: 'Number',
  currency: 'Currency',
  date: 'Date',
  boolean: 'Yes / No',
};

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
