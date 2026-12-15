/**
 * Smart Import Detection — adapter integration tests (0.8.0 Fase E).
 * Synthetic XLSX/ODS/CSV fixtures built in-memory (fflate zips, same
 * handcrafted pattern as xlsx-import.test.ts / ods.test.ts), parsed
 * through the real adapters and asserted on labels/dataRows/detection.
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { parseXlsxSheet } from '../xlsx-import.js';
import { XlsxImportAdapter } from './xlsx-adapter.js';
import { OdsImportAdapter } from './ods-adapter.js';
import { CsvImportAdapter } from './csv-adapter.js';
import { JsonImportAdapter } from './json-adapter.js';
import { XmlImportAdapter } from './xml-adapter.js';
import { FormatImportError } from './types.js';

const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface CellSpec { ref: string; v?: string; t?: string; s?: number; f?: string }
interface SheetSpec {
  name: string;
  rows: { r: number; cells: CellSpec[] }[];
  merges?: string[];
  dimension?: string;
  extraStyledRows?: number;
}
const S = (ref: string, v: string): CellSpec => ({ ref, v, t: 's' });
const N = (ref: string, v: string): CellSpec => ({ ref, v });

function buildXlsx(sheets: SheetSpec[]): Uint8Array {
  const shared: string[] = [];
  const index = new Map<string, number>();
  const idx = (s: string) => {
    let i = index.get(s);
    if (i === undefined) { i = shared.length; shared.push(s); index.set(s, i); }
    return i;
  };
  for (const sh of sheets) for (const row of sh.rows) for (const c of row.cells) if (c.t === 's' && c.v !== undefined) idx(c.v);
  const sheetXml = (sh: SheetSpec) => {
    let out = DECL + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`;
    if (sh.dimension) out += `<dimension ref="${sh.dimension}"/>`;
    out += `<sheetData>`;
    for (const row of sh.rows) {
      out += `<row r="${row.r}">`;
      for (const c of row.cells) {
        const attrs = `r="${c.ref}"${c.t ? ` t="${c.t}"` : ''}${c.s !== undefined ? ` s="${c.s}"` : ''}`;
        if (c.v === undefined && !c.f) { out += `<c ${attrs}/>`; continue; }
        out += `<c ${attrs}>${c.f ? `<f>${esc(c.f)}</f>` : ''}${c.v !== undefined ? `<v>${c.t === 's' ? idx(c.v) : esc(c.v)}</v>` : ''}</c>`;
      }
      out += `</row>`;
    }
    if (sh.extraStyledRows) {
      for (let r = 1000; r < 1000 + sh.extraStyledRows; r++) {
        out += `<row r="${r}"><c r="A${r}" s="0"/><c r="B${r}" s="0"/><c r="Z${r}" s="0"/></row>`;
      }
    }
    out += `</sheetData>`;
    if (sh.merges?.length) out += `<mergeCells count="${sh.merges.length}">` + sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('') + `</mergeCells>`;
    return out + `</worksheet>`;
  };
  const files: Zippable = {
    '[Content_Types].xml': strToU8(DECL + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`),
    '_rels/.rels': strToU8(DECL + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(DECL + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` + sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + `</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(DECL + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` + sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `</Relationships>`),
    'xl/sharedStrings.xml': strToU8(DECL + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">` + shared.map((s) => `<si><t>${esc(s)}</t></si>`).join('') + `</sst>`),
    'xl/styles.xml': strToU8(DECL + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s)); });
  return zipSync(files);
}

const xlsx = new XlsxImportAdapter();
const xlsxParse = (bytes: Uint8Array, options?: unknown) =>
  xlsx.parse({ fileName: 'rapport.xlsx', data: bytes, options });

const reportRows: SheetSpec['rows'] = [
  { r: 1, cells: [S('A1', 'Jaaroverzicht 2026')] },
  { r: 3, cells: [S('A3', 'Naam'), S('B3', 'Leeftijd')] },
  { r: 4, cells: [S('A4', 'Anna'), N('B4', '31')] },
  { r: 5, cells: [S('A5', 'Bram'), N('B5', '42')] },
];

describe('XLSX smart import', () => {
  it('scenario 2: header in row 3 under title + blank row', async () => {
    const res = await xlsxParse(buildXlsx([{ name: 'Rapport', rows: reportRows }]), { mode: 'single' });
    const sheet = res.sheets[0]!;
    expect(sheet.labels).toEqual(['Naam', 'Leeftijd']);
    expect(sheet.dataRows).toEqual([['Anna', '31'], ['Bram', '42']]);
    expect(sheet.detection?.headerRow).toBe(3);
    expect(sheet.detection?.rangeLabel).toBe('A3:B5');
    expect(res.warnings.join(' ')).toContain('row 3');
  });

  it('scenario 3/5: header in row 5 under metadata rows', async () => {
    const bytes = buildXlsx([{ name: 'R', rows: [
      { r: 1, cells: [S('A1', 'Rapportage'), S('B1', 'Q4')] },
      { r: 2, cells: [S('A2', 'Bron'), S('B2', 'Exact Online')] },
      { r: 3, cells: [S('A3', 'Datum'), S('B3', '2026-12-01')] },
      { r: 5, cells: [S('A5', 'Naam'), S('B5', 'Leeftijd')] },
      { r: 6, cells: [S('A6', 'Anna'), N('B6', '31')] },
      { r: 7, cells: [S('A7', 'Bram'), N('B7', '42')] },
    ] }]);
    const res = await xlsxParse(bytes, { mode: 'single' });
    expect(res.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);
    expect(res.sheets[0]!.detection?.headerRow).toBe(5);
  });

  it('scenario 11: merged title range is preamble, header row 2 wins', async () => {
    const bytes = buildXlsx([{ name: 'R', merges: ['A1:C1'], rows: [
      { r: 1, cells: [S('A1', 'Jaaroverzicht 2026')] },
      { r: 2, cells: [S('A2', 'Naam'), S('B2', 'Leeftijd'), S('C2', 'Plaats')] },
      { r: 3, cells: [S('A3', 'Anna'), N('B3', '31'), S('C3', 'Amsterdam')] },
    ] }]);
    const res = await xlsxParse(bytes, { mode: 'single' });
    expect(res.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd', 'Plaats']);
    expect(res.sheets[0]!.stats?.mergedCells).toBe(1);
    expect(res.warnings.join(' ')).toContain('merged range');
  });

  it('scenario 12: merged cells inside data keep top-left value once', async () => {
    const bytes = buildXlsx([{ name: 'R', merges: ['A2:A4'], rows: [
      { r: 1, cells: [S('A1', 'Categorie'), S('B1', 'Product')] },
      { r: 2, cells: [S('A2', 'Meubels'), S('B2', 'Stoel')] },
      { r: 3, cells: [S('B3', 'Tafel')] },
      { r: 4, cells: [S('B4', 'Bank')] },
    ] }]);
    const res = await xlsxParse(bytes, { mode: 'single' });
    expect(res.sheets[0]!.dataRows.flat().filter((v) => v === 'Meubels')).toHaveLength(1);
    expect(res.sheets[0]!.dataRows[1]).toEqual(['', 'Tafel']);
  });

  it('scenario 8: leading empty columns do not become phantom columns', async () => {
    const bytes = buildXlsx([{ name: 'R', rows: [
      { r: 1, cells: [S('C1', 'Naam'), S('D1', 'Leeftijd')] },
      { r: 2, cells: [S('C2', 'Anna'), N('D2', '31')] },
    ] }]);
    const res = await xlsxParse(bytes, { mode: 'single' });
    expect(res.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);
    expect(res.sheets[0]!.detection?.rangeLabel).toBe('C1:D2');
  });

  it('scenario 9/17: styled-only and empty sheets report distinctly', async () => {
    const styled = buildXlsx([{ name: 'Opgemaakt', dimension: 'A1:Z100000', extraStyledRows: 5, rows: [
      { r: 1, cells: [{ ref: 'A1', s: 0 }, { ref: 'B1', s: 0 }] },
    ] }]);
    const res = await xlsxParse(styled, { mode: 'single' });
    expect(res.sheets[0]!.labels).toEqual([]);
    expect(res.sheets[0]!.detection?.status).toBe('empty');
    expect(res.sheets[0]!.detection?.styledOnly).toBe(true);
    expect(res.warnings.join(' ')).toContain('formatting but no cell values');

    const empty = await xlsxParse(buildXlsx([{ name: 'Leeg', rows: [] }]), { mode: 'single' });
    expect(empty.sheets[0]!.detection?.styledOnly).toBe(false);
    expect(empty.warnings.join(' ')).toContain('no data at all');
  });

  it('scenario 10: huge dimension + thousands of styled rows do not sink the sheet', async () => {
    const bytes = buildXlsx([{ name: 'R', dimension: 'A1:XFD1048576', extraStyledRows: 5000, rows: [
      { r: 1, cells: [S('A1', 'Naam'), S('B1', 'Leeftijd')] },
      { r: 2, cells: [S('A2', 'Anna'), N('B2', '31')] },
      // Excel-max row with styling only must be skipped, not fatal (audit R1)
      { r: 1048576, cells: [{ ref: 'A1048576', s: 0 }] },
    ] }]);
    const parsed = parseXlsxSheet(bytes, 'xl/worksheets/sheet1.xml');
    expect(parsed.rows).toEqual([['Naam', 'Leeftijd'], ['Anna', '31']]);
    expect(parsed.styledEmptyCells).toBeGreaterThan(5000);
    const res = await xlsxParse(bytes, { mode: 'single' });
    expect(res.sheets[0]!.dataRows).toEqual([['Anna', '31']]);
  });

  it('content beyond the row cap still refuses loudly', () => {
    const bytes = buildXlsx([{ name: 'R', rows: [
      { r: 1000001, cells: [S('A1000001', 'Te ver')] },
    ] }]);
    expect(() => parseXlsxSheet(bytes, 'xl/worksheets/sheet1.xml')).toThrow(/larger|limit/i);
  });

  it('scenario 15: two tables on one sheet — single mode picks a block, all mode expands', async () => {
    const bytes = buildXlsx([{ name: 'R', rows: [
      { r: 1, cells: [S('A1', 'Naam'), S('B1', 'Leeftijd')] },
      { r: 2, cells: [S('A2', 'Anna'), N('B2', '31')] },
      { r: 4, cells: [S('A4', 'Product'), S('B4', 'Prijs')] },
      { r: 5, cells: [S('A5', 'Stoel'), N('B5', '249.95')] },
      { r: 6, cells: [S('A6', 'Tafel'), N('B6', '499')] },
    ] }]);
    const single = await xlsxParse(bytes, { mode: 'single' });
    expect(single.sheets).toHaveLength(1);
    expect(single.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);
    expect(single.sheets[0]!.detection?.blockCount).toBe(2);

    const block2 = await xlsxParse(bytes, { mode: 'single', blockIndex: 1 });
    expect(block2.sheets[0]!.labels).toEqual(['Product', 'Prijs']);
    expect(block2.sheets[0]!.dataRows).toHaveLength(2);

    const all = await xlsxParse(bytes, { mode: 'all' });
    expect(all.sheets.map((s) => s.name)).toEqual(['R', 'R (2)']);
    expect(all.warnings.join(' ')).toContain('separate table');
  });

  it('scenario 16: multiple sheets with different structures import independently', async () => {
    const bytes = buildXlsx([
      { name: 'Netjes', rows: [
        { r: 1, cells: [S('A1', 'Naam'), S('B1', 'Leeftijd')] },
        { r: 2, cells: [S('A2', 'Anna'), N('B2', '31')] },
      ] },
      { name: 'Rapport', rows: reportRows },
      { name: 'Leeg', rows: [] },
    ]);
    const res = await xlsxParse(bytes, { mode: 'all' });
    expect(res.sheets).toHaveLength(3);
    expect(res.sheets[0]!.detection?.headerRow).toBe(1);
    expect(res.sheets[1]!.detection?.headerRow).toBe(3);
    expect(res.sheets[2]!.detection?.status).toBe('empty');
    expect(res.failedSheets).toEqual([]);
  });

  it('scenario 18: formulas under a detected header keep cached values + counters', async () => {
    const bytes = buildXlsx([{ name: 'R', rows: [
      { r: 1, cells: [S('A1', 'Rapport')] },
      { r: 2, cells: [S('A2', 'Post'), S('B2', 'Bedrag')] },
      { r: 3, cells: [S('A3', 'Stoel'), { ref: 'B3', v: '249.95', f: 'SUM(249.95)' }] },
      { r: 4, cells: [S('A4', 'Onbekend'), { ref: 'B4', f: 'NOW()' }] },
    ] }]);
    const res = await xlsxParse(bytes, { mode: 'single' });
    expect(res.sheets[0]!.labels).toEqual(['Post', 'Bedrag']);
    expect(res.sheets[0]!.dataRows[0]).toEqual(['Stoel', '249.95']);
    expect(res.sheets[0]!.stats).toMatchObject({ formulaCells: 2, formulaWithoutValue: 1 });
  });

  it('manual overrides: headerRow 0 = none, headerRow N wins, invalid values throw', async () => {
    const bytes = buildXlsx([{ name: 'R', rows: reportRows }]);
    const none = await xlsxParse(bytes, { mode: 'single', headerRow: 0 });
    expect(none.sheets[0]!.labels).toEqual(['Column 1', 'Column 2']);
    // Manual "no header" restores preamble rows as data (title first).
    expect(none.sheets[0]!.dataRows[0]).toEqual(['Jaaroverzicht 2026', '']);

    const first = await xlsxParse(bytes, { mode: 'single', headerRow: 1 });
    expect(first.sheets[0]!.labels).toEqual(['Jaaroverzicht 2026', 'Column 2']);

    await expect(xlsxParse(bytes, { mode: 'single', headerRow: 99 })).rejects.toBeInstanceOf(FormatImportError);
    await expect(xlsxParse(bytes, { mode: 'single', blockIndex: 7 })).rejects.toBeInstanceOf(FormatImportError);
    await expect(xlsxParse(bytes, { mode: 'single', headerRow: -1 })).rejects.toBeInstanceOf(FormatImportError);
    await expect(xlsxParse(bytes, { mode: 'single', headerRow: 1.5 })).rejects.toBeInstanceOf(FormatImportError);
  });

  it('legacy hasHeader contracts still work (true = first content row)', async () => {
    const bytes = buildXlsx([{ name: 'R', rows: reportRows }]);
    const legacy = await xlsxParse(bytes, { mode: 'single', hasHeader: true });
    // First content row is the title — legacy callers asked for exactly that.
    expect(legacy.sheets[0]!.labels[0]).toBe('Jaaroverzicht 2026');
    const noHeader = await xlsxParse(bytes, { mode: 'single', hasHeader: false });
    expect(noHeader.sheets[0]!.labels).toEqual(['Column 1', 'Column 2']);
    // Legacy hasHeader:false also starts at the first content row.
    expect(noHeader.sheets[0]!.dataRows[0]).toEqual(['Jaaroverzicht 2026', '']);
    expect(noHeader.sheets[0]!.dataRows).toHaveLength(5);
  });

  it('negative: corrupt bytes throw a plain-language error', async () => {
    await expect(xlsxParse(new TextEncoder().encode('not a zip'), { mode: 'single' })).rejects.toBeInstanceOf(FormatImportError);
  });
});

/* ------------------------------------------------------------------ */
/* ODS                                                                 */
/* ------------------------------------------------------------------ */

const ODS_MIME = 'application/vnd.oasis.opendocument.spreadsheet';
const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
  'office:version="1.2"';
const cell = (text: string, extra = '') =>
  `<table:table-cell office:value-type="string"${extra}><text:p>${esc(text)}</text:p></table:table-cell>`;
const numCell = (n: string) =>
  `<table:table-cell office:value-type="float" office:value="${n}"><text:p>${n}</text:p></table:table-cell>`;
const rowOf = (...cells: string[]) => `<table:table-row>${cells.join('')}</table:table-row>`;
const emptyRow = `<table:table-row/>`;

function makeOds(tablesXml: string): Uint8Array {
  const content =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-content ${NS}><office:body><office:spreadsheet>${tablesXml}</office:spreadsheet></office:body></office:document-content>`;
  return zipSync({
    mimetype: [strToU8(ODS_MIME), { level: 0 }],
    'META-INF/manifest.xml': strToU8(`<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${ODS_MIME}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`),
    'content.xml': strToU8(content),
  });
}

const ods = new OdsImportAdapter();

describe('ODS smart import', () => {
  it('scenario 23+2: header in row 3, repeated empty rows/cols trimmed', async () => {
    const bytes = makeOds(
      `<table:table table:name="R">` +
        rowOf(cell('Rapport titel')) +
        `<table:table-row table:number-rows-repeated="1"/>` +
        rowOf(cell('Naam'), cell('Leeftijd')) +
        rowOf(cell('Anna'), numCell('31')) +
        rowOf(cell('Bram'), numCell('42')) +
        `<table:table-row table:number-rows-repeated="5000"/>` +
        `</table:table>`,
    );
    const res = await ods.parse({ fileName: 'r.ods', data: bytes, options: {} });
    expect(res.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);
    expect(res.sheets[0]!.dataRows).toEqual([['Anna', '31'], ['Bram', '42']]);
    expect(res.sheets[0]!.detection?.headerRow).toBe(3);
  });

  it('scenario 23: fully empty ODS sheet reports empty', async () => {
    const bytes = makeOds(
      `<table:table table:name="Leeg"><table:table-row table:number-rows-repeated="100"><table:table-cell table:number-columns-repeated="4"/></table:table-row></table:table>`,
    );
    const res = await ods.parse({ fileName: 'r.ods', data: bytes, options: {} });
    expect(res.sheets[0]!.labels).toEqual([]);
    expect(res.sheets[0]!.detection?.status).toBe('empty');
  });

  it('ODS merged title above the header is preamble', async () => {
    const bytes = makeOds(
      `<table:table table:name="R">` +
        `<table:table-row><table:table-cell table:number-columns-spanned="2" office:value-type="string"><text:p>Titel</text:p></table:table-cell><table:covered-table-cell/></table:table-row>` +
        rowOf(cell('Naam'), cell('Leeftijd')) +
        rowOf(cell('Anna'), numCell('31')) +
        rowOf(cell('Bram'), numCell('42')) +
        `</table:table>`,
    );
    const res = await ods.parse({ fileName: 'r.ods', data: bytes, options: {} });
    expect(res.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);
    expect(res.sheets[0]!.stats?.mergedCells).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* CSV / TSV                                                           */
/* ------------------------------------------------------------------ */

describe('CSV/TSV smart import', () => {
  const csv = new CsvImportAdapter();

  it('scenario 19: delimiters comma, semicolon, pipe, tab all parse', async () => {
    const cases = [
      ['Naam,Leeftijd\nAnna,31\n', ','],
      ['Naam;Leeftijd\nAnna;31\n', ';'],
      ['Naam|Leeftijd\nAnna|31\n', '|'],
      ['Naam\tLeeftijd\nAnna\t31\n', '\t'],
    ] as const;
    for (const [text, delim] of cases) {
      const res = await csv.parse({ fileName: 'x.csv', text, options: { delimiter: delim } });
      expect(res.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);
    }
    // Auto-detection picks the semicolon variant without options.
    const auto = await csv.parse({ fileName: 'x.csv', text: 'Naam;Leeftijd\nAnna;31\nBram;42\n' });
    expect(auto.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);
  });

  it('scenario 20: UTF-8 BOM is stripped; windows-1252 bytes via encoding option', async () => {
    const bom = await csv.parse({ fileName: 'x.csv', text: '\uFEFFNaam,Leeftijd\nAnna,31\n' });
    expect(bom.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);

    // 'Café' in windows-1252: é = 0xE9 (invalid UTF-8 alone).
    const bytes = new Uint8Array([
      ...new TextEncoder().encode('Naam;Plaats\nCaf'),
      0xe9,
      ...new TextEncoder().encode(';31\n'),
    ]);
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const res = await csv.parse({ fileName: 'x.csv', bytes: buf, options: { encoding: 'windows-1252', delimiter: ';' } });
    expect(res.sheets[0]!.dataRows[0]![0]).toBe('Café');
  });

  it('scenario 7 (CSV): title + blank before header in a delimited file', async () => {
    const res = await csv.parse({
      fileName: 'x.csv',
      text: 'Jaaroverzicht 2026\n\nNaam;Leeftijd\nAnna;31\nBram;42\n',
      options: { delimiter: ';' },
    });
    expect(res.sheets[0]!.labels).toEqual(['Naam', 'Leeftijd']);
    expect(res.sheets[0]!.detection?.headerRow).toBe(3);
    expect(res.sheets[0]!.dataRows).toEqual([['Anna', '31'], ['Bram', '42']]);
  });

  it('scenario 15 (CSV): two tables expand into two sheets', async () => {
    const res = await csv.parse({
      fileName: 'x.csv',
      text: 'Naam,Leeftijd\nAnna,31\n\nProduct,Prijs\nStoel,249.95\nTafel,499\n',
      options: { delimiter: ',' },
    });
    expect(res.sheets.map((s) => s.labels)).toEqual([
      ['Naam', 'Leeftijd'],
      ['Product', 'Prijs'],
    ]);
  });

  it('negative: invalid encoding option throws', async () => {
    await expect(
      csv.parse({ fileName: 'x.csv', text: 'a,b\n1,2\n', options: { encoding: 'koi8-r' } }),
    ).rejects.toBeInstanceOf(FormatImportError);
  });
});

/* ------------------------------------------------------------------ */
/* JSON / XML sanity (scenarios 21/22 — covered in depth elsewhere)    */
/* ------------------------------------------------------------------ */

describe('JSON/XML unchanged by smart detection', () => {
  it('scenario 21: nested JSON still flattens with source paths', async () => {
    const json = new JsonImportAdapter();
    const res = await json.parse({
      fileName: 'x.json',
      text: JSON.stringify([{ naam: 'Anna', adres: { plaats: 'Amsterdam' } }]),
      options: {},
    });
    expect(res.sheets[0]!.labels).toContain('adres.plaats');
    expect(res.sheets[0]!.dataRows[0]).toContain('Amsterdam');
    expect(res.sheets[0]!.detection).toBeUndefined();
  });

  it('scenario 22: XML record candidates still resolve', async () => {
    const xml = new XmlImportAdapter();
    const res = await xml.parse({
      fileName: 'x.xml',
      text: '<data><rij><naam>Anna</naam><leeftijd>31</leeftijd></rij><rij><naam>Bram</naam><leeftijd>42</leeftijd></rij></data>',
      options: {},
    });
    expect(res.sheets[0]!.labels).toEqual(['naam', 'leeftijd']);
    expect(res.sheets[0]!.dataRows).toHaveLength(2);
  });
});
