/**
 * ODS writer (0.5.0 Fase 5) — hand-rolled ODF package generator on
 * fflate, mirroring the Export Engine 2.0 philosophy (small, typed
 * cells, generated row-by-row). Package layout is spec-shaped:
 *
 *   mimetype                    FIRST entry, STORED (no compression)
 *   META-INF/manifest.xml
 *   content.xml                 office:document-content + spreadsheet
 *   styles.xml                  minimal document-styles
 *   meta.xml                    generator metadata
 *
 * The result is a real OpenDocument spreadsheet for external
 * applications (validated headless with LibreOffice Calc in Fase 5),
 * not merely a file SheetSlicer itself can re-open.
 */
import { strToU8, zipSync, type Zippable } from 'fflate';
import { parseBoolean, parseDate, parseNumber } from '../data-engine.js';
import type { Column, SheetSourceMetadata } from '../types.js';
import { sanitizeSheetName, uniqueSheetName } from '../workbook.js';
import { ODS_MIME } from './ods-import.js';
import { throwIfAborted, type AdapterHooks } from './types.js';

export interface OdsSheetInput {
  name: string;
  columns: Column[];
  rows: string[][];
  source?: SheetSourceMetadata;
}

const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" ' +
  'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" ' +
  'office:version="1.2"';

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r/g, '&#13;');
}

function escAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

const CURRENCY_CODES: Record<string, string> = {
  '€': 'EUR',
  $: 'USD',
  '£': 'GBP',
  '¥': 'JPY',
  '₹': 'INR',
  'CHF ': 'CHF',
};

function cellXml(raw: string, col: Column, ref: { styleName?: string | undefined }): string {
  const v = (raw ?? '').trim();
  const styleAttr = ref.styleName ? ` table:style-name="${ref.styleName}"` : '';
  if (v === '') return `<table:table-cell${styleAttr}/>`;
  switch (col.type) {
    case 'number':
    case 'currency': {
      const n = parseNumber(v);
      if (n !== null) {
        if (col.type === 'currency') {
          const code = CURRENCY_CODES[(col.currencySymbol ?? '€').trim()] ?? 'EUR';
          return `<table:table-cell office:value-type="currency" office:currency="${code}" office:value="${n}"><text:p>${escXml(String(n))}</text:p></table:table-cell>`;
        }
        if (col.percent) {
          return `<table:table-cell office:value-type="percentage" office:value="${n}"><text:p>${escXml(v)}</text:p></table:table-cell>`;
        }
        return `<table:table-cell office:value-type="float" office:value="${n}"><text:p>${escXml(String(n))}</text:p></table:table-cell>`;
      }
      break;
    }
    case 'date': {
      const d = parseDate(v);
      if (d) {
        const iso = d.toISOString();
        const isMidnight =
          d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
        const dateValue = isMidnight ? iso.slice(0, 10) : iso.slice(0, 19);
        return `<table:table-cell${styleAttr} office:value-type="date" office:date-value="${dateValue}"><text:p>${escXml(dateValue)}</text:p></table:table-cell>`;
      }
      break;
    }
    case 'boolean': {
      const b = parseBoolean(v);
      if (b !== null) {
        return `<table:table-cell office:value-type="boolean" office:boolean-value="${b}"><text:p>${b ? 'TRUE' : 'FALSE'}</text:p></table:table-cell>`;
      }
      break;
    }
    default:
      break;
  }
  return `<table:table-cell office:value-type="string"><text:p>${escXml(raw)}</text:p></table:table-cell>`;
}

interface PreparedSheet {
  name: string;
  xml: string;
}

async function buildSheetXml(
  sheet: OdsSheetInput,
  sheetName: string,
  hooks: AdapterHooks | undefined,
  progress: { done: number; total: number },
): Promise<string> {
  const { columns, rows } = sheet;
  const hasDateCol = columns.some((c) => c.type === 'date');
  const dateStyle = hasDateCol ? 'date1' : undefined;

  // Trim trailing empty columns per row; find last content row.
  const trimmedRows = rows.map((row) => {
    let last = -1;
    for (let i = 0; i < columns.length; i++) {
      if ((row[i] ?? '') !== '') last = i;
    }
    return { cells: row.slice(0, last + 1), empty: last < 0 };
  });
  let lastContentRow = -1;
  trimmedRows.forEach((r, i) => {
    if (!r.empty) lastContentRow = i;
  });

  let xml = `<table:table table:name="${escAttr(sheetName)}">`;
  // Header row (always present when there are columns; a sheet with
  // columns but no data still gets its header, mirroring XLSX export).
  if (columns.length > 0) {
    xml += '<table:table-row>';
    for (const col of columns) {
      xml += `<table:table-cell office:value-type="string"><text:p>${escXml(col.label)}</text:p></table:table-cell>`;
    }
    xml += '</table:table-row>';
  }

  const emitCells = (cells: string[]): string => {
    let out = '';
    let emptyRun = 0;
    const flush = () => {
      if (emptyRun > 0) {
        out += emptyRun > 1
          ? `<table:table-cell table:number-columns-repeated="${emptyRun}"/>`
          : '<table:table-cell/>';
        emptyRun = 0;
      }
    };
    for (let ci = 0; ci < cells.length; ci++) {
      const raw = cells[ci] ?? '';
      if (raw.trim() === '') {
        emptyRun++;
        continue;
      }
      flush();
      out += cellXml(raw, columns[ci]!, { styleName: columns[ci]!.type === 'date' ? dateStyle : undefined });
    }
    flush();
    return out;
  };

  let i = 0;
  while (i <= lastContentRow) {
    throwIfAborted(hooks?.signal);
    const current = trimmedRows[i]!;
    if (current.empty) {
      // Compress a run of empty rows into one repeated row element.
      let run = 1;
      while (i + run <= lastContentRow && trimmedRows[i + run]!.empty) run++;
      xml += run > 1
        ? `<table:table-row table:number-rows-repeated="${run}"/>`
        : '<table:table-row/>';
      i += run;
      continue;
    }
    xml += `<table:table-row>${emitCells(current.cells)}</table:table-row>`;
    i++;
    if (i % 5000 === 0) {
      hooks?.onProgress?.({ done: progress.done + i, total: progress.total });
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  xml += '</table:table>';
  return xml;
}

function manifestXml(sheetCount: number): string {
  return (
    XML_DECL +
    `<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">` +
    `<manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${ODS_MIME}"/>` +
    `<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>` +
    `<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>` +
    `<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>` +
    `</manifest:manifest>`
  );
}

function stylesXml(): string {
  return (
    XML_DECL +
    `<office:document-styles ${NS}><office:styles/></office:document-styles>`
  );
}

function metaXml(): string {
  const now = new Date().toISOString().slice(0, 19);
  return (
    XML_DECL +
    `<office:document-meta ${NS}><office:meta>` +
    `<meta:generator>SheetSlicer</meta:generator>` +
    `<meta:creation-date>${now}</meta:creation-date>` +
    `<meta:date>${now}</meta:date>` +
    `</office:meta></office:document-meta>`
  );
}

/**
 * Generates a complete .ods package. Sheet names are sanitised and
 * de-duplicated here as a final guarantee (Excel rules, shared with
 * the XLSX writer). The mimetype entry is written FIRST and STORED
 * (level 0), as the ODF specification requires.
 */
export async function generateOds(
  sheets: OdsSheetInput[],
  hooks?: AdapterHooks,
): Promise<Uint8Array> {
  const effective = sheets.length > 0
    ? sheets
    : [{ name: 'SheetSlicer data', columns: [] as Column[], rows: [] as string[][] }];

  const usedNames: { id: string; name: string }[] = [];
  const sheetNames = effective.map((s, i) => {
    const name = uniqueSheetName(sanitizeSheetName(s.name || 'SheetSlicer data'), usedNames);
    usedNames.push({ id: String(i), name });
    return name;
  });

  const hasDates = effective.some((s) => s.columns.some((c) => c.type === 'date'));
  const automaticStyles = hasDates
    ? `<office:automatic-styles><number:date-style style:name="date1">` +
      `<number:year number:style="long"/><number:text>-</number:text>` +
      `<number:month number:style="long"/><number:text>-</number:text>` +
      `<number:day number:style="long"/></number:date-style></office:automatic-styles>`
    : '<office:automatic-styles/>';

  const totalRows = effective.reduce((sum, s) => sum + s.rows.length, 0);
  let doneRows = 0;
  const sheetXmlParts: string[] = [];
  for (let si = 0; si < effective.length; si++) {
    throwIfAborted(hooks?.signal);
    const part = await buildSheetXml(effective[si]!, sheetNames[si]!, hooks, {
      done: doneRows,
      total: totalRows,
    });
    sheetXmlParts.push(part);
    doneRows += effective[si]!.rows.length;
    hooks?.onProgress?.({ done: doneRows, total: totalRows });
  }

  const contentXml =
    XML_DECL +
    `<office:document-content ${NS}>` +
    automaticStyles +
    `<office:body><office:spreadsheet>` +
    sheetXmlParts.join('') +
    `</office:spreadsheet></office:body></office:document-content>`;

  const files: Zippable = {
    // ODF: mimetype FIRST and uncompressed (STORED, level 0).
    mimetype: [strToU8(ODS_MIME), { level: 0 }],
    'META-INF/manifest.xml': strToU8(manifestXml(effective.length)),
    'content.xml': strToU8(contentXml),
    'styles.xml': strToU8(stylesXml()),
    'meta.xml': strToU8(metaXml()),
  };
  throwIfAborted(hooks?.signal);
  return zipSync(files, { level: 6 });
}
