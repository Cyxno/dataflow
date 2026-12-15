/**
 * Unified format contracts (0.5.0 Fase 1) — see
 * docs/0.5.0-ARCHITECTURE-PLAN.md §3–§5.
 *
 * Every supported format plugs into the Workbook Model through one
 * ImportAdapter and one ExportAdapter. Adapters return the existing
 * `{ labels, dataRows }` grid shape plus optional provenance metadata;
 * `App.buildDataset` turns that into a Dataset exactly as CSV/XLSX do
 * today. No adapter may bypass the Workbook Model or invent its own
 * editor semantics.
 *
 * ## Registering a future adapter (e.g. TSV in Fase 2, JSON in Fase 3)
 *
 * 1. Implement `ImportAdapter` and/or `ExportAdapter` in
 *    `src/lib/formats/<format>-adapter.ts`. Inside `parse`/`build`,
 *    validate `options` at runtime (unknown shape → `FormatImportError`
 *    / `FormatExportError` with a plain-language message) and honour
 *    `hooks.signal` (throw `ImportCancelledError`/`ExportCancelledError`
 *    between chunks). Never use DOM-only APIs — unit tests run in Node.
 * 2. Register it in `registry.ts` (`registerImportAdapter` /
 *    `registerExportAdapter`). Duplicate ids throw, so double
 *    registration fails loudly in tests instead of silently winning.
 * 3. Extend `ExportOptions` below with the format's discriminated
 *    variant if not already present.
 * 4. Add contract tests against the shared expectations in
 *    `formats.test.ts` style: probe → parse → grid shape, cancellation,
 *    invalid input, and a build → parse-back round-trip.
 * 5. Format chunks should be loaded lazily (`await import(...)`) by the
 *    registry/UI once a format's bundle weight matters; CSV/XLSX are
 *    static because their engines are already in the main bundle.
 */
import type { ExcelExportOptions, XlsxProgress } from '../excel.js';
import type { Locale } from '../i18n.js';
import type { SmartDetectionSummary } from './smart-import.js';
import type { ColumnSourceKind, DataType, FormatId, SheetSourceMetadata } from '../types.js';
import type { Column } from '../types.js';

export type { FormatId, SheetSourceMetadata };

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

/** Parse/validation failure with a user-presentable message. */
export class FormatImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatImportError';
  }
}

/** Export failure (unsupported scope, invalid options, …). */
export class FormatExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatExportError';
  }
}

/** No adapter registered for a format (e.g. JSON before Fase 3). */
export class FormatNotRegisteredError extends Error {
  constructor(format: FormatId) {
    super(`No format adapter is registered for "${format}" yet.`);
    this.name = 'FormatNotRegisteredError';
  }
}

/** Import aborted via `AbortSignal` (raised between chunks, never mid-cell). */
export class ImportCancelledError extends Error {
  constructor() {
    super('Import cancelled.');
    this.name = 'ImportCancelledError';
  }
}

/** Re-thrown by `throwIfAborted` so every adapter cancels identically. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ImportCancelledError();
}

/* ------------------------------------------------------------------ */
/* Shared progress / hooks                                             */
/* ------------------------------------------------------------------ */

export interface ImportProgress {
  done: number;
  total: number;
  /** Human-readable current item (sheet/record name) when known. */
  label?: string | undefined;
}

export interface AdapterHooks {
  signal?: AbortSignal;
  onProgress?: (progress: ImportProgress) => void;
  onExportProgress?: (progress: XlsxProgress) => void;
  /** Non-fatal export findings (e.g. unflatten conflicts) as plain messages. */
  onWarning?: (message: string) => void;
}

/* ------------------------------------------------------------------ */
/* Import contract                                                     */
/* ------------------------------------------------------------------ */

/** Lightweight file identity handed to detectors and probes. */
export interface FormatFileInput {
  fileName: string;
  /** UI locale for localised probe errors/warnings (0.5.0 Fase 8). */
  locale?: Locale;
  mimeType?: string;
  /** Full file bytes (adapters may slice what they need). */
  bytes: ArrayBuffer;
  /** Head bytes for sniffing; defaults to the first 8 KB of `bytes`. */
  head?: Uint8Array;
}

/** One worksheet/record-source discovered by `probe` (no full parse yet). */
export interface ProbeSheet {
  name: string;
  /** Format-specific locator (e.g. XLSX worksheet XML target). */
  target?: string;
}

export interface ProbeResult {
  format: FormatId;
  displayName: string;
  sheets: ProbeSheet[];
  /** XML/JSON: candidate record element/path names for the wizard. */
  recordCandidates?: string[];
  /** XML (Fase 4): record counts per candidate path (same keys). */
  recordCandidateCounts?: Record<string, number>;
  warnings: string[];
}

export interface ImportSheetResult {
  name: string;
  labels: string[];
  /** Uniform-width string grid, aligned 1:1 with `labels`. */
  dataRows: string[][];
  /**
   * Per-column source descriptors aligned 1:1 with `labels` (0.5.0
   * Fase 3): escaped reconstruction path + kind, turned into
   * `Column.sourcePath`/`sourceKind` when the Dataset is built.
   */
  columnSources?: { path: string; kind: ColumnSourceKind }[];
  /**
   * Per-column source type hints aligned with `labels` (0.5.0 Fase 5,
   * ODS): when a column's source cells were uniformly typed, the hint
   * wins over text heuristics — a string cell "00123" must stay text.
   * `undefined` per column = auto-detect as before.
   */
  columnTypes?: (DataType | undefined)[];
  /** Import provenance (0.5.0 §5.3); absent = safe defaults at export. */
  source?: SheetSourceMetadata;
  /** Spreadsheet diagnostics, mirroring the existing XLSX counters. */
  stats?: {
    formulaCells?: number;
    formulaWithoutValue?: number;
    errorCells?: number;
    mergedCells?: number;
  };
  /**
   * Smart Import Detection summary (0.8.0): how this sheet/block was
   * interpreted (bounds, header row, confidence, sibling blocks).
   * Additive — absent for formats without grid detection (JSON/XML).
   */
  detection?: SmartDetectionSummary;
}

export interface ImportResult {
  format: FormatId;
  sheets: ImportSheetResult[];
  /** Plain-language, non-fatal findings (already localised by the adapter). */
  warnings: string[];
  /** Sheets that failed while others succeeded (import-all semantics). */
  failedSheets: { name: string; message: string }[];
  totalCells: number;
}

/**
 * Format-specific parse input. `text` serves text formats (CSV/TSV/
 * JSON/XML), `data`/`bytes` binary formats (XLSX/ODS). `options` is
 * validated by each adapter at runtime.
 */
export interface ParseInput {
  fileName: string;
  text?: string;
  bytes?: ArrayBuffer;
  data?: Uint8Array;
  options?: unknown;
}

export interface ImportAdapter {
  id: FormatId;
  /** i18n key for the format's display name. */
  labelKey: string;
  extensions: readonly string[];
  mimeTypes: readonly string[];
  /** Discover sheets/record candidates without a full parse. */
  probe(input: FormatFileInput): Promise<ProbeResult>;
  /** Full parse into the unified grid contract. */
  parse(input: ParseInput, hooks?: AdapterHooks): Promise<ImportResult>;
}

/* ------------------------------------------------------------------ */
/* Export contract                                                     */
/* ------------------------------------------------------------------ */

export interface ExportSheetInput {
  name: string;
  columns: Column[];
  rows: string[][];
  /** Worksheet provenance (0.5.0 Fase 3): lets exporters default
   *  null/empty handling from import metadata. Optional/additive. */
  source?: SheetSourceMetadata;
}

/** Per-format option variants. JSON/XML/TSV/ODS variants are typed now
 *  (Fase 1) and implemented in their own phases; CSV/XLSX are live. */
export type ExportOptions =
  | { format: 'csv'; delimiter?: string; includeHeader?: boolean; locale?: Locale }
  | { format: 'tsv'; includeHeader?: boolean; locale?: Locale }
  | { format: 'xlsx'; excel: ExcelExportOptions }
  | {
      format: 'json';
      pretty?: boolean;
      emptyAs?: 'omit' | 'null' | 'empty-string';
      multiSheet?: 'active' | 'keyed-object';
      flattenSeparator?: string;
      locale?: Locale;
    }
  | {
      format: 'xml';
      rootElement?: string;
      recordElement?: string;
      pretty?: boolean;
      flattenSeparator?: string;
      /** Empty cells: 'omit' the element/attribute, or write it empty. */
      emptyAs?: 'omit' | 'empty';
      locale?: Locale;
    }
  | { format: 'ods'; locale?: Locale };

export type ExportOptionsFor<F extends FormatId> = Extract<ExportOptions, { format: F }>;

export interface ExportAdapter {
  id: FormatId;
  fileExtension: string;
  mimeType: string;
  /** True only when one file can natively hold every given sheet. */
  supportsMultiSheet: boolean;
  build(
    sheets: ExportSheetInput[],
    options: ExportOptionsFor<FormatId>,
    hooks?: AdapterHooks,
  ): Promise<Blob>;
}
