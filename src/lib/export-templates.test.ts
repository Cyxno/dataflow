import { beforeEach, describe, expect, it } from 'vitest';
import {
  duplicateExportTemplate,
  loadExportTemplates,
  removeExportTemplate,
  renameExportTemplate,
  resolveExportTemplate,
  saveExportTemplate,
  templateFromWorkbook,
  templateSheetsToExport,
  type ExportTemplate,
} from './export-templates.js';
import { DEFAULT_WRITE_OPTIONS } from './xlsx-writer.js';
import type { Column } from './types.js';
import { uid } from './types.js';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const col = (label: string, extra: Partial<Column> = {}): Column => ({
  id: uid(),
  label,
  type: 'text',
  visible: true,
  width: 120,
  ...extra,
});

function sampleTemplate(): ExportTemplate {
  return {
    id: 'tpl-1',
    name: 'Finance',
    sheets: [
      {
        sheetName: 'Orders',
        columns: [
          { label: 'Id', visible: true },
          { label: 'Amount', visible: true, type: 'currency', currencySymbol: '$', width: 200 },
          { label: 'Internal notes', visible: false },
          { label: 'Gone Column', visible: true },
        ],
      },
      { sheetName: 'Missing Sheet', columns: [{ label: 'X', visible: true }] },
    ],
    options: { ...DEFAULT_WRITE_OPTIONS },
    rowMode: 'all',
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('template resolution', () => {
  it('matches by label, applies format overrides, skips hidden/missing with warnings', () => {
    const amountCol = col('amount', { type: 'number', width: 90 });
    const sheets = [
      {
        name: 'Orders',
        columns: [col('Id', { type: 'number' }), amountCol, col('Internal notes')],
      },
    ];
    const res = resolveExportTemplate(sampleTemplate(), sheets);
    expect(res.sheets).toHaveLength(1);
    expect(res.sheets[0]!.columns.map((c) => c.label)).toEqual(['Id', 'amount']);
    expect(res.sheets[0]!.columns[1]).toMatchObject({ type: 'currency', currencySymbol: '$', width: 200 });
    expect(res.sheets[0]!.sourceIndexes).toEqual([0, 1]);
    expect(res.warnings.join(' ')).toContain('Gone Column');
    expect(res.warnings.join(' ')).toContain('Missing Sheet');
    // hidden column excluded without warning
    expect(res.warnings.join(' ')).not.toContain('Internal notes');
  });

  it('matches by column id first (stable across renames)', () => {
    const idCol = col('Whatever');
    const tpl = sampleTemplate();
    tpl.sheets[0]!.columns = [{ label: 'Renamed Label', columnId: idCol.id, visible: true }];
    const res = resolveExportTemplate(tpl, [{ name: 'Orders', columns: [idCol] }]);
    expect(res.sheets[0]!.sourceIndexes).toEqual([0]);
    expect(res.sheets[0]!.columns[0]!.label).toBe('Whatever');
  });

  it('warns on duplicate template columns resolving to the same column', () => {
    const tpl = sampleTemplate();
    tpl.sheets[0]!.columns = [
      { label: 'Id', visible: true },
      { label: 'ID', visible: true },
    ];
    const res = resolveExportTemplate(tpl, [{ name: 'Orders', columns: [col('Id')] }]);
    expect(res.sheets[0]!.columns).toHaveLength(1);
    expect(res.warnings.join(' ')).toContain('appears twice');
  });
});

describe('template capture + mapping to export payload', () => {
  it('templateFromWorkbook captures visibility/widths/types, then maps rows', () => {
    const columns = [
      col('A', { visible: false, width: 77 }),
      col('B', { type: 'currency', currencySymbol: '€', percent: undefined }),
    ];
    const tpl = templateFromWorkbook('Snap', [{ name: 'S1', columns }], DEFAULT_WRITE_OPTIONS, 'view');
    expect(tpl.sheets[0]!.columns[0]).toMatchObject({ label: 'A', visible: false, width: 77 });
    expect(tpl.sheets[0]!.columns[1]).toMatchObject({ type: 'currency', currencySymbol: '€' });

    const res = resolveExportTemplate(tpl, [{ name: 'S1', columns }]);
    const payload = templateSheetsToExport(res, () => [
      ['hidden', '10'],
      ['x', '20'],
    ]);
    expect(payload[0]!.columns.map((c) => c.label)).toEqual(['B']);
    expect(payload[0]!.rows).toEqual([['10'], ['20']]);
  });
});

describe('template persistence (localStorage)', () => {
  it('save/load/rename/duplicate/delete round-trip', () => {
    const tpl = sampleTemplate();
    let list = saveExportTemplate([], tpl);
    expect(loadExportTemplates()).toHaveLength(1);
    list = renameExportTemplate(list, tpl.id, 'Finance 2026');
    expect(loadExportTemplates()[0]!.name).toBe('Finance 2026');
    list = duplicateExportTemplate(list, tpl.id);
    expect(list).toHaveLength(2);
    expect(list[0]!.name).toBe('Finance 2026 copy');
    expect(loadExportTemplates()).toHaveLength(2);
    list = removeExportTemplate(list, list[0]!.id);
    expect(loadExportTemplates()).toHaveLength(1);
    // upsert by id updates instead of duplicating
    list = saveExportTemplate(list, { ...list[0]!, name: 'Again' });
    expect(list).toHaveLength(1);
    expect(loadExportTemplates()[0]!.name).toBe('Again');
  });

  it('tolerates corrupt storage', () => {
    store.set('sheetslicer-export-templates-v1', '{oops');
    expect(loadExportTemplates()).toEqual([]);
  });
});
