import { describe, expect, it } from 'vitest';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { listXlsxSheets, parseXlsxSheet, parseXlsxWorkbook, XlsxImportError } from './xlsx-import.js';
import { generateXlsx, dateToSerial, DEFAULT_WRITE_OPTIONS } from './xlsx-writer.js';
import type { Column } from './types.js';

const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function handcraftedWorkbook(): Uint8Array {
  const serial = dateToSerial(new Date(Date.UTC(2026, 3, 3)));
  const files: Zippable = {
    '[Content_Types].xml': strToU8(
      DECL +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      DECL +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      DECL +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Tweede blad" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      DECL +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    ),
    'xl/sharedStrings.xml': strToU8(
      DECL +
        `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="5" uniqueCount="4"><si><t>Artikel</t></si><si><t>Prijs</t></si><si><t>Bureau stoel</t></si><si><t>✓ klaar &amp; zo</t></si></sst>`,
    ),
    // xf 0 = general, xf 1 = custom date (164), xf 2 = builtin percent (10), xf 3 = builtin date (14)
    'xl/styles.xml': strToU8(
      DECL +
        `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      DECL +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
        `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>` +
        `<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>249.95</v></c></row>` +
        `<row r="3"><c r="A3" t="inlineStr"><is><t>Tafel; rond</t></is></c><c r="B3" s="1"><v>${serial}</v></c></row>` +
        `<row r="4"><c r="A4"><f>SUM(B2:B2)</f><v>249.95</v></c><c r="B4" s="2"><v>0.25</v></c></row>` +
        `<row r="5"><c r="A5"><f>NOW()</f></c><c r="B5" t="e"><v>#DIV/0!</v></c></row>` +
        `<row r="6"><c r="C6" t="s"><v>3</v></c></row>` +
        `<row r="7"><c r="A7" s="0"/></row>` +
        `</sheetData></worksheet>`,
    ),
    'xl/worksheets/sheet2.xml': strToU8(
      DECL +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Alleen dit</t></is></c></row></sheetData></worksheet>`,
    ),
  };
  return zipSync(files);
}

describe('XLSX import', () => {
  it('lists worksheets with names and targets', () => {
    const sheets = listXlsxSheets(handcraftedWorkbook());
    expect(sheets).toEqual([
      { name: 'Data', target: 'xl/worksheets/sheet1.xml' },
      { name: 'Tweede blad', target: 'xl/worksheets/sheet2.xml' },
    ]);
  });

  it('parses typed values: shared strings, numbers, dates, percents, inline strings', () => {
    const parsed = parseXlsxSheet(handcraftedWorkbook(), 'xl/worksheets/sheet1.xml');
    expect(parsed.rows[0]).toEqual(['Artikel', 'Prijs', '']);
    expect(parsed.rows[1]).toEqual(['Bureau stoel', '249.95', '']);
    expect(parsed.rows[2]).toEqual(['Tafel; rond', '2026-04-03', '']);
    expect(parsed.rows[3]).toEqual(['249.95', '25%', '']);
    // trailing styled-empty row trimmed; width extends to column C from row 6
    expect(parsed.rows.length).toBe(6);
    expect(parsed.rows[5]).toEqual(['', '', '✓ klaar & zo']);
  });

  it('never silently converts formulas: cached value used, counted, missing cache → empty', () => {
    const parsed = parseXlsxSheet(handcraftedWorkbook(), 'xl/worksheets/sheet1.xml');
    expect(parsed.formulaCells).toBe(2);
    expect(parsed.formulaWithoutValue).toBe(1);
    expect(parsed.errorCells).toBe(1);
    expect(parsed.rows[4]).toEqual(['', '', '']); // NOW() without cache + #DIV/0!
  });

  it('parses the second sheet independently', () => {
    const parsed = parseXlsxSheet(handcraftedWorkbook(), 'xl/worksheets/sheet2.xml');
    expect(parsed.rows).toEqual([['Alleen dit']]);
  });

  it('rejects non-workbook input with a plain-language error', () => {
    expect(() => listXlsxSheets(new TextEncoder().encode('not a zip'))).toThrow(XlsxImportError);
    expect(() => listXlsxSheets(zipSync({ 'readme.txt': strToU8('hi') }))).toThrow(/does not look like/i);
  });

  it('parses all worksheets sequentially with progress (import-all)', async () => {
    const progress: [number, number, string][] = [];
    const wb = await parseXlsxWorkbook(handcraftedWorkbook(), {
      onProgress: (done, total, name) => progress.push([done, total, name]),
    });
    expect(wb.sheets.map((s) => s.name)).toEqual(['Data', 'Tweede blad']);
    expect(wb.errors).toEqual([]);
    expect(wb.sheets[0]!.parsed.formulaCells).toBe(2);
    expect(wb.sheets[1]!.parsed.rows).toEqual([['Alleen dit']]);
    expect(wb.totalCells).toBeGreaterThanOrEqual(6 * 3 + 1);
    expect(progress[0]).toEqual([0, 2, 'Data']);
    expect(progress[progress.length - 1]).toEqual([2, 2, '']);
  });

  it('round-trips SheetSlicer exports (writer → importer)', async () => {
    const columns: Column[] = [
      { id: 'a', label: 'Artikel', type: 'text', visible: true, width: 120 },
      { id: 'b', label: 'Prijs', type: 'currency', visible: true, width: 100, currencySymbol: '€' },
      { id: 'c', label: 'Datum', type: 'date', visible: true, width: 110 },
      { id: 'd', label: 'Actief', type: 'boolean', visible: true, width: 80 },
    ];
    const rows = [
      ['Bureau stoel', '249.95', '2026-04-03', 'true'],
      ['Tafel; rond, eiken', '1234.56', '2026-04-25', 'false'],
    ];
    const bytes = await generateXlsx(columns, rows, DEFAULT_WRITE_OPTIONS);
    const parsed = parseXlsxSheet(bytes, 'xl/worksheets/sheet1.xml');
    expect(parsed.rows[0]).toEqual(['Artikel', 'Prijs', 'Datum', 'Actief']);
    expect(parsed.rows[1]).toEqual(['Bureau stoel', '249.95', '2026-04-03', 'true']);
    expect(parsed.rows[2]).toEqual(['Tafel; rond, eiken', '1234.56', '2026-04-25', 'false']);
    expect(parsed.formulaCells).toBe(0);
  });
});
