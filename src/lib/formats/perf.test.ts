/**
 * Fase 9 performance benchmarks (correctness spot-checks + timing logs;
 * no tight time assertions — CI variance. Numbers feed the audit doc.)
 *
 * Run explicitly: `pnpm vitest run src/lib/formats/perf.test.ts`
 * The default suite also executes it (bounded sizes, generous timeout).
 */
import { describe, expect, it } from 'vitest';
import type { Column } from '../types.js';
import { uid } from '../types.js';
import { JsonExportAdapter, JsonImportAdapter } from './json-adapter.js';
import { OdsExportAdapter, OdsImportAdapter } from './ods-adapter.js';
import { CsvExportAdapter, CsvImportAdapter } from './csv-adapter.js';
import { XmlExportAdapter, XmlImportAdapter } from './xml-adapter.js';
import { XlsxExportAdapter, XlsxImportAdapter } from './xlsx-adapter.js';
import { DEFAULT_EXCEL_OPTIONS } from '../excel.js';

const COLS: Column[] = [
  { id: uid(), label: 'code', type: 'text', visible: true, width: 100 },
  { id: uid(), label: 'name', type: 'text', visible: true, width: 160 },
  { id: uid(), label: 'amount', type: 'number', visible: true, width: 100 },
  { id: uid(), label: 'when', type: 'date', visible: true, width: 110 },
  { id: uid(), label: 'active', type: 'boolean', visible: true, width: 90 },
  { id: uid(), label: 'note', type: 'text', visible: true, width: 220 },
];

function makeRows(n: number): string[][] {
  const rows = new Array<string[]>(n);
  for (let i = 0; i < n; i++) {
    rows[i] = [
      `C${i}`,
      `Name ${i} ünicode`,
      `${(i % 1000) + 0.5}`,
      `2024-0${(i % 9) + 1}-15`,
      i % 2 === 0 ? 'true' : 'false',
      i % 100 === 0 ? '' : `note ${i}`,
    ];
  }
  return rows;
}

function heapMB(): number {
  return Math.round((process.memoryUsage().heapUsed / 1024 / 1024) * 10) / 10;
}

async function bench(label: string, fn: () => Promise<void>): Promise<void> {
  const t0 = Date.now();
  const h0 = heapMB();
  await fn();
  console.log(`[perf] ${label}: ${Date.now() - t0}ms heapΔ=${heapMB() - h0}MB`);
}

describe('performance benchmarks (Fase 9)', () => {
  it('CSV import/export scales 10k → 100k → 250k', async () => {
    const csvIn = new CsvImportAdapter();
    const csvOut = new CsvExportAdapter();
    for (const n of [10_000, 100_000, 250_000]) {
      const rows = makeRows(n);
      let text = '';
      await bench(`csv export ${n}`, async () => {
        text = await (await csvOut.build([{ name: 'D', columns: COLS, rows }], { format: 'csv' })).text();
      });
      await bench(`csv import ${n}`, async () => {
        const r = await csvIn.parse({ fileName: 'b.csv', text });
        expect(r.sheets[0]!.dataRows).toHaveLength(n);
      });
    }
  }, 180_000);

  it('JSON import/export scales 10k → 100k → 250k', async () => {
    const jsonIn = new JsonImportAdapter();
    const jsonOut = new JsonExportAdapter();
    for (const n of [10_000, 100_000, 250_000]) {
      const rows = makeRows(n);
      let text = '';
      await bench(`json export ${n}`, async () => {
        text = await (await jsonOut.build([{ name: 'D', columns: COLS, rows }], { format: 'json' })).text();
      });
      await bench(`json import ${n}`, async () => {
        const r = await jsonIn.parse({ fileName: 'b.json', text });
        expect(r.sheets[0]!.dataRows).toHaveLength(n);
      });
    }
  }, 180_000);

  it('XML and ODS import/export scale to 100k', async () => {
    const xmlIn = new XmlImportAdapter();
    const xmlOut = new XmlExportAdapter();
    const odsIn = new OdsImportAdapter();
    const odsOut = new OdsExportAdapter();
    for (const n of [10_000, 100_000]) {
      const rows = makeRows(n);
      let xmlText = '';
      await bench(`xml export ${n}`, async () => {
        xmlText = await (await xmlOut.build([{ name: 'D', columns: COLS, rows }], { format: 'xml' })).text();
      });
      await bench(`xml import ${n}`, async () => {
        const r = await xmlIn.parse({ fileName: 'b.xml', text: xmlText });
        expect(r.sheets[0]!.dataRows).toHaveLength(n);
      });
      let odsBytes: Uint8Array | undefined;
      await bench(`ods export ${n}`, async () => {
        odsBytes = new Uint8Array(await (await odsOut.build([{ name: 'D', columns: COLS, rows }], { format: 'ods' })).arrayBuffer());
      });
      await bench(`ods import ${n}`, async () => {
        const r = await odsIn.parse({ fileName: 'b.ods', data: odsBytes! });
        expect(r.sheets[0]!.dataRows).toHaveLength(n);
      });
    }
  }, 240_000);

  it('XLSX import/export scale to 100k (worker writer baseline)', async () => {
    const xlsxIn = new XlsxImportAdapter();
    const xlsxOut = new XlsxExportAdapter();
    for (const n of [10_000, 100_000]) {
      const rows = makeRows(n);
      let bytes: Uint8Array | undefined;
      await bench(`xlsx export ${n}`, async () => {
        bytes = new Uint8Array(
          await (
            await xlsxOut.build([{ name: 'D', columns: COLS, rows }], {
              format: 'xlsx',
              excel: { ...DEFAULT_EXCEL_OPTIONS, sheetName: 'D' },
            })
          ).arrayBuffer(),
        );
      });
      await bench(`xlsx import ${n}`, async () => {
        const r = await xlsxIn.parse({ fileName: 'b.xlsx', data: bytes! });
        expect(r.sheets[0]!.dataRows).toHaveLength(n);
      });
    }
  }, 240_000);
});
