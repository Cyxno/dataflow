/** Core data model — intentionally UI/framework independent. */

export type DataType = 'text' | 'number' | 'currency' | 'date' | 'boolean';

/**
 * Supported source/export formats (0.5.0 Fase 1). The adapter contracts
 * live in `src/lib/formats/types.ts`; this union lives here because the
 * core model references it (worksheet provenance below) without creating
 * a circular import.
 */
export type FormatId = 'csv' | 'tsv' | 'xlsx' | 'json' | 'xml' | 'ods';

/**
 * How a column's grid value relates to its source structure (0.5.0 §5.3
 * of docs/0.5.0-ARCHITECTURE-PLAN.md). Optional and additive: columns
 * without it behave exactly as in 0.4.0.
 */
export type ColumnSourceKind = 'value' | 'attribute' | 'text' | 'json';

/**
 * Import provenance for one worksheet (0.5.0 Fase 1). Records where the
 * data came from and the structural choices made at import time so
 * exporters can reconstruct source structure (JSON nesting, XML
 * attributes/namespaces) instead of guessing. Immutable during an edit
 * session: NOT part of undo snapshots (which cover {columns, rows}).
 * All fields beyond `format` are format-specific and optional.
 */
export interface SheetSourceMetadata {
  format: FormatId;
  /** JSON: path to the records array within the root value ('' = root). */
  rootPath?: string;
  /** JSON/XML flatten separator (default '.'). */
  flattenSeparator?: string;
  /** How nested arrays were represented in cells. */
  arrayHandling?: 'json-string' | 'expand-safe' | 'separate-sheet';
  /** XML: document root element name. */
  rootElement?: string;
  /** XML: element treated as one record/row. */
  recordElement?: string;
  /** XML: namespace declarations seen on the record path (prefix '' allowed). */
  namespaces?: { prefix: string; uri: string }[];
  /** XML attribute column prefix (default '@'). */
  attributePrefix?: string;
  /** Spreadsheet imports: formula cells seen (values imported, formulas not kept). */
  formulaCells?: number;
  /** Formula cells without a cached value (imported empty). */
  formulaWithoutValue?: number;
  /** Spreadsheet imports: merged-cell ranges flattened into the grid. */
  mergedCells?: number;
  /** JSON imports (0.5.0 Fase 3): at least one source value was null. */
  nullsPresent?: boolean;
  /**
   * JSON imports: the root was an array of primitives, imported as a
   * single `value` column. Exporters may reconstruct the primitive
   * array when this is set and the sheet has exactly that column.
   */
  primitiveArray?: boolean;
  /**
   * API imports (0.6.0, ADR-0001): origin of the endpoint the data was
   * fetched from (scheme+host+port only — never path, query or secrets).
   * `format` stays `'json'` for API sheets so JSON export round-trips.
   */
  apiOrigin?: string;
  /** API imports: epoch ms when the data was fetched. */
  apiFetchedAt?: number;
  /**
   * API imports: id of the saved connection this sheet was fetched
   * from (a reference only — never configuration or credentials).
   */
  apiConnectionId?: string;
  /**
   * API imports: hash of the grid as imported (ADR-0005 refresh
   * edit-detection). Mismatch on refresh ⇒ the sheet was edited since
   * import. 8-char lowercase hex (FNV-1a, see api/provenance.ts).
   */
  apiGridHash?: string;
}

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
  /**
   * Reconstruction path in the source structure (0.5.0): e.g.
   * `address.city` (JSON/XML flattening) or `@id` (XML attribute).
   * Used by JSON/XML exporters to unflatten; ignored by grid formats.
   * Rides along in undo snapshots because snapshots cover `columns`.
   */
  sourcePath?: string;
  /** See `ColumnSourceKind`. Absent = plain cell value. */
  sourceKind?: ColumnSourceKind;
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
  /**
   * Import provenance (0.5.0 Fase 1, additive/optional): absent on
   * workbooks created before 0.5.0 and on manually built sheets.
   * Exporters treat absent metadata with safe defaults.
   */
  source?: SheetSourceMetadata;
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
