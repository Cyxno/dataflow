/**
 * Web Worker entry for Export Engine 2.0.
 * Receives a JSON payload ({ sheets, options } for workbooks, or the
 * legacy single-sheet { columns, rows, options }), generates chunks
 * with yields so progress messages flush, and posts the finished file
 * back as a transferable ArrayBuffer.
 */
import { generateXlsxWorkbook, type XlsxSheetExport, type XlsxWriteOptions } from './xlsx-writer.js';
import type { Column } from './types.js';

interface WorkerRequest {
  /** JSON-encoded payload — see excel.ts for why not structured clone. */
  payload: string;
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

ctx.onmessage = async (ev) => {
  try {
    const data = JSON.parse(ev.data.payload) as {
      columns?: Column[];
      rows?: string[][];
      sheets?: XlsxSheetExport[];
      options: XlsxWriteOptions;
    };
    const sheets: XlsxSheetExport[] =
      data.sheets && data.sheets.length > 0
        ? data.sheets
        : [{ name: data.options.sheetName, columns: data.columns ?? [], rows: data.rows ?? [] }];
    const bytes = await generateXlsxWorkbook(sheets, data.options, {
      yieldLoop: true,
      onProgress: (p) => ctx.postMessage({ type: 'progress', ...p }),
    });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    ctx.postMessage({ type: 'done', buffer }, [buffer]);
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : 'Workbook generation failed.',
    });
  }
};
