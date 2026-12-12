/**
 * Web Worker entry for Export Engine 2.0.
 * Receives { columns, rows, options }, streams ({ generate chunks with
 * yields so progress messages flush) and posts the finished file back
 * as a transferable ArrayBuffer.
 */
import { generateXlsx, type XlsxWriteOptions } from './xlsx-writer.js';
import type { Column } from './types.js';

interface WorkerRequest {
  columns: Column[];
  rows: string[][];
  options: XlsxWriteOptions;
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

ctx.onmessage = async (ev) => {
  const { columns, rows, options } = ev.data;
  try {
    const bytes = await generateXlsx(columns, rows, options, {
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
