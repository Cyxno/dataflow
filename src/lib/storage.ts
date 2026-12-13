/**
 * Local persistence in IndexedDB — v2 (workbooks).
 *
 * v1 records (single-dataset "projects" from 0.1/0.2) are migrated on
 * read: a v1 record becomes a 1-sheet workbook. The migration is a pure
 * function (`storedRecordToWorkbook`) so it is unit-testable without a
 * real IndexedDB. Nothing ever leaves the device.
 *
 * Persistence cap: a workbook whose total cell count (summed across
 * sheets) exceeds PERSIST_CELL_CAP is kept only for the current
 * session — same threshold as 0.2, now applied per workbook.
 */
import type { Column, FormatId, SheetSourceMetadata, Workbook, Worksheet } from './types.js';
import { uid } from './types.js';
import { uniqueSheetName, workbookCellCount } from './workbook.js';

export interface StoredSheet {
  id: string;
  name: string;
  columns: Column[];
  rows: string[][];
  /** Frozen column ids (Phase G); optional for backward compatibility with older v2 records. */
  frozenColumnIds?: string[];
  /**
   * Import provenance (0.5.0 Fase 1); optional and additive. Records
   * written by 0.4.0 have no such field and load with `source` absent.
   */
  source?: SheetSourceMetadata;
}

export interface StoredWorkbook {
  /** Schema version of the stored record. */
  version: 2;
  id: string;
  name: string;
  sheets: StoredSheet[];
  activeSheetId: string;
  createdAt: number;
  updatedAt: number;
  totalCells: number;
}

export interface RecentWorkbook {
  id: string;
  name: string;
  updatedAt: number;
  totalRows: number;
  sheetCount: number;
  /** Column count of the first sheet (for the recents line). */
  columnCount: number;
}

/** Above this many cells (per workbook) we skip persisting the data. */
export const PERSIST_CELL_CAP = 250_000;

/**
 * Legacy persistence identifiers, FROZEN for compatibility: existing
 * SheetSlicer-era workbooks live in this database under these names.
 * Renaming either value would silently orphan every saved workbook
 * (reads fail soft to an empty list, no error). Do not rename; guarded
 * by `storage-compat.test.ts`.
 */
export const DB_NAME = 'sheetslicer';
export const STORE = 'projects';

/* ------------------------------------------------------------------ */
/* Pure conversion / migration (unit-tested)                           */
/* ------------------------------------------------------------------ */

function isColumnArray(v: unknown): v is Column[] {
  return (
    Array.isArray(v) &&
    v.every(
      (c) =>
        c != null &&
        typeof c === 'object' &&
        typeof (c as Column).id === 'string' &&
        typeof (c as Column).label === 'string' &&
        typeof (c as Column).type === 'string',
    )
  );
}

function isRows(v: unknown): v is string[][] {
  return Array.isArray(v) && v.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'string'));
}

const SOURCE_FORMATS: readonly FormatId[] = ['csv', 'tsv', 'xlsx', 'json', 'xml', 'ods'];

/**
 * Tolerantly coerces unknown stored `source` data (0.5.0). Anything
 * malformed is dropped field-by-field; an unknown/missing format drops
 * the whole metadata (safe default: exporters regenerate behaviour
 * from the grid alone). Never throws — storage loading must stay fatal-free.
 */
export function sanitizeSheetSource(raw: unknown): SheetSourceMetadata | undefined {
  if (raw == null || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.format !== 'string' || !(SOURCE_FORMATS as readonly string[]).includes(r.format)) {
    return undefined;
  }
  const out: SheetSourceMetadata = { format: r.format as FormatId };
  const str = (key: keyof SheetSourceMetadata) => {
    const v = r[key];
    if (typeof v === 'string' && v !== '') (out as unknown as Record<string, unknown>)[key] = v;
  };
  str('rootPath');
  str('flattenSeparator');
  str('rootElement');
  str('recordElement');
  str('attributePrefix');
  // API provenance (0.6.0, ADR-0001): flat optional fields, same tolerance.
  str('apiOrigin');
  str('apiConnectionId');
  str('apiGridHash');
  if (typeof r.apiFetchedAt === 'number' && Number.isFinite(r.apiFetchedAt) && r.apiFetchedAt >= 0) {
    out.apiFetchedAt = Math.floor(r.apiFetchedAt);
  }
  if (
    r.arrayHandling === 'json-string' ||
    r.arrayHandling === 'expand-safe' ||
    r.arrayHandling === 'separate-sheet'
  )
    out.arrayHandling = r.arrayHandling;
  if (Array.isArray(r.namespaces)) {
    const ns = r.namespaces.filter(
      (n): n is { prefix: string; uri: string } =>
        n != null &&
        typeof n === 'object' &&
        typeof (n as { prefix?: unknown }).prefix === 'string' &&
        typeof (n as { uri?: unknown }).uri === 'string',
    );
    if (ns.length > 0) out.namespaces = ns.map((n) => ({ prefix: n.prefix, uri: n.uri }));
  }
  const num = (key: 'formulaCells' | 'formulaWithoutValue' | 'mergedCells') => {
    const v = r[key];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[key] = Math.floor(v);
  };
  num('formulaCells');
  num('formulaWithoutValue');
  num('mergedCells');
  if (r.nullsPresent === true) out.nullsPresent = true;
  if (r.primitiveArray === true) out.primitiveArray = true;
  return out;
}

/** Plain copy of a worksheet's source metadata for storage (no Svelte proxies). */
function copySheetSource(source?: SheetSourceMetadata): SheetSourceMetadata | undefined {
  if (!source) return undefined;
  return {
    ...source,
    ...(source.namespaces ? { namespaces: source.namespaces.map((n) => ({ ...n })) } : {}),
  };
}

function toStoredSheet(
  id: string,
  name: string,
  columns: Column[],
  rows: string[][],
  frozenColumnIds: string[] = [],
  source?: SheetSourceMetadata,
): StoredSheet {
  return {
    id,
    name,
    columns,
    rows,
    frozenColumnIds,
    ...(source ? { source } : {}),
  };
}

/**
 * Converts any stored record (v1 project or v2 workbook) into a v2
 * StoredWorkbook, or null when the record is corrupt/unrecognised.
 * Sheet names are re-sanitized and de-duplicated on migration so a
 * hand-edited or legacy record can never produce an invalid workbook.
 */
export function storedRecordToWorkbook(record: unknown): StoredWorkbook | null {
  if (record == null || typeof record !== 'object') return null;
  const r = record as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id : '';
  const name = typeof r.name === 'string' && r.name !== '' ? r.name : 'Untitled';
  const updatedAt = typeof r.updatedAt === 'number' ? r.updatedAt : Date.now();
  const createdAt = typeof r.createdAt === 'number' ? r.createdAt : updatedAt;
  if (id === '') return null;

  // --- v2: { version: 2, sheets: [...] }
  if (r.version === 2 && Array.isArray(r.sheets)) {
    const sheets: StoredSheet[] = [];
    const usedNames: { id: string; name: string }[] = [];
    for (const raw of r.sheets) {
      if (raw == null || typeof raw !== 'object') continue;
      const s = raw as Record<string, unknown>;
      if (!isColumnArray(s.columns) || !isRows(s.rows)) continue;
      const sheetId = typeof s.id === 'string' && s.id !== '' ? s.id : uid();
      const sheetName = uniqueSheetName(
        typeof s.name === 'string' ? s.name : 'Sheet',
        usedNames,
      );
      usedNames.push({ id: sheetId, name: sheetName });
      // Preserve frozen columns written by workbookToStored (Phase G);
      // sanitize like storedToWorkbook: strings only, missing/junk → [].
      // (Omitting this argument silently dropped frozen ids on reload —
      //  found in the 0.4.0 Fase 0 audit, fixed under D8.)
      const frozenColumnIds = Array.isArray(s.frozenColumnIds)
        ? s.frozenColumnIds.filter((x): x is string => typeof x === 'string')
        : [];
      // 0.5.0 provenance: absent on 0.4.0 records; junk is dropped, never fatal.
      const source = sanitizeSheetSource(s.source);
      sheets.push(toStoredSheet(sheetId, sheetName, s.columns, s.rows, frozenColumnIds, source));
    }
    if (sheets.length === 0) return null;
    const activeSheetId =
      typeof r.activeSheetId === 'string' && sheets.some((s) => s.id === r.activeSheetId)
        ? r.activeSheetId
        : sheets[0]!.id;
    const totalCells = sheets.reduce((sum, s) => sum + s.rows.length * Math.max(1, s.columns.length), 0);
    return { version: 2, id, name, sheets, activeSheetId, createdAt, updatedAt, totalCells };
  }

  // --- v1: { id, name, columns, rows, updatedAt, rowCount } (0.1/0.2 project)
  if (isColumnArray(r.columns) && isRows(r.rows)) {
    const sheetId = `${id}-sheet`;
    const sheetName = uniqueSheetName(name, []);
    const totalCells = r.rows.length * Math.max(1, r.columns.length);
    return {
      version: 2,
      id,
      name,
      sheets: [toStoredSheet(sheetId, sheetName, r.columns, r.rows)],
      activeSheetId: sheetId,
      createdAt,
      updatedAt,
      totalCells,
    };
  }

  return null;
}

/**
 * Converts a Workbook to the stored v2 record shape (strips nothing else — view state is never stored).
 * Columns/rows are copied into plain objects/arrays: the live workbook
 * may be behind Svelte $state proxies, which IndexedDB cannot
 * structured-clone (writes would silently fail — found in Phase C).
 */
export function workbookToStored(workbook: Workbook): StoredWorkbook {
  return {
    version: 2,
    id: workbook.id,
    name: workbook.name,
    sheets: workbook.sheets.map((s) =>
      toStoredSheet(
        s.id,
        s.name,
        s.dataset.columns.map((c) => ({ ...c })),
        s.dataset.rows.map((r) => [...r]),
        // prune ids of columns that no longer exist
        (s.frozenColumnIds ?? []).filter((id) => s.dataset.columns.some((c) => c.id === id)),
        copySheetSource(s.source),
      ),
    ),
    activeSheetId: workbook.activeSheetId,
    createdAt: workbook.createdAt,
    updatedAt: Date.now(),
    totalCells: workbookCellCount(workbook),
  };
}

/** Converts a stored record (any version) into a live Workbook. */
export function storedToWorkbook(stored: StoredWorkbook): Workbook {
  const sheets: Worksheet[] = stored.sheets.map((s) => ({
    id: s.id,
    name: s.name,
    dataset: { id: s.id, name: stored.name, columns: s.columns, rows: s.rows },
    frozenColumnIds: Array.isArray(s.frozenColumnIds)
      ? s.frozenColumnIds.filter((x): x is string => typeof x === 'string')
      : [],
    // Re-sanitize on the way in too: a StoredWorkbook built by hand
    // (tests, future importers) gets the same tolerant treatment.
    ...(() => {
      const source = sanitizeSheetSource(s.source);
      return source ? { source } : {};
    })(),
  }));
  return {
    id: stored.id,
    name: stored.name,
    sheets,
    activeSheetId: stored.activeSheetId,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

/** True when the workbook is small enough to persist (per-workbook cap). */
export function shouldPersistWorkbook(workbook: Workbook): boolean {
  return workbookCellCount(workbook) <= PERSIST_CELL_CAP;
}

/* ------------------------------------------------------------------ */
/* IndexedDB access                                                    */
/* ------------------------------------------------------------------ */

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      }),
  );
}

/** Persists a workbook. Returns false when over the cell cap or storage is unavailable. */
export async function saveWorkbook(workbook: Workbook): Promise<boolean> {
  if (!shouldPersistWorkbook(workbook)) return false;
  try {
    await tx('readwrite', (s) => s.put(workbookToStored(workbook)) as IDBRequest<string>);
    return true;
  } catch {
    return false;
  }
}

export async function listWorkbooks(): Promise<RecentWorkbook[]> {
  try {
    const all = await tx<unknown[]>('readonly', (s) => s.getAll() as IDBRequest<unknown[]>);
    return all
      .map((rec) => storedRecordToWorkbook(rec))
      .filter((rec): rec is StoredWorkbook => rec !== null)
      .map((rec) => ({
        id: rec.id,
        name: rec.name,
        updatedAt: rec.updatedAt,
        totalRows: rec.sheets.reduce((sum, s) => sum + s.rows.length, 0),
        sheetCount: rec.sheets.length,
        columnCount: rec.sheets[0]?.columns.length ?? 0,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12);
  } catch {
    return [];
  }
}

export async function loadWorkbook(id: string): Promise<Workbook | null> {
  try {
    const rec = await tx<unknown>('readonly', (s) => s.get(id) as IDBRequest<unknown>);
    const stored = storedRecordToWorkbook(rec);
    return stored ? storedToWorkbook(stored) : null;
  } catch {
    return null;
  }
}

export async function deleteWorkbook(id: string): Promise<void> {
  try {
    await tx('readwrite', (s) => s.delete(id));
  } catch {
    /* storage unavailable — nothing to do */
  }
}
