/**
 * Import-result → workbook-dataset construction (extracted from
 * App.svelte in 0.6.0 Fase F so the editor's API refresh can build
 * datasets identically to file import).
 *
 * `buildDataset` heuristic typing mirrors the pre-extraction behavior
 * exactly; the optional `preserveIdsByLabel` (refresh, ADR-0005) only
 * changes column *ids* for labels that already exist on the sheet
 * being refreshed, keeping recipes that reference ids stable.
 */
import { detectType } from './data-engine.js';
import type { Column, Dataset, Worksheet } from './types.js';
import { uid } from './types.js';
import { createWorksheet } from './workbook.js';
import type { ImportSheetResult } from './formats/types.js';

export interface BuildDatasetOptions {
  /** Label → existing column id (refresh id preservation). */
  preserveIdsByLabel?: ReadonlyMap<string, string>;
}

export function buildDataset(
  labels: string[],
  dataRows: string[][],
  name: string,
  columnSources?: ImportSheetResult['columnSources'],
  columnTypes?: ImportSheetResult['columnTypes'],
  opts: BuildDatasetOptions = {},
): Dataset {
  const usedIds = new Set<string>();
  const columns: Column[] = labels.map((label, ci) => {
    const detected = detectType(dataRows.map((r) => r[ci] ?? ''));
    let width = Math.min(320, Math.max(110, label.length * 9 + 32));
    for (let i = 0; i < dataRows.length && i < 200; i++) {
      width = Math.max(width, Math.min(320, (dataRows[i]?.[ci] ?? '').length * 7.5 + 24));
    }
    const src = columnSources?.[ci];
    const preserved = opts.preserveIdsByLabel?.get(label);
    const id = preserved !== undefined && !usedIds.has(preserved) ? preserved : uid();
    usedIds.add(id);
    return {
      id,
      label,
      // ODS provenance hint wins over heuristics (Fase 5: "00123" stays text).
      type: columnTypes?.[ci] ?? detected.type,
      visible: true,
      width: Math.round(width),
      ...(detected.currencySymbol ? { currencySymbol: detected.currencySymbol } : {}),
      ...(detected.percent ? { percent: true } : {}),
      // Fase 3 provenance: reconstruction path/kind ride along on the
      // column so JSON export can unflatten after any edit session.
      ...(src ? { sourcePath: src.path, sourceKind: src.kind } : {}),
    };
  });
  const width = columns.length;
  // Memory optimization (Phase E): when every row already matches the
  // column count (the common case — CSV/XLSX parsers and the merge
  // builder all produce uniform rows), reuse the row arrays instead
  // of copying the whole dataset again.
  const rows = dataRows.every((r) => r.length === width)
    ? dataRows
    : dataRows.map((r) => {
        const nr = [...r];
        while (nr.length < width) nr.push('');
        return nr.slice(0, width);
      });
  return { id: uid(), name, columns, rows };
}

/** Builds worksheets from an adapter import result, attaching provenance (Fase 3/4). */
export function worksheetsFromImportResults(
  sheets: ImportSheetResult[],
  existing: Worksheet[],
  datasetName: string,
): Worksheet[] {
  const acc: Worksheet[] = [...existing];
  return sheets.map((s) => {
    const ws = createWorksheet(
      s.name,
      buildDataset(s.labels, s.dataRows, datasetName, s.columnSources, s.columnTypes),
      acc,
    );
    const withSource: Worksheet = s.source ? { ...ws, source: s.source } : ws;
    acc.push(withSource);
    return withSource;
  });
}
