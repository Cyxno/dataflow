/**
 * Fase 8: adapter errors/warnings honour the UI locale.
 * EN defaults stay byte-identical (covered by the per-adapter suites);
 * here we pin NL/DE behaviour for the user-visible paths.
 */
import { describe, expect, it } from 'vitest';
import { JsonImportAdapter } from './json-adapter.js';
import { OdsImportAdapter } from './ods-adapter.js';
import { XmlImportAdapter } from './xml-adapter.js';
import { listXlsxSheets } from '../xlsx-import.js';
import '../locales/register-for-tests.js';

describe('adapter localization (Fase 8)', () => {
  it('JSON errors and warnings follow the locale option', async () => {
    const json = new JsonImportAdapter();
    await expect(
      json.parse({ fileName: 'x.json', text: '{bad', options: { locale: 'nl' } }),
    ).rejects.toThrow(/Ongeldige JSON/);

    const truncated = await json.parse({
      fileName: 'x.json',
      text: '[{"a":{"b":{"c":{"d":1}}}}]',
      options: { locale: 'de', maxDepth: 1 },
    });
    expect(truncated.warnings.join(' ')).toContain('überschritt');
  });

  it('XML refusals and warnings follow the locale option', async () => {
    const xml = new XmlImportAdapter();
    await expect(
      xml.parse({
        fileName: 'x.xml',
        text: '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><r>&xxe;</r>',
        options: { locale: 'nl' },
      }),
    ).rejects.toThrow(/entiteiten/);

    const commented = await xml.parse({
      fileName: 'x.xml',
      text: '<root><!-- hi --><item><id>1</id></item></root>',
      options: { locale: 'de' },
    });
    expect(commented.warnings.join(' ')).toContain('XML-Kommentare werden nicht importiert');
  });

  it('ODS errors follow the locale option', async () => {
    const ods = new OdsImportAdapter();
    await expect(
      ods.parse({
        fileName: 'x.ods',
        data: new TextEncoder().encode('not a zip'),
      }),
    ).rejects.toThrow(/OpenDocument spreadsheet/);

    await expect(
      ods.parse({
        fileName: 'x.ods',
        data: new TextEncoder().encode('not a zip'),
        options: { locale: 'nl' },
      }),
    ).rejects.toThrow(/OpenDocument-spreadsheet/);
  });

  it('XLSX import errors follow the locale argument', () => {
    expect(() => listXlsxSheets(new TextEncoder().encode('nope'), 'de')).toThrow(/Excel-Arbeitsmappe/);
    expect(() => listXlsxSheets(new TextEncoder().encode('nope'))).toThrow(/Excel workbook/);
  });
});
