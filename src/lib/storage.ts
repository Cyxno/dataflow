/**
 * Local persistence in IndexedDB: recently opened projects survive reloads.
 * Nothing ever leaves the device. Datasets larger than the cap are kept
 * only for the current session (with a note in the UI).
 */
import type { Dataset } from './types.js';

export interface StoredProject {
  id: string;
  name: string;
  columns: Dataset['columns'];
  rows: string[][];
  updatedAt: number;
  rowCount: number;
}

export interface RecentProject {
  id: string;
  name: string;
  updatedAt: number;
  rowCount: number;
  columnCount: number;
}

/** Above this many cells we skip persisting the full dataset. */
export const PERSIST_CELL_CAP = 250_000;

const DB_NAME = 'sheetslicer';
const STORE = 'projects';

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

export async function saveProject(dataset: Dataset): Promise<boolean> {
  const cells = dataset.rows.length * Math.max(1, dataset.columns.length);
  if (cells > PERSIST_CELL_CAP) return false;
  try {
    const record: StoredProject = {
      id: dataset.id,
      name: dataset.name,
      columns: dataset.columns,
      rows: dataset.rows,
      updatedAt: Date.now(),
      rowCount: dataset.rows.length,
    };
    await tx('readwrite', (s) => s.put(record) as IDBRequest<string>);
    return true;
  } catch {
    return false;
  }
}

export async function listProjects(): Promise<RecentProject[]> {
  try {
    const all = await tx<StoredProject[]>('readonly', (s) => s.getAll() as IDBRequest<StoredProject[]>);
    return all
      .map((p) => ({
        id: p.id,
        name: p.name,
        updatedAt: p.updatedAt,
        rowCount: p.rowCount,
        columnCount: p.columns.length,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12);
  } catch {
    return [];
  }
}

export async function loadProject(id: string): Promise<Dataset | null> {
  try {
    const p = await tx<StoredProject | undefined>(
      'readonly',
      (s) => s.get(id) as IDBRequest<StoredProject | undefined>,
    );
    if (!p) return null;
    return { id: p.id, name: p.name, columns: p.columns, rows: p.rows };
  } catch {
    return null;
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    await tx('readwrite', (s) => s.delete(id));
  } catch {
    /* storage unavailable — nothing to do */
  }
}
