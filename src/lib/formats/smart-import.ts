/**
 * Smart Import Detection (0.8.0) — reusable grid-structure detection.
 *
 * Pure and DOM-free: given a value grid (`string[][]`, as produced by
 * the XLSX/ODS/CSV parsers) plus optional merged-range metadata, this
 * module decides:
 *   1. the content bounds (first/last row/column with an actual value —
 *      formatting-only cells never count as content),
 *   2. where a table's header row most plausibly is (scored candidates,
 *      titles/metadata above it are preamble, not records),
 *   3. whether one grid holds several separate tables (blocks split by
 *      blank rows whose restart looks like a new header).
 *
 * This module invents no values: it only selects a sub-grid and a
 * header row. Labels still go through `dedupeLabels` exactly like the
 * pre-0.8.0 `splitHeader` path (duplicate → ` (2)`, empty → `Column N`).
 *
 * Confidence model (see docs/SMART-IMPORT.md for the full description):
 *   score ≥ 0.78 → 'high'   · score ≥ 0.52 → 'medium' · otherwise 'low'
 * Adapters auto-apply high/medium decisions and surface low-confidence
 * ones to the user (the import wizard shows the detected header row and
 * lets the user override it before anything is imported).
 */
import { dedupeLabels } from '../data-engine.js';
import { translate, type Locale } from '../i18n.js';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/** 0-based inclusive rectangle in parsed-grid coordinates. */
export interface MergedRange {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export type SmartConfidence = 'high' | 'medium' | 'low';

export interface HeaderCandidate {
  /** 0-based row index in the ORIGINAL parsed grid. */
  rowIndex: number;
  score: number;
  confidence: SmartConfidence;
  /** Signal values in [0,1] — exposed for UI explanation and tests. */
  signals: {
    fillRatio: number;
    textRatio: number;
    uniquenessRatio: number;
    typeContrast: number;
    widthConsistency: number;
    belowConsistency: number;
    /** Multiplicative penalties that were applied (merged-title etc.). */
    penalties: string[];
  };
}

export interface DetectedBlock {
  index: number;
  /** 0-based bounds in the original parsed grid (content only). */
  firstRow: number;
  lastRow: number;
  firstCol: number;
  lastCol: number;
  /**
   * 0-based first content row belonging to this block's segment
   * (for the first block: the grid's first content row). Manual
   * "no header" overrides start here, so preamble rows the user
   * explicitly wants as data are not silently dropped.
   */
  firstContentRow: number;
  /** 0-based original row of the chosen header, or null = no header. */
  headerRow: number | null;
  /** 0-based original row where data starts (header+1 or firstRow). */
  dataStartRow: number;
  hasHeader: boolean;
  confidence: SmartConfidence;
  score: number;
  /** Top header candidates for this block (best first), for UI choice. */
  candidates: HeaderCandidate[];
  /** Data rows excluding the header row (blank separator rows inside a
   *  continued block are kept, matching pre-0.8.0 behaviour). */
  rowCount: number;
  columnCount: number;
  mergedAbove: number;
  mergedInside: number;
}

export interface SmartDetection {
  status: 'ok' | 'empty';
  /** True when the grid held cells but no values (formatting only). */
  styledOnly: boolean;
  blocks: DetectedBlock[];
  /** Content bounds of the whole grid, or null when empty. */
  bounds: { firstRow: number; lastRow: number; firstCol: number; lastCol: number } | null;
}

export interface SmartDetectionSummary {
  status: 'ok' | 'empty';
  styledOnly: boolean;
  confidence: SmartConfidence;
  /** 1-based row in the original sheet/file grid, or null = no header.
   *  This is the row actually USED (manual override wins). */
  headerRow: number | null;
  /** 1-based row Smart Import Detection chose automatically. */
  detectedHeaderRow: number | null;
  /** 1-based first data row. */
  firstDataRow: number;
  /** 1-based first content row of the selected block. */
  firstRow: number;
  /** Content rows before this block that detection skipped (preamble). */
  skippedRowsAbove: number;
  /** 1-based first content row owned by this block (manual-choice range start). */
  contentFirstRow: number;
  /** A1-style content range of the selected block, e.g. "C3:F12". */
  rangeLabel: string;
  columnCount: number;
  rowCount: number;
  blockCount: number;
  blocks: {
    index: number;
    rangeLabel: string;
    headerRow: number | null;
    columnCount: number;
    rowCount: number;
    confidence: SmartConfidence;
  }[];
  mergedCells: number;
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const NUMERIC_RE = /^-?[\d.,\s%€$£¥₹]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}([Tt ]\d{2}:\d{2}(:\d{2})?)?$/;
const DATE2_RE = /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/;
const BOOL_RE = /^(true|false)$/i;

export type CellKind = 'empty' | 'number' | 'date' | 'boolean' | 'text';

export function classifyCell(raw: string): CellKind {
  const v = raw.trim();
  if (v === '') return 'empty';
  if (DATE_RE.test(v) || DATE2_RE.test(v)) return 'date';
  if (BOOL_RE.test(v)) return 'boolean';
  if (NUMERIC_RE.test(v) && /\d/.test(v)) return 'number';
  return 'text';
}

function isEmpty(v: string | undefined): boolean {
  return v === undefined || v.trim() === '';
}

/** 0-based column index → spreadsheet letters (0 → "A"). */
export function columnLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A1-style label for a 0-based inclusive rectangle. */
export function rangeLabelOf(firstRow: number, lastRow: number, firstCol: number, lastCol: number): string {
  return `${columnLetters(firstCol)}${firstRow + 1}:${columnLetters(lastCol)}${lastRow + 1}`;
}

export function contentBounds(
  rows: readonly (readonly string[])[],
): { firstRow: number; lastRow: number; firstCol: number; lastCol: number } | null {
  let firstRow = -1;
  let lastRow = -1;
  let firstCol = Number.POSITIVE_INFINITY;
  let lastCol = -1;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    for (let c = 0; c < row.length; c++) {
      if (!isEmpty(row[c])) {
        if (firstRow < 0) firstRow = r;
        lastRow = r;
        if (c < firstCol) firstCol = c;
        if (c > lastCol) lastCol = c;
      }
    }
  }
  if (firstRow < 0) return null;
  return { firstRow, lastRow, firstCol, lastCol };
}

function confidenceFor(score: number): SmartConfidence {
  if (score >= 0.78) return 'high';
  if (score >= 0.52) return 'medium';
  return 'low';
}

/* ------------------------------------------------------------------ */
/* Header scoring                                                      */
/* ------------------------------------------------------------------ */

interface ScoreContext {
  rows: readonly (readonly string[])[];
  mergedRanges: readonly MergedRange[];
}

/**
 * Scores one candidate header row (original coordinates) within the
 * column window [firstCol, lastCol]. Rows below are sampled from the
 * same window; scoring never looks above the candidate.
 */
export function scoreHeaderCandidate(
  ctx: ScoreContext,
  segFirstRow: number,
  segLastRow: number,
  rowIndex: number,
  firstCol: number,
  lastCol: number,
): HeaderCandidate {
  const { rows } = ctx;
  const width = lastCol - firstCol + 1;
  const row = rows[rowIndex] ?? [];
  const penalties: string[] = [];

  let nonEmpty = 0;
  let textCells = 0;
  const seen = new Set<string>();
  let unique = 0;
  for (let c = firstCol; c <= lastCol; c++) {
    const v = row[c] ?? '';
    if (!isEmpty(v)) {
      nonEmpty++;
      if (classifyCell(v) === 'text') textCells++;
      const key = v.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        unique++;
      }
    }
  }
  const fillRatio = width > 0 ? nonEmpty / width : 0;
  const textRatio = nonEmpty > 0 ? textCells / nonEmpty : 0;
  const uniquenessRatio = nonEmpty > 0 ? unique / nonEmpty : 0;

  // Type contrast: per column, does the dominant kind below differ
  // from the candidate cell's kind? (header text over numbers = strong)
  // Below-consistency: how pure is each column's dominant kind below?
  // A real header sits above homogeneous columns; key-value metadata
  // rows sit above a mixed bag (text/date/number), so they score lower.
  const SAMPLE_BELOW = 12;
  let contrastCols = 0;
  let contrastHits = 0;
  let puritySum = 0;
  let purityCols = 0;
  let consistentRows = 0;
  let sampledRows = 0;
  for (let c = firstCol; c <= lastCol; c++) {
    const head = row[c] ?? '';
    if (isEmpty(head)) continue;
    const headKind = classifyCell(head);
    const kinds = new Map<CellKind, number>();
    let total = 0;
    for (let r = rowIndex + 1; r <= Math.min(segLastRow, rowIndex + SAMPLE_BELOW); r++) {
      if (isEmpty(rows[r]?.[c])) continue;
      const k = classifyCell(rows[r]![c]!);
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
      total++;
    }
    if (kinds.size === 0) continue;
    let modeKind: CellKind = 'text';
    let modeCount = -1;
    for (const [k, n] of kinds) if (n > modeCount) { modeKind = k; modeCount = n; }
    contrastCols++;
    if (modeKind !== headKind) contrastHits++;
    puritySum += total > 0 ? modeCount / total : 0;
    purityCols++;
  }
  const typeContrast = contrastCols > 0 ? contrastHits / contrastCols : 0;
  const belowConsistency = purityCols > 0 ? puritySum / purityCols : 0;

  for (let r = rowIndex + 1; r <= Math.min(segLastRow, rowIndex + SAMPLE_BELOW); r++) {
    const below = rows[r] ?? [];
    let count = 0;
    for (let c = firstCol; c <= lastCol; c++) if (!isEmpty(below[c])) count++;
    if (count === 0) continue; // blank separator inside a continued block
    sampledRows++;
    if (count >= Math.max(1, Math.floor(width / 2))) consistentRows++;
  }
  const widthConsistency = sampledRows > 0 ? consistentRows / sampledRows : 0;

  let score =
    0.22 * fillRatio +
    0.18 * textRatio +
    0.12 * uniquenessRatio +
    0.23 * typeContrast +
    0.12 * widthConsistency +
    0.13 * belowConsistency;

  // A mostly-numeric row is data, not labels.
  if (nonEmpty > 0 && textRatio < 0.5) {
    score *= 0.5;
    penalties.push('numeric-majority');
  }
  // No type contrast and not fully textual: the row follows the same
  // pattern as the data below it (e.g. a first data row "Alice / 30"
  // above "Bob / 25"), so it is a record, not a header.
  if (typeContrast === 0 && textRatio < 1 && sampledRows > 0) {
    score *= 0.6;
    penalties.push('matches-data-pattern');
  }
  // One filled cell in a wide row: a report title, not a header row.
  if (width > 1 && nonEmpty === 1) {
    score *= 0.25;
    penalties.push('single-cell-row');
  }
  // The candidate is (mostly) the top-left of a wide merged range:
  // merged titles above a table must not win over the real header.
  const mergedTitle = ctx.mergedRanges.some(
    (m) => m.top === rowIndex && m.right > m.left && nonEmpty <= 2,
  );
  if (mergedTitle) {
    score *= 0.3;
    penalties.push('merged-title');
  }
  // No data below at all → cannot be a header.
  if (rowIndex >= segLastRow) {
    score = 0;
    penalties.push('no-data-below');
  }

  score = Math.max(0, Math.min(1, score));
  return {
    rowIndex,
    score,
    confidence: confidenceFor(score),
    signals: { fillRatio, textRatio, uniquenessRatio, typeContrast, widthConsistency, belowConsistency, penalties },
  };
}

/* ------------------------------------------------------------------ */
/* Block analysis                                                      */
/* ------------------------------------------------------------------ */

export interface AnalyzeOptions {
  mergedRanges?: readonly MergedRange[];
  /** Parser-reported formatting-only/empty cells (>0 proves styling). */
  styledCells?: number;
  /** How many rows at a segment head to score as header candidates. */
  maxHeaderSearchRows?: number;
}

const HEADER_SCORE_THRESHOLD = 0.52;

/** Column bounds of content within one row window. */
function windowColBounds(
  rows: readonly (readonly string[])[],
  firstRow: number,
  lastRow: number,
): { firstCol: number; lastCol: number } | null {
  let firstCol = Number.POSITIVE_INFINITY;
  let lastCol = -1;
  for (let r = firstRow; r <= lastRow; r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      if (!isEmpty(row[c])) {
        if (c < firstCol) firstCol = c;
        if (c > lastCol) lastCol = c;
      }
    }
  }
  if (lastCol < 0) return null;
  return { firstCol, lastCol };
}

interface Segment {
  firstRow: number;
  lastRow: number;
}

interface SegmentAnalysis {
  headerRow: number | null;
  confidence: SmartConfidence;
  score: number;
  candidates: HeaderCandidate[];
  firstCol: number;
  lastCol: number;
}

/** Best header candidate inside one segment (segment-local scoring). */
function analyzeSegment(
  rows: readonly (readonly string[])[],
  seg: Segment,
  mergedRanges: readonly MergedRange[],
  maxHeaderSearchRows: number,
): SegmentAnalysis {
  const colBounds = windowColBounds(rows, seg.firstRow, seg.lastRow);
  const firstCol = colBounds?.firstCol ?? 0;
  const lastCol = colBounds?.lastCol ?? 0;
  const ctx: ScoreContext = { rows, mergedRanges };

  const candidates: HeaderCandidate[] = [];
  const limit = Math.min(seg.lastRow, seg.firstRow + maxHeaderSearchRows - 1);
  for (let r = seg.firstRow; r <= limit; r++) {
    candidates.push(scoreHeaderCandidate(ctx, seg.firstRow, seg.lastRow, r, firstCol, lastCol));
  }
  candidates.sort((a, b) => b.score - a.score || a.rowIndex - b.rowIndex);

  const best = candidates[0];
  const usable = best !== undefined && best.score >= HEADER_SCORE_THRESHOLD;
  return {
    headerRow: usable ? best.rowIndex : null,
    confidence: usable ? best.confidence : 'low',
    score: best?.score ?? 0,
    candidates: candidates.slice(0, 3),
    firstCol,
    lastCol,
  };
}

/**
 * A segment header may sit below title-like rows inside the segment
 * (single filled cell, or the top-left of a wide merge). Anything else
 * above the candidate means the segment is preamble/metadata, not a
 * table start.
 */
function headerGatePasses(
  rows: readonly (readonly string[])[],
  seg: Segment,
  headerRow: number,
  firstCol: number,
  lastCol: number,
  mergedRanges: readonly MergedRange[],
): boolean {
  for (let r = seg.firstRow; r < headerRow; r++) {
    const row = rows[r] ?? [];
    let nonEmpty = 0;
    for (let c = firstCol; c <= lastCol; c++) if (!isEmpty(row[c])) nonEmpty++;
    const mergedTitle = mergedRanges.some((m) => m.top === r && m.right > m.left);
    if (nonEmpty > 1 && !mergedTitle) return false;
  }
  return true;
}

/** Dominant cell kind per column over a row window (data pattern). */
function dominantKinds(
  rows: readonly (readonly string[])[],
  firstRow: number,
  lastRow: number,
  firstCol: number,
  lastCol: number,
): CellKind[] {
  const out: CellKind[] = [];
  for (let c = firstCol; c <= lastCol; c++) {
    const kinds = new Map<CellKind, number>();
    for (let r = firstRow; r <= lastRow; r++) {
      const v = rows[r]?.[c] ?? '';
      if (isEmpty(v)) continue;
      const k = classifyCell(v);
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    let mode: CellKind = 'empty';
    let best = 0;
    for (const [k, n] of kinds) if (n > best) { mode = k; best = n; }
    out.push(mode);
  }
  return out;
}

/**
 * True when a segment looks like homogeneous records (consistent width
 * and per-column kinds) rather than key-value metadata. Used to avoid
 * mistaking a header-less data block for preamble.
 */
function isDataLikeSegment(rows: readonly (readonly string[])[], seg: Segment): boolean {
  if (seg.lastRow - seg.firstRow + 1 < 2) return false;
  const wb = windowColBounds(rows, seg.firstRow, seg.lastRow);
  if (!wb) return false;
  const width = wb.lastCol - wb.firstCol + 1;
  let consistent = 0;
  for (let r = seg.firstRow; r <= seg.lastRow; r++) {
    let count = 0;
    for (let c = wb.firstCol; c <= wb.lastCol; c++) if (!isEmpty(rows[r]?.[c])) count++;
    if (count >= Math.max(1, Math.floor(width / 2))) consistent++;
  }
  const rowCount = seg.lastRow - seg.firstRow + 1;
  if (consistent / rowCount < 0.8) return false;
  // Per-column purity of dominant kinds.
  let purity = 0;
  let cols = 0;
  for (let c = wb.firstCol; c <= wb.lastCol; c++) {
    const kinds = new Map<CellKind, number>();
    let total = 0;
    for (let r = seg.firstRow; r <= seg.lastRow; r++) {
      const v = rows[r]?.[c] ?? '';
      if (isEmpty(v)) continue;
      const k = classifyCell(v);
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
      total++;
    }
    if (total === 0) continue;
    purity += Math.max(...kinds.values()) / total;
    cols++;
  }
  return cols > 0 && purity / cols >= 0.8;
}

function makeBlock(
  index: number,
  firstRow: number,
  lastRow: number,
  headerRow: number | null,
  score: number,
  confidence: SmartConfidence,
  candidates: HeaderCandidate[],
  firstCol: number,
  lastCol: number,
  mergedRanges: readonly MergedRange[],
  firstContentRow?: number,
): DetectedBlock {
  const dataStartRow = headerRow !== null ? headerRow + 1 : firstRow;
  return {
    index,
    firstRow,
    lastRow,
    firstCol,
    lastCol,
    firstContentRow: firstContentRow ?? firstRow,
    headerRow,
    dataStartRow,
    hasHeader: headerRow !== null,
    confidence: headerRow !== null ? confidence : 'low',
    score,
    candidates,
    rowCount: Math.max(0, lastRow - dataStartRow + 1),
    columnCount: lastCol - firstCol + 1,
    mergedAbove: mergedRanges.filter((m) => m.bottom < firstRow || (headerRow !== null && m.top < headerRow && m.bottom < dataStartRow)).length,
    mergedInside: mergedRanges.filter((m) => m.top >= dataStartRow && m.top <= lastRow).length,
  };
}

/**
 * Analyses a parsed grid (Smart Import Detection v3):
 *
 * 1. A global header search over the head of the content bounds finds
 *    the first table's header — title/metadata rows above it (blank-
 *    separated or not) are preamble, never records. Key-value metadata
 *    segments before the header are preamble too, unless an earlier
 *    segment is a homogeneous data block (then that block comes first
 *    and the labelled table is a restart).
 * 2. After the first block, blank-separated segments restart as a new
 *    block only when they carry their own gated header whose kind
 *    pattern differs from the running block's data pattern; otherwise
 *    they are continuations (empty row between data rows).
 * 3. No plausible header anywhere → one header-less block over the
 *    whole content bounds (legacy-compatible).
 */
export function analyzeGrid(
  rows: readonly (readonly string[])[],
  opts: AnalyzeOptions = {},
): SmartDetection {
  const mergedRanges = opts.mergedRanges ?? [];
  const bounds = contentBounds(rows);
  if (!bounds) {
    return { status: 'empty', styledOnly: (opts.styledCells ?? 0) > 0, blocks: [], bounds: null };
  }
  const maxHeaderSearchRows = opts.maxHeaderSearchRows ?? 25;
  const ctx: ScoreContext = { rows, mergedRanges };

  // Segments = maximal runs of non-blank rows inside the bounds.
  const segments: Segment[] = [];
  let segStart = -1;
  for (let r = bounds.firstRow; r <= bounds.lastRow; r++) {
    const blank = (rows[r] ?? []).every((v) => isEmpty(v));
    if (!blank && segStart < 0) segStart = r;
    if (blank && segStart >= 0) {
      segments.push({ firstRow: segStart, lastRow: r - 1 });
      segStart = -1;
    }
  }
  if (segStart >= 0) segments.push({ firstRow: segStart, lastRow: bounds.lastRow });

  const segmentIndexOf = (rowIndex: number): number =>
    segments.findIndex((s) => rowIndex >= s.firstRow && rowIndex <= s.lastRow);

  // 1. Global header search over the head rows (crossing blanks).
  const globalCandidates: HeaderCandidate[] = [];
  const searchEnd = Math.min(bounds.lastRow, bounds.firstRow + maxHeaderSearchRows - 1);
  for (let r = bounds.firstRow; r <= searchEnd; r++) {
    // Blank rows cannot be headers; scoring them would be noise.
    if ((rows[r] ?? []).every((v) => isEmpty(v))) continue;
    globalCandidates.push(
      scoreHeaderCandidate(ctx, bounds.firstRow, bounds.lastRow, r, bounds.firstCol, bounds.lastCol),
    );
  }
  globalCandidates.sort((a, b) => b.score - a.score || a.rowIndex - b.rowIndex);
  const bestGlobal = globalCandidates[0];
  const globalHeader =
    bestGlobal !== undefined && bestGlobal.score >= HEADER_SCORE_THRESHOLD ? bestGlobal : null;

  const blocks: DetectedBlock[] = [];

  const extendBlock = (seg: Segment): void => {
    const prev = blocks[blocks.length - 1]!;
    prev.lastRow = seg.lastRow;
    const wb = windowColBounds(rows, prev.firstRow, prev.lastRow);
    if (wb) {
      prev.firstCol = wb.firstCol;
      prev.lastCol = wb.lastCol;
    }
    prev.columnCount = prev.lastCol - prev.firstCol + 1;
    prev.rowCount = Math.max(0, prev.lastRow - prev.dataStartRow + 1);
    prev.mergedInside = mergedRanges.filter(
      (m) => m.top >= prev.dataStartRow && m.top <= prev.lastRow,
    ).length;
  };

  /** Pushes a block for a segment start; returns its segment index. */
  const pushSegmentBlock = (
    segIdx: number,
    headerRow: number | null,
    score: number,
    confidence: SmartConfidence,
    candidates: HeaderCandidate[],
  ): void => {
    const seg = segments[segIdx]!;
    const firstRow = headerRow !== null ? headerRow : seg.firstRow;
    const wb = windowColBounds(rows, firstRow, seg.lastRow) ?? { firstCol: bounds.firstCol, lastCol: bounds.lastCol };
    // The very first block owns everything from the first content row
    // (preamble included) so manual overrides can reach those rows.
    const firstContentRow = blocks.length === 0 ? bounds.firstRow : seg.firstRow;
    blocks.push(
      makeBlock(
        blocks.length,
        firstRow,
        seg.lastRow,
        headerRow,
        score,
        confidence,
        candidates,
        wb.firstCol,
        wb.lastCol,
        mergedRanges,
        firstContentRow,
      ),
    );
  };

  /** Scans segments after `fromSegIdx` for restarts/continuations. */
  const scanRestarts = (fromSegIdx: number): void => {
    for (let i = fromSegIdx; i < segments.length; i++) {
      const seg = segments[i]!;
      const analysis = analyzeSegment(rows, seg, mergedRanges, maxHeaderSearchRows);
      const prev = blocks[blocks.length - 1]!;
      let restart = false;
      if (
        analysis.headerRow !== null &&
        seg.lastRow > analysis.headerRow &&
        headerGatePasses(rows, seg, analysis.headerRow, analysis.firstCol, analysis.lastCol, mergedRanges)
      ) {
        // Pattern guard: a continuation's first row follows the running
        // block's per-column kinds; a new table's header does not.
        const prevPattern = dominantKinds(rows, prev.dataStartRow, prev.lastRow, prev.firstCol, prev.lastCol);
        const headerKinds = dominantKinds(rows, analysis.headerRow, analysis.headerRow, analysis.firstCol, analysis.lastCol);
        const sameWidth = prevPattern.length === headerKinds.length;
        const patternMatches =
          sameWidth && headerKinds.every((k, ci) => k === 'empty' || prevPattern[ci] === 'empty' || k === prevPattern[ci]);
        restart = !patternMatches;
      }
      if (restart) {
        pushSegmentBlock(i, analysis.headerRow, analysis.score, analysis.confidence, analysis.candidates);
      } else {
        extendBlock(seg);
      }
    }
  };

  if (!globalHeader) {
    // 3. No plausible header anywhere: one header-less block.
    blocks.push(
      makeBlock(
        0,
        bounds.firstRow,
        bounds.lastRow,
        null,
        bestGlobal?.score ?? 0,
        'low',
        globalCandidates.slice(0, 3),
        bounds.firstCol,
        bounds.lastCol,
        mergedRanges,
      ),
    );
    return { status: 'ok', styledOnly: false, blocks, bounds };
  }

  const headerSegIdx = Math.max(0, segmentIndexOf(globalHeader.rowIndex));

  // Earlier segment before the labelled table that is a table in its
  // own right: either it carries a gated local header, or it is a
  // homogeneous data block with no local header candidate. Metadata
  // segments (local candidate exists but does not gate in) and title
  // rows are preamble and never qualify.
  let firstDataSegIdx = -1;
  for (let i = 0; i < headerSegIdx; i++) {
    const seg = segments[i]!;
    const local = analyzeSegment(rows, seg, mergedRanges, maxHeaderSearchRows);
    const gated =
      local.headerRow !== null &&
      headerGatePasses(rows, seg, local.headerRow, local.firstCol, local.lastCol, mergedRanges);
    const qualifies = gated || (local.headerRow === null && isDataLikeSegment(rows, seg));
    if (qualifies) {
      firstDataSegIdx = i;
      break;
    }
  }

  if (firstDataSegIdx >= 0) {
    // Data block first (header only if the segment itself gates in),
    // labelled table restarts after it.
    const seg = segments[firstDataSegIdx]!;
    const local = analyzeSegment(rows, seg, mergedRanges, maxHeaderSearchRows);
    const localHeader =
      local.headerRow !== null &&
      headerGatePasses(rows, seg, local.headerRow, local.firstCol, local.lastCol, mergedRanges)
        ? local.headerRow
        : null;
    pushSegmentBlock(
      firstDataSegIdx,
      localHeader,
      localHeader !== null ? local.score : 0,
      localHeader !== null ? local.confidence : 'low',
      local.candidates,
    );
    // Segments between the data block and the labelled table are its
    // continuation; the global header then always starts a new block.
    for (let i = firstDataSegIdx + 1; i < headerSegIdx; i++) extendBlock(segments[i]!);
    pushSegmentBlock(headerSegIdx, globalHeader.rowIndex, globalHeader.score, globalHeader.confidence, globalCandidates.slice(0, 3));
    scanRestarts(headerSegIdx + 1);
  } else {
    // Preamble (title/metadata segments) before the header is skipped.
    pushSegmentBlock(headerSegIdx, globalHeader.rowIndex, globalHeader.score, globalHeader.confidence, globalCandidates.slice(0, 3));
    scanRestarts(headerSegIdx + 1);
  }

  blocks.forEach((b, i) => (b.index = i));
  return { status: 'ok', styledOnly: false, blocks, bounds };
}

/* ------------------------------------------------------------------ */
/* Applying a detection                                                */
/* ------------------------------------------------------------------ */

export interface ApplySelection {
  /** 0-based original row to use as header; `null` = explicitly none. */
  headerRow?: number | null;
  blockIndex?: number;
  /** Legacy hasHeader=true → header at the block's first content row. */
  firstRowAsHeader?: boolean;
}

export interface AppliedGrid {
  labels: string[];
  dataRows: string[][];
  block: DetectedBlock | null;
  detection: SmartDetection;
  /** The header row actually used (0-based original), or null. */
  usedHeaderRow: number | null;
}

/**
 * Turns a grid + detection into the `{labels, dataRows}` contract.
 * Manual overrides win over the automatic choice; `firstRowAsHeader`
 * preserves the pre-0.8.0 explicit-`hasHeader: true` contract (now
 * relative to the first *content* row instead of sheet row 1).
 */
export function applySmartDetection(
  rows: readonly (readonly string[])[],
  detection: SmartDetection,
  selection: ApplySelection = {},
): AppliedGrid {
  const block = detection.blocks[selection.blockIndex ?? 0] ?? null;
  if (!block) {
    return { labels: [], dataRows: [], block: null, detection, usedHeaderRow: null };
  }
  let usedHeaderRow: number | null;
  if (selection.headerRow !== undefined) usedHeaderRow = selection.headerRow;
  else if (selection.firstRowAsHeader) {
    // Legacy hasHeader=true: header at the first CONTENT row of the
    // grid (rows above the detected table included). For later blocks
    // the block's own first row is the only sensible anchor.
    usedHeaderRow =
      block.index === 0 && detection.bounds ? detection.bounds.firstRow : block.firstRow;
  } else usedHeaderRow = block.headerRow;

  const slice = (r: number): string[] => {
    const out: string[] = [];
    const row = rows[r] ?? [];
    for (let c = block.firstCol; c <= block.lastCol; c++) out.push(row[c] ?? '');
    return out;
  };

  if (usedHeaderRow === null) {
    const labels = dedupeLabels(
      Array.from({ length: block.columnCount }, (_, i) => `Column ${i + 1}`),
    );
    const dataRows: string[][] = [];
    // Manual "no header" starts at the block's first content row so
    // preamble rows become data again; automatic no-header blocks
    // already start there.
    const startRow = Math.min(block.firstRow, block.firstContentRow);
    for (let r = startRow; r <= block.lastRow; r++) dataRows.push(slice(r));
    return { labels, dataRows, block, detection, usedHeaderRow: null };
  }
  const labels = dedupeLabels(slice(usedHeaderRow));
  const dataRows: string[][] = [];
  for (let r = usedHeaderRow + 1; r <= block.lastRow; r++) dataRows.push(slice(r));
  return { labels, dataRows, block, detection, usedHeaderRow };
}

/** Serializable summary for `ImportSheetResult.detection` and the UI. */
export function summarizeDetection(
  detection: SmartDetection,
  blockIndex = 0,
  usedHeaderRow?: number | null,
): SmartDetectionSummary {
  const block = detection.blocks[blockIndex] ?? detection.blocks[0] ?? null;
  const mergedCells = detection.blocks.reduce((s, b) => s + b.mergedAbove + b.mergedInside, 0);
  if (!block) {
    return {
      status: 'empty',
      styledOnly: detection.styledOnly,
      confidence: 'low',
      headerRow: null,
      detectedHeaderRow: null,
      firstDataRow: 1,
      firstRow: 1,
      skippedRowsAbove: 0,
      contentFirstRow: 1,
      rangeLabel: '',
      columnCount: 0,
      rowCount: 0,
      blockCount: 0,
      blocks: [],
      mergedCells: 0,
    };
  }
  const effectiveHeaderRow = usedHeaderRow !== undefined ? usedHeaderRow : block.headerRow;
  const prevBlock = block.index > 0 ? detection.blocks[block.index - 1] : undefined;
  const skippedRowsAbove = detection.bounds
    ? block.firstRow - (prevBlock ? prevBlock.lastRow + 1 : detection.bounds.firstRow)
    : 0;
  return {
    status: detection.status,
    styledOnly: detection.styledOnly,
    confidence: block.hasHeader ? block.confidence : 'low',
    headerRow: effectiveHeaderRow !== null && effectiveHeaderRow !== undefined ? effectiveHeaderRow + 1 : null,
    detectedHeaderRow: block.headerRow !== null ? block.headerRow + 1 : null,
    firstDataRow: block.dataStartRow + 1,
    firstRow: block.firstRow + 1,
    skippedRowsAbove: Math.max(0, skippedRowsAbove),
    contentFirstRow: block.firstContentRow + 1,
    rangeLabel: rangeLabelOf(block.firstRow, block.lastRow, block.firstCol, block.lastCol),
    columnCount: block.columnCount,
    rowCount: block.rowCount,
    blockCount: detection.blocks.length,
    blocks: detection.blocks.map((b) => ({
      index: b.index,
      rangeLabel: rangeLabelOf(b.firstRow, b.lastRow, b.firstCol, b.lastCol),
      headerRow: b.headerRow !== null ? b.headerRow + 1 : null,
      columnCount: b.columnCount,
      rowCount: b.rowCount,
      confidence: b.hasHeader ? b.confidence : 'low',
    })),
    mergedCells,
  };
}

export interface SmartParseSelection {
  /** Legacy contract: true = header at first content row, false = none. */
  hasHeader?: boolean;
  /** 1-based original row; `0` = explicitly no header. Wins over hasHeader. */
  headerRow?: number;
  blockIndex?: number;
}

/**
 * Shared adapter option resolution:
 * explicit `headerRow` > explicit `hasHeader` > automatic detection.
 */
export function resolveSmartSelection(opts: SmartParseSelection): ApplySelection {
  const selection: ApplySelection = {};
  if (opts.headerRow !== undefined) {
    selection.headerRow = opts.headerRow === 0 ? null : opts.headerRow - 1;
  } else if (opts.hasHeader !== undefined) {
    if (opts.hasHeader) selection.firstRowAsHeader = true;
    else selection.headerRow = null;
  }
  if (opts.blockIndex !== undefined) selection.blockIndex = opts.blockIndex;
  return selection;
}

/**
 * Validates explicit smart-selection options against a detection.
 * Returns the offending option kind, or null when valid. Adapters turn
 * this into a localised `FormatImportError` (never a silent empty sheet).
 */
export function validateSmartSelection(
  opts: SmartParseSelection,
  detection: SmartDetection,
): 'headerRow' | 'blockIndex' | null {
  if (opts.blockIndex !== undefined && opts.blockIndex >= detection.blocks.length) {
    return 'blockIndex';
  }
  if (opts.headerRow !== undefined && opts.headerRow > 0) {
    const bounds = detection.bounds;
    if (!bounds || opts.headerRow - 1 > bounds.lastRow) return 'headerRow';
  }
  return null;
}

/**
 * Plain-language, localised warnings for adapter `ImportResult.warnings`
 * derived from detection summaries. Silent for clean row-1 tables so
 * existing flows keep byte-identical warning lists.
 */
export function smartImportWarnings(
  sheets: readonly { name: string; detection?: SmartDetectionSummary }[],
  locale: Locale,
  opts: { merged?: boolean } = {},
): string[] {
  const warnings: string[] = [];
  for (const sheet of sheets) {
    const d = sheet.detection;
    if (!d) continue;
    if (d.status === 'empty') {
      warnings.push(
        translate(locale, d.styledOnly ? 'smart.styledOnly' : 'smart.emptySheet', { name: sheet.name }),
      );
      continue;
    }
    if (d.blockCount > 1) {
      warnings.push(translate(locale, 'smart.multiBlocks', { name: sheet.name, count: d.blockCount }));
    }
    if (d.headerRow !== null && d.skippedRowsAbove > 0) {
      warnings.push(
        translate(locale, 'smart.headerRowDetected', { name: sheet.name, row: d.headerRow }),
      );
    }
    if (d.confidence === 'low' && d.headerRow !== null) {
      warnings.push(translate(locale, 'smart.lowConfidence', { name: sheet.name }));
    }
    if (opts.merged !== false && d.mergedCells > 0) {
      warnings.push(translate(locale, 'smart.mergedKept', { name: sheet.name, count: d.mergedCells }));
    }
  }
  return warnings;
}

/** Rows a user may pick as header inside a block (1-based labels for UI). */
export function headerRowOptions(block: DetectedBlock, maxRows = 12): number[] {
  const out: number[] = [];
  const end = Math.min(block.lastRow, block.firstRow + maxRows - 1);
  for (let r = block.firstRow; r <= end; r++) out.push(r + 1);
  return out;
}
