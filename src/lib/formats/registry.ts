/**
 * Adapter registry (0.5.0 Fase 1).
 *
 * CSV, TSV and XLSX are registered by default. Future formats
 * (JSON Fase 3, XML Fase 4, ODS Fase 5) register here in their own
 * phases — detection (detect.ts) already knows their ids, so the
 * wizard can show ranked candidates before an adapter exists and
 * `getImportAdapter`/`getExportAdapter` fail with
 * `FormatNotRegisteredError` until then.
 *
 * Registration is append-only at startup: registering the same format
 * twice throws, so accidental double-wiring fails in tests/boot rather
 * than silently shadowing an adapter.
 */
import type { FormatId } from '../types.js';
import { CsvExportAdapter, CsvImportAdapter } from './csv-adapter.js';
import { FormatNotRegisteredError, type ExportAdapter, type ImportAdapter } from './types.js';
import { JsonExportAdapter, JsonImportAdapter } from './json-adapter.js';
import { TsvExportAdapter, TsvImportAdapter } from './tsv-adapter.js';
import { XlsxExportAdapter, XlsxImportAdapter } from './xlsx-adapter.js';

const importAdapters = new Map<FormatId, ImportAdapter>();
const exportAdapters = new Map<FormatId, ExportAdapter>();

export function registerImportAdapter(adapter: ImportAdapter): void {
  if (importAdapters.has(adapter.id)) {
    throw new Error(`An import adapter for "${adapter.id}" is already registered.`);
  }
  importAdapters.set(adapter.id, adapter);
}

export function registerExportAdapter(adapter: ExportAdapter): void {
  if (exportAdapters.has(adapter.id)) {
    throw new Error(`An export adapter for "${adapter.id}" is already registered.`);
  }
  exportAdapters.set(adapter.id, adapter);
}

export function getImportAdapter(format: FormatId): ImportAdapter {
  const adapter = importAdapters.get(format);
  if (!adapter) throw new FormatNotRegisteredError(format);
  return adapter;
}

export function getExportAdapter(format: FormatId): ExportAdapter {
  const adapter = exportAdapters.get(format);
  if (!adapter) throw new FormatNotRegisteredError(format);
  return adapter;
}

export function hasImportAdapter(format: FormatId): boolean {
  return importAdapters.has(format);
}

export function hasExportAdapter(format: FormatId): boolean {
  return exportAdapters.has(format);
}

/** Formats with a registered import adapter, in registration order. */
export function registeredImportFormats(): FormatId[] {
  return [...importAdapters.keys()];
}

/** Formats with a registered export adapter, in registration order. */
export function registeredExportFormats(): FormatId[] {
  return [...exportAdapters.keys()];
}

let defaultsRegistered = false;

/** Idempotent bootstrap: safe to call from tests and app entry alike. */
export function registerDefaultAdapters(): void {
  if (defaultsRegistered) return;
  defaultsRegistered = true;
  registerImportAdapter(new CsvImportAdapter());
  registerExportAdapter(new CsvExportAdapter());
  registerImportAdapter(new TsvImportAdapter());
  registerExportAdapter(new TsvExportAdapter());
  registerImportAdapter(new JsonImportAdapter());
  registerExportAdapter(new JsonExportAdapter());
  registerImportAdapter(new XlsxImportAdapter());
  registerExportAdapter(new XlsxExportAdapter());
}

registerDefaultAdapters();
