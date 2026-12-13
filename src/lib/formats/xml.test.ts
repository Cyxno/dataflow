/**
 * Fase 4: XML adapter contract, round-trip and security tests.
 */
import { describe, expect, it } from 'vitest';
import { detectType } from '../data-engine.js';
import { storedRecordToWorkbook, storedToWorkbook, workbookToStored } from '../storage.js';
import type { Column, Workbook } from '../types.js';
import { uid } from '../types.js';
import {
  ensureXmlAdaptersRegistered,
  XmlExportAdapter,
  XmlImportAdapter,
} from './xml-adapter.js';
import { getExportAdapter, getImportAdapter } from './registry.js';
import {
  FormatExportError,
  FormatImportError,
  ImportCancelledError,
  type ImportSheetResult,
} from './types.js';

const importer = new XmlImportAdapter();
const exporter = new XmlExportAdapter();
const enc = (s: string) => new TextEncoder().encode(s);

const CUSTOMERS = `<?xml version="1.0" encoding="UTF-8"?>
<customers>
  <customer id="1">
    <name>Alice</name>
    <address>
      <city>Amsterdam</city>
    </address>
  </customer>
  <customer id="2">
    <name>Bob</name>
    <address>
      <city>Rotterdam</city>
    </address>
  </customer>
</customers>`;

function columnsFromResult(sheet: ImportSheetResult): Column[] {
  return sheet.labels.map((label, ci) => {
    const detected = detectType(sheet.dataRows.map((r) => r[ci] ?? ''));
    const src = sheet.columnSources?.[ci];
    return {
      id: uid(),
      label,
      type: detected.type,
      visible: true,
      width: 120,
      ...(src ? { sourcePath: src.path, sourceKind: src.kind } : {}),
    };
  });
}

async function importXml(text: string, options?: unknown): Promise<ImportSheetResult> {
  const result = await importer.parse({ fileName: 'data.xml', text, options });
  return result.sheets[0]!;
}

describe('XML import', () => {
  it('imports repeated record elements with attributes and nesting', async () => {
    const sheet = await importXml(CUSTOMERS);
    expect(sheet.labels).toEqual(['@id', 'name', 'address.city']);
    expect(sheet.dataRows).toEqual([
      ['1', 'Alice', 'Amsterdam'],
      ['2', 'Bob', 'Rotterdam'],
    ]);
    expect(sheet.source).toMatchObject({
      format: 'xml',
      rootElement: 'customers',
      recordElement: 'customer',
      attributePrefix: '@',
    });
    expect(sheet.columnSources).toEqual([
      { path: '@id', kind: 'attribute' },
      { path: 'name', kind: 'value' },
      { path: 'address.city', kind: 'value' },
    ]);
  });

  it('probes record candidates with counts and recommends repeated elements', async () => {
    const probe = await importer.probe({
      fileName: 'customers.xml',
      bytes: enc(CUSTOMERS).buffer as ArrayBuffer,
    });
    expect(probe.format).toBe('xml');
    expect(probe.recordCandidates).toContain('customer');
    expect(probe.recordCandidateCounts?.customer).toBe(2);
    expect(probe.warnings.join(' ')).toContain('2 records');
  });

  it('honours an explicit recordPath and the root-as-record choice', async () => {
    const nested = await importXml(
      '<shop><orders><order><id>1</id></order><order><id>2</id></order></orders></shop>',
      { recordPath: 'orders/order' },
    );
    expect(nested.labels).toEqual(['id']);
    expect(nested.dataRows).toEqual([['1'], ['2']]);
    expect(nested.source?.recordElement).toBe('order');

    const rootRec = await importXml('<customer id="9"><name>Solo</name></customer>', {
      recordPath: '',
    });
    expect(rootRec.labels).toEqual(['@id', 'name']);
    expect(rootRec.dataRows).toEqual([['9', 'Solo']]);
  });

  it('preserves namespaces in names and captures declarations as metadata', async () => {
    const sheet = await importXml(
      '<ns:customers xmlns:ns="https://example.com/ns" xmlns="https://example.com/default">' +
        '<ns:customer ns:code="A1"><ns:name>Alice</ns:name><city>Amsterdam</city></ns:customer>' +
        '</ns:customers>',
    );
    expect(sheet.labels).toContain('@ns:code');
    expect(sheet.labels).toContain('ns:name');
    expect(sheet.source?.rootElement).toBe('ns:customers');
    expect(sheet.source?.namespaces).toEqual([
      { prefix: 'ns', uri: 'https://example.com/ns' },
      { prefix: '', uri: 'https://example.com/default' },
    ]);
  });

  it('decodes predefined entities, numeric refs, and merges CDATA as text', async () => {
    const sheet = await importXml(
      '<root><item><desc>Fish &amp; Chips &lt;3 &#65;&#x42;</desc><note><![CDATA[a < b && c]]></note></item></root>',
    );
    expect(sheet.labels).toEqual(['desc', 'note']);
    expect(sheet.dataRows[0]).toEqual(['Fish & Chips <3 AB', 'a < b && c']);
  });

  it('keeps repeated child elements as JSON cells and empty elements as empty cells', async () => {
    const sheet = await importXml(
      '<root><item><id>1</id><tag>x</tag><tag>y</tag><empty/></item></root>',
    );
    expect(sheet.labels).toEqual(['id', 'tag', 'empty']);
    expect(sheet.dataRows).toEqual([['1', '["x","y"]', '']]);
    expect(sheet.columnSources?.[1]).toEqual({ path: 'tag', kind: 'json' });
  });

  it('supports mixed content via #text and drops formatting whitespace', async () => {
    const sheet = await importXml(
      '<root>\n  <item lang="nl">Hallo <b>wereld</b></item>\n</root>',
    );
    expect(sheet.labels).toContain('@lang');
    expect(sheet.columnSources?.find((c) => c.path === '#text')?.kind).toBe('text');
    const flat = Object.fromEntries(sheet.labels.map((l, i) => [l, sheet.dataRows[0]![i]]));
    // Formatting whitespace between elements is dropped, but real mixed
    // text (incl. its trailing space before <b>) is preserved verbatim.
    expect(flat['#text'] ?? '').toBe('Hallo ');
  });

  it('supports a custom attribute prefix end-to-end', async () => {
    const sheet = await importXml('<root><item id="7"><name>A</name></item></root>', {
      attributePrefix: 'attr_',
    });
    expect(sheet.labels).toEqual(['attr_id', 'name']);
    expect(sheet.columnSources?.[0]).toEqual({ path: 'attr_id', kind: 'attribute' });
    expect(sheet.source?.attributePrefix).toBe('attr_');
  });

  it('supports custom separators and depth truncation with warnings', async () => {
    const sheet = await importXml('<root><item><a><b><c>deep</c></b></a></item></root>', {
      separator: '_',
      maxDepth: 1,
    });
    expect(sheet.labels).toEqual(['a']);
    expect(sheet.dataRows[0]).toEqual(['{"b":{"c":"deep"}}']);
  });

  it('warns that comments are not imported', async () => {
    const result = await importer.parse({
      fileName: 'c.xml',
      text: '<root><!-- hi --><item><id>1</id></item></root>',
    });
    expect(result.warnings.join(' ')).toContain('comments are not imported');
  });

  it('honours cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      importer.parse({ fileName: 'x.xml', text: CUSTOMERS }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(ImportCancelledError);
  });

  it('validates options', async () => {
    await expect(
      importer.parse({ fileName: 'x.xml', text: CUSTOMERS, options: { separator: '::' } }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(
      importer.parse({ fileName: 'x.xml', text: CUSTOMERS, options: { attributePrefix: 'a b' } }),
    ).rejects.toBeInstanceOf(FormatImportError);
    await expect(
      importer.parse({ fileName: 'x.xml', text: CUSTOMERS, options: { recordPath: 'nope/deep' } }),
    ).rejects.toThrow(/No element exists/);
  });
});

describe('XML security', () => {
  const payloads: [string, RegExp][] = [
    [
      '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><r>&xxe;</r>',
      /entities/i,
    ],
    [
      '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "xxxxxxxxxx"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]><r>&c;</r>',
      /entities/i,
    ],
    [
      '<?xml version="1.0"?><!DOCTYPE r SYSTEM "https://example.invalid/evil.dtd"><r><item>1</item></r>',
      /external DTD/i,
    ],
    [
      '<?xml version="1.0"?><!DOCTYPE r PUBLIC "-//X//DTD//EN" "https://example.invalid/x.dtd"><r><item>1</item></r>',
      /external DTD/i,
    ],
  ];

  for (const [xml, pattern] of payloads) {
    it(`refuses hostile DOCTYPE payload (${pattern})`, async () => {
      const start = Date.now();
      await expect(importer.parse({ fileName: 'evil.xml', text: xml })).rejects.toThrow(pattern);
      expect(Date.now() - start).toBeLessThan(2000);
    });
  }

  it('rejects malformed XML with line/column', async () => {
    await expect(
      importer.parse({ fileName: 'bad.xml', text: '<root><item></root>' }),
    ).rejects.toThrow(/line 1, column/);
    await expect(importer.parse({ fileName: 'bad.xml', text: 'not xml at all' })).rejects.toBeInstanceOf(
      FormatImportError,
    );
  });

  it('survives extreme nesting within caps', async () => {
    let text = '<leaf>x</leaf>';
    for (let i = 0; i < 600; i++) text = `<n${i}>${text}</n${i}>`;
    // Validator/parser nesting caps reject this cleanly (typed error, no crash).
    await expect(importer.parse({ fileName: 'deep.xml', text })).rejects.toBeInstanceOf(
      FormatImportError,
    );
    // Moderate nesting imports with depth truncation instead of crashing.
    let ok = '<leaf>x</leaf>';
    for (let i = 0; i < 40; i++) ok = `<n>${ok}</n>`;
    const sheet = await importXml(`<root><item>${ok}</item></root>`);
    expect(sheet.labels.length).toBeGreaterThan(0);
  });

  it('handles very large element counts (20k records) quickly', async () => {
    const items = Array.from(
      { length: 20_000 },
      (_, i) => `<item><id>${i}</id><name>row-${i}</name></item>`,
    ).join('');
    const t0 = Date.now();
    const sheet = await importXml(`<root>${items}</root>`);
    const ms = Date.now() - t0;
    expect(sheet.dataRows).toHaveLength(20_000);
    expect(sheet.dataRows[19_999]).toEqual(['19999', 'row-19999']);
    console.log(`[xml 20k records] parse=${ms}ms`);
  }, 30_000);
});

describe('XML export', () => {
  const col = (label: string, extra: Partial<Column> = {}): Column => ({
    id: uid(),
    label,
    type: 'text',
    visible: true,
    width: 100,
    ...extra,
  });

  it('serialises attributes, nesting and namespaces with a declaration', async () => {
    const blob = await exporter.build(
      [
        {
          name: 'Data',
          columns: [
            col('@id', { sourceKind: 'attribute' }),
            col('name'),
            col('address.city', { sourcePath: 'address.city' }),
          ],
          rows: [['1', 'Alice & Co', 'Amsterdam']],
          source: {
            format: 'xml',
            rootElement: 'customers',
            recordElement: 'customer',
            namespaces: [{ prefix: 'ns', uri: 'https://example.com/ns' }],
          },
        },
      ],
      { format: 'xml' },
    );
    const text = await blob.text();
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(text).toContain('<customers>');
    expect(text).toContain('<customer id="1">');
    expect(text).toContain('<name>Alice &amp; Co</name>');
    expect(text).toContain('<address>');
    expect(text).toContain('<city>Amsterdam</city>');
  });

  it('escapes text and attributes (no XML injection from values or labels)', async () => {
    const warnings: string[] = [];
    const blob = await exporter.build(
      [
        {
          name: 'D',
          columns: [
            col('@evil"attr', { sourceKind: 'attribute' }),
            col('bad</script><x'),
            col('note'),
          ],
          rows: [['v" onload="alert(1)', 'a<b>&"\'', 'line1\nline2\ttab']],
        },
      ],
      { format: 'xml', rootElement: 'root', recordElement: 'item' },
      { onWarning: (m) => warnings.push(m) },
    );
    const text = await blob.text();
    expect(text).not.toContain('onload="alert(1)"');
    expect(text).not.toContain('</script>');
    expect(text).toContain('&lt;');
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('honours compact output and empty-value modes', async () => {
    const sheet = {
      name: 'D',
      columns: [col('a'), col('b')],
      rows: [['1', '']],
    };
    const compactEmpty = await exporter.build([sheet], {
      format: 'xml',
      rootElement: 'r',
      recordElement: 'i',
      pretty: false,
      emptyAs: 'empty',
    });
    expect(await compactEmpty.text()).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><r><i><a>1</a><b/></i></r>',
    );

    const omit = await exporter.build([sheet], {
      format: 'xml',
      rootElement: 'r',
      recordElement: 'i',
      pretty: false,
      emptyAs: 'omit',
    });
    expect(await omit.text()).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><r><i><a>1</a></i></r>',
    );
  });

  it('defaults empty handling by provenance (xml → empty element)', async () => {
    const sheet = {
      name: 'D',
      columns: [col('a')],
      rows: [['']],
      source: { format: 'xml', rootElement: 'r', recordElement: 'i' } as const,
    };
    const text = await (await exporter.build([sheet], { format: 'xml', pretty: false })).text();
    expect(text).toContain('<a/>');
  });

  it('wraps multiple sheets in sheet elements', async () => {
    const blob = await exporter.build(
      [
        { name: 'Customers', columns: [col('name')], rows: [['Alice']] },
        { name: 'Orders', columns: [col('id')], rows: [['42']] },
      ],
      { format: 'xml', rootElement: 'book', recordElement: 'row', pretty: false },
    );
    const text = await blob.text();
    expect(text).toContain('<Customers><row><name>Alice</name></row></Customers>');
    expect(text).toContain('<Orders><row><id>42</id></row></Orders>');
  });

  it('declares unknown namespace prefixes with a generated URN and warning', async () => {
    const warnings: string[] = [];
    const blob = await exporter.build(
      [
        {
          name: 'D',
          columns: [col('zz:name', { sourcePath: 'zz:name' })],
          rows: [['Alice']],
        },
      ],
      { format: 'xml', rootElement: 'r', recordElement: 'i', pretty: false },
      { onWarning: (m) => warnings.push(m) },
    );
    const text = await blob.text();
    expect(text).toContain('xmlns:zz="urn:dataflow:namespace:zz"');
    expect(text).toContain('<zz:name>Alice</zz:name>');
    expect(warnings.join(' ')).toContain('zz');
  });

  it('imports files written with the legacy SheetSlicer namespace URN', async () => {
    // Files exported by SheetSlicer 0.5.0 carry generated URNs of the form
    // urn:sheetslicer:namespace:<prefix>. The DataFlow exporter writes
    // urn:dataflow:namespace:<prefix> instead; the importer must accept
    // both (URIs are provenance metadata, never a gate).
    const legacy =
      '<?xml version="1.0"?>\n' +
      '<root xmlns:zz="urn:sheetslicer:namespace:zz">' +
      '<item><zz:name>Alice</zz:name></item><item><zz:name>Bob</zz:name></item></root>';
    const result = await importer.parse({ fileName: 'legacy.xml', text: legacy });
    expect(result.sheets).toHaveLength(1);
    const flat = JSON.stringify(result.sheets[0]);
    expect(flat).toContain('Alice');
    expect(flat).toContain('Bob');
    expect(result.sheets[0]?.source?.namespaces).toContainEqual({
      prefix: 'zz',
      uri: 'urn:sheetslicer:namespace:zz',
    });
  });

  it('rejects empty exports and honours cancellation', async () => {
    await expect(exporter.build([], { format: 'xml' })).rejects.toBeInstanceOf(FormatExportError);
    const controller = new AbortController();
    controller.abort();
    await expect(
      exporter.build(
        [{ name: 'D', columns: [col('a')], rows: [['1']] }],
        { format: 'xml' },
        { signal: controller.signal },
      ),
    ).rejects.toBeInstanceOf(ImportCancelledError);
  });
});

describe('XML round-trips', () => {
  async function roundTrip(text: string, options?: unknown): Promise<string> {
    const result = await importer.parse({ fileName: 'rt.xml', text, options });
    const sheet = result.sheets[0]!;
    const columns = columnsFromResult(sheet);
    const blob = await exporter.build(
      [{ name: sheet.name, columns, rows: sheet.dataRows, ...(sheet.source ? { source: sheet.source } : {}) }],
      { format: 'xml' },
    );
    return blob.text();
  }

  async function reimport(text: string): Promise<ImportSheetResult> {
    return importXml(text);
  }

  it('customers example round-trips semantically (attrs, nesting, repeated)', async () => {
    const xml = await roundTrip(CUSTOMERS);
    const back = await reimport(xml);
    expect(back.labels).toEqual(['@id', 'name', 'address.city']);
    expect(back.dataRows).toEqual([
      ['1', 'Alice', 'Amsterdam'],
      ['2', 'Bob', 'Rotterdam'],
    ]);
    expect(back.source).toMatchObject({ rootElement: 'customers', recordElement: 'customer' });
  });

  it('namespaces, repeated elements, empty elements and CDATA survive semantically', async () => {
    const source =
      '<ns:root xmlns:ns="https://example.com/ns"><ns:item ns:code="A1">' +
      '<name>A &amp; B</name><tag>x</tag><tag>y</tag><note><![CDATA[raw <text>]]></note><empty/>' +
      '</ns:item></ns:root>';
    const xml = await roundTrip(source);
    expect(xml).toContain('xmlns:ns="https://example.com/ns"');
    const back = await reimport(xml);
    const byLabel = Object.fromEntries(back.labels.map((l, i) => [l, back.dataRows[0]![i]]));
    expect(byLabel['@ns:code']).toBe('A1');
    expect(byLabel['name']).toBe('A & B');
    expect(byLabel['tag']).toBe('["x","y"]');
    expect(byLabel['note']).toBe('raw <text>');
    expect(byLabel['empty']).toBe('');
  });

  it('special characters and unicode survive export escaping', async () => {
    const source =
      '<root><item><desc>café ☕ &lt;tag&gt; &amp; "quotes"</desc></item></root>';
    const xml = await roundTrip(source);
    const back = await reimport(xml);
    expect(back.dataRows[0]).toEqual(['café ☕ <tag> & "quotes"']);
  });

  it('documented: comments, mixed-content order and CDATA boundaries are not preserved', async () => {
    const xml = await roundTrip(
      '<root><!-- c --><item><note><![CDATA[only text]]></note></item></root>',
    );
    // CDATA comes back as ordinary escaped text (same characters).
    expect(xml).toContain('<note>only text</note>');
    expect(xml).not.toContain('<![CDATA[');
    expect(xml).not.toContain('<!--');
  });
});

describe('XML metadata persistence & registry', () => {
  it('source metadata survives the storage round-trip', () => {
    const wb: Workbook = {
      id: 'wb-xml',
      name: 'xmlwb',
      sheets: [
        {
          id: 'sh1',
          name: 'Data',
          dataset: {
            id: 'ds1',
            name: 'xmlwb',
            columns: [
              {
                id: 'c1',
                label: '@id',
                type: 'number',
                visible: true,
                width: 80,
                sourcePath: '@id',
                sourceKind: 'attribute',
              },
            ],
            rows: [['1']],
          },
          frozenColumnIds: [],
          source: {
            format: 'xml',
            rootElement: 'customers',
            recordElement: 'customer',
            attributePrefix: '@',
            namespaces: [{ prefix: 'ns', uri: 'https://example.com/ns' }],
          },
        },
      ],
      activeSheetId: 'sh1',
      createdAt: 1,
      updatedAt: 2,
    };
    const revived = JSON.parse(JSON.stringify(workbookToStored(wb)));
    const back = storedToWorkbook(storedRecordToWorkbook(revived)!);
    expect(back.sheets[0]!.source).toEqual({
      format: 'xml',
      rootElement: 'customers',
      recordElement: 'customer',
      attributePrefix: '@',
      namespaces: [{ prefix: 'ns', uri: 'https://example.com/ns' }],
    });
    expect(back.sheets[0]!.dataset.columns[0]).toMatchObject({
      sourcePath: '@id',
      sourceKind: 'attribute',
    });
  });

  it('registers lazily into the shared registry', async () => {
    await ensureXmlAdaptersRegistered();
    expect(getImportAdapter('xml')).toBeInstanceOf(XmlImportAdapter);
    expect(getExportAdapter('xml')).toBeInstanceOf(XmlExportAdapter);
    // Idempotent: a second call must not throw duplicate-registration.
    await ensureXmlAdaptersRegistered();
  });
});
