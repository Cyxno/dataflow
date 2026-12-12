/**
 * XLSX export facade (Export Engine 2.0).
 *
 * Generation runs in a Web Worker (see xlsx-writer.ts for why the engine
 * is hand-rolled instead of ExcelJS) so the UI stays responsive, with
 * progress reporting and cancellation. Falls back to chunked
 * main-thread generation when Workers are unavailable.
 *
 * The public API (buildXlsxBlob / buildXlsxBuffer / downloadBlob) is
 * unchanged from 0.1.x so callers and tests keep working.
 */
import {
  generateXlsx,
  generateXlsxWorkbook,
  DEFAULT_WRITE_OPTIONS,
  type XlsxProgress,
  type XlsxSheetExport,
  type XlsxWriteOptions,
} from './xlsx-writer.js';
import type { Column } from './types.js';

export type ExcelExportOptions = XlsxWriteOptions;
export type { XlsxProgress, XlsxSheetExport };

export const DEFAULT_EXCEL_OPTIONS: ExcelExportOptions = { ...DEFAULT_WRITE_OPTIONS };

export type ExportSize = 'normal' | 'large' | 'huge';

/** Workbook variant: totals rows/cells across sheets. */
export function exportSizeForSheets(sheets: { rows: number; columns: number }[]): ExportSize {
  const rows = sheets.reduce((sum, s) => sum + s.rows, 0);
  const cells = sheets.reduce((sum, s) => sum + s.rows * Math.max(1, s.columns), 0);
  if (rows >= 250_000 || cells >= 2_000_000) return 'huge';
  if (rows >= 100_000 || cells >= 500_000) return 'large';
  return 'normal';
}

/** Size classification used for memory warnings in the export dialog. */
export function exportSize(rowCount: number, columnCount: number): ExportSize {
  const cells = rowCount * Math.max(1, columnCount);
  if (rowCount >= 250_000 || cells >= 2_000_000) return 'huge';
  if (rowCount >= 100_000 || cells >= 500_000) return 'large';
  return 'normal';
}

export class ExportCancelledError extends Error {
  constructor() {
    super('Export cancelled.');
    this.name = 'ExportCancelledError';
  }
}

let activeWorker: Worker | null = null;
let activeReject: ((err: Error) => void) | null = null;

/** Terminates the in-flight workbook worker, if any (cancels the export). */
export function cancelXlsxExport(): void {
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
  }
  if (activeReject) {
    const reject = activeReject;
    activeReject = null;
    reject(new ExportCancelledError());
  }
}

function buildViaWorker(
  payload: unknown,
  onProgress?: (p: XlsxProgress) => void,
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./excel-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      reject(new Error('Worker unavailable'));
      return;
    }
    activeWorker = worker;
    activeReject = reject;
    const cleanup = () => {
      worker.terminate();
      if (activeWorker === worker) activeWorker = null;
      if (activeReject === reject) activeReject = null;
    };
    worker.onmessage = (ev: MessageEvent) => {
      const data = ev.data as
        | {
            type: 'progress';
            rowsDone: number;
            totalRows: number;
            sheetIndex?: number | undefined;
            sheetName?: string | undefined;
            totalSheets?: number | undefined;
          }
        | { type: 'done'; buffer: ArrayBuffer }
        | { type: 'error'; message: string };
      if (data.type === 'progress') {
        onProgress?.({
          rowsDone: data.rowsDone,
          totalRows: data.totalRows,
          sheetIndex: data.sheetIndex,
          sheetName: data.sheetName,
          totalSheets: data.totalSheets,
        });
      } else if (data.type === 'done') {
        cleanup();
        resolve(
          new Blob([data.buffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
        );
      } else {
        cleanup();
        reject(new Error(data.message));
      }
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error('Workbook worker failed'));
    };
    // NB: rows/columns may be Svelte $state proxies, which are NOT
    // structured-cloneable (postMessage throws DataCloneError).
    // Send a JSON string instead; the worker parses it off-thread.
    worker.postMessage({ payload: JSON.stringify(payload) });
  });
}

/**
 * Builds an .xlsx Blob. Uses a Web Worker when available (with progress
 * + cancellation via {@link cancelXlsxExport}); otherwise generates on
 * the main thread in chunks so the UI remains responsive.
 */
export async function buildXlsxBlob(
  columns: Column[],
  rows: string[][],
  options: ExcelExportOptions = DEFAULT_EXCEL_OPTIONS,
  onProgress?: (p: XlsxProgress) => void,
): Promise<Blob> {
  return buildXlsxWorkbookBlob(
    [{ name: options.sheetName || 'SheetSlicer data', columns, rows }],
    options,
    onProgress,
  );
}

/**
 * Builds a multi-sheet .xlsx Blob (Phase C). Same worker/progress/
 * cancellation/fallback behaviour as the single-sheet path.
 */
export async function buildXlsxWorkbookBlob(
  sheets: XlsxSheetExport[],
  options: ExcelExportOptions = DEFAULT_EXCEL_OPTIONS,
  onProgress?: (p: XlsxProgress) => void,
): Promise<Blob> {
  if (typeof Worker !== 'undefined' && typeof document !== 'undefined') {
    try {
      return await buildViaWorker({ sheets, options }, onProgress);
    } catch (err) {
      if (err instanceof ExportCancelledError) throw err;
      // fall through to main-thread generation
    }
  }
  const bytes = await generateXlsxWorkbook(sheets, options, { onProgress, yieldLoop: true });
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** Buffer-based variant used by tests (no DOM, no Worker). */
export async function buildXlsxBuffer(
  columns: Column[],
  rows: string[][],
  options: ExcelExportOptions = DEFAULT_EXCEL_OPTIONS,
): Promise<ArrayBuffer> {
  const bytes = await generateXlsx(columns, rows, options);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Multi-sheet buffer variant used by tests. */
export async function buildXlsxWorkbookBuffer(
  sheets: XlsxSheetExport[],
  options: ExcelExportOptions = DEFAULT_EXCEL_OPTIONS,
): Promise<ArrayBuffer> {
  const bytes = await generateXlsxWorkbook(sheets, options);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
