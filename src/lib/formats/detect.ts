/**
 * Format detection (0.5.0 Fase 1) — docs/0.5.0-ARCHITECTURE-PLAN.md §3.4.
 *
 * Pure and DOM-free so it unit-tests in Node. Ranks candidates from
 * (strongest first): ZIP entry sniffing → content sniffing → extension/
 * MIME → delimiter scoring. Ambiguity is NOT resolved silently: callers
 * (the Fase 6 wizard) receive the full ranked list. Registration state
 * plays no role here — detection knows all six target formats even
 * before their adapters land.
 */
import { unzip } from 'fflate';
import { detectDelimiter } from '../csv.js';
import type { FormatId } from '../types.js';

export type DetectionConfidence = 'high' | 'medium' | 'low';

export interface FormatCandidate {
  format: FormatId;
  confidence: DetectionConfidence;
  /** Machine-readable why (also asserted in tests). */
  reason:
    | 'zip-workbook'
    | 'zip-ods'
    | 'content-json'
    | 'content-xml'
    | 'extension'
    | 'mime'
    | 'delimiter-tab'
    | 'delimiter-text'
    | 'legacy-txt';
}

export interface DetectInput {
  fileName: string;
  mimeType?: string;
  /** First bytes of the file (≥ a few KB); sniffing degrades gracefully without. */
  head?: Uint8Array;
  /** ZIP entry names when known (see `sniffZipEntries`); null = not a zip / unknown. */
  zipEntries?: readonly string[] | null;
}

const EXTENSION_FORMATS: Record<string, FormatId> = {
  csv: 'csv',
  tsv: 'tsv',
  tab: 'tsv',
  xlsx: 'xlsx',
  xlsm: 'xlsx',
  ods: 'ods',
  json: 'json',
  xml: 'xml',
};

const MIME_FORMATS: [string, FormatId][] = [
  ['spreadsheetml.sheet', 'xlsx'],
  ['opendocument.spreadsheet', 'ods'],
  ['application/json', 'json'],
  ['text/json', 'json'],
  ['text/xml', 'xml'],
  ['application/xml', 'xml'],
  ['text/csv', 'csv'],
  ['text/tab-separated-values', 'tsv'],
];

const CONFIDENCE_RANK: Record<DetectionConfidence, number> = { high: 3, medium: 2, low: 1 };

function extensionOf(fileName: string): string {
  const m = fileName.toLowerCase().match(/\.([a-z0-9]+)(?:\?.*)?$/);
  return m ? m[1]! : '';
}

const headDecoder = new TextDecoder('utf-8', { fatal: false });

/** Decodes a head sniff: BOM stripped, leading whitespace removed. */
function sniffText(head?: Uint8Array): string {
  if (!head || head.length === 0) return '';
  let text: string;
  try {
    text = headDecoder.decode(head);
  } catch {
    return '';
  }
  return text.replace(/^\uFEFF/, '').replace(/^\s+/, '');
}

/**
 * Lists ZIP entry names WITHOUT inflating payloads (fflate filter
 * rejects every file), so probing a 100 MB workbook stays cheap and a
 * zip-bomb archive is classified — not extracted — here.
 * Returns null when the bytes are not a readable ZIP.
 */
export async function sniffZipEntries(data: Uint8Array): Promise<string[] | null> {
  if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) return null;
  const names: string[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      unzip(
        data,
        { filter: (file) => ((names.push(file.name), false)) },
        (err) => (err ? reject(err) : resolve()),
      );
    });
  } catch {
    return null;
  }
  return names;
}

/** ZIP magic check (`PK\x03\x04` local file header). */
export function hasZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Ranked format candidates for one file. Empty when nothing matches —
 * the caller shows a plain-language "unsupported" message.
 */
export function detectFormat(input: DetectInput): FormatCandidate[] {
  const byFormat = new Map<FormatId, FormatCandidate>();
  const consider = (format: FormatId, confidence: DetectionConfidence, reason: FormatCandidate['reason']) => {
    const existing = byFormat.get(format);
    if (!existing || CONFIDENCE_RANK[confidence] > CONFIDENCE_RANK[existing.confidence]) {
      byFormat.set(format, { format, confidence, reason });
    }
  };

  // 1. ZIP package sniffing (content wins over any filename).
  const entries = input.zipEntries ?? null;
  if (entries) {
    if (entries.includes('xl/workbook.xml')) consider('xlsx', 'high', 'zip-workbook');
    if (entries.includes('META-INF/manifest.xml')) consider('ods', 'high', 'zip-ods');
  }

  // 2. Text content sniffing.
  const text = sniffText(input.head);
  if (text.startsWith('[') || text.startsWith('{')) consider('json', 'medium', 'content-json');
  else if (/^<[A-Za-z?!]/.test(text)) consider('xml', 'medium', 'content-xml');

  // 3. Extension + MIME (legacy .txt stays CSV at low confidence,
  //    preserving the 0.4.0 "txt opens as CSV" behaviour).
  const ext = extensionOf(input.fileName);
  if (ext === 'txt') {
    consider('csv', 'low', 'legacy-txt');
  } else if (EXTENSION_FORMATS[ext]) {
    const f = EXTENSION_FORMATS[ext]!;
    consider(f, f === 'csv' || f === 'tsv' ? 'medium' : 'high', 'extension');
  }
  const mime = (input.mimeType ?? '').toLowerCase();
  if (mime.includes('csv') && !mime.includes('tab-separated')) consider('csv', 'medium', 'mime');
  for (const [needle, f] of MIME_FORMATS) {
    if (mime.includes(needle)) consider(f, 'medium', 'mime');
  }

  // 4. Delimiter scoring for otherwise-unmarked text. Tab-heavy text
  //    with a .tsv/.tab name was already handled above; here scoring
  //    can still surface TSV vs CSV as a medium candidate.
  if (text.length > 0 && !text.startsWith('<') && !text.startsWith('[') && !text.startsWith('{')) {
    const delim = detectDelimiter(text);
    if (delim === '\t') consider('tsv', 'medium', 'delimiter-tab');
    else consider('csv', 'medium', 'delimiter-text');
  }

  const priority: Record<FormatId, number> = { xlsx: 0, ods: 1, json: 2, xml: 3, tsv: 4, csv: 5 };
  // At equal confidence, hard content evidence (ZIP structure) beats a
  // filename claim — a renamed file must not outvote its own package.
  const reasonRank: Record<FormatCandidate['reason'], number> = {
    'zip-workbook': 0,
    'zip-ods': 0,
    'content-json': 1,
    'content-xml': 1,
    extension: 2,
    mime: 3,
    'delimiter-tab': 4,
    'delimiter-text': 4,
    'legacy-txt': 5,
  };
  return [...byFormat.values()].sort(
    (a, b) =>
      CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence] ||
      reasonRank[a.reason] - reasonRank[b.reason] ||
      priority[a.format] - priority[b.format],
  );
}

/** Top candidate, or null when the file matches nothing supported. */
export function primaryFormat(input: DetectInput): FormatCandidate | null {
  return detectFormat(input)[0] ?? null;
}
