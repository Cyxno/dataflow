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
