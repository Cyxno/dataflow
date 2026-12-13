/**
 * Saved filter presets — small JSON documents in localStorage.
 * A preset captures the current search text, column filters and sort
 * order so a view can be restored with one click. Browser-local only.
 */
import type { ColumnFilter, SortSpec } from './types.js';
import { uid } from './types.js';

export interface FilterPreset {
  id: string;
  name: string;
  search: string;
  filters: ColumnFilter[];
  sorts: SortSpec[];
  createdAt: number;
}

const KEY = 'sheetslicer-filter-presets-v1'; // Legacy SheetSlicer-era key — FROZEN: renaming orphans existing user data.
const MAX_PRESETS = 30;

export function loadPresets(): FilterPreset[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as FilterPreset[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p) => p && typeof p.name === 'string' && Array.isArray(p.filters) && Array.isArray(p.sorts),
    );
  } catch {
    return [];
  }
}

function persist(presets: FilterPreset[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(presets.slice(0, MAX_PRESETS)));
  } catch {
    /* storage full/unavailable — presets are a convenience, not critical */
  }
}

export function createPreset(
  name: string,
  data: Pick<FilterPreset, 'search' | 'filters' | 'sorts'>,
): FilterPreset {
  return {
    id: uid(),
    name: name.trim() || 'Untitled view',
    search: data.search,
    filters: data.filters.map((f) => ({ ...f })),
    sorts: data.sorts.map((s) => ({ ...s })),
    createdAt: Date.now(),
  };
}

export function addPreset(presets: FilterPreset[], preset: FilterPreset): FilterPreset[] {
  const next = [preset, ...presets].slice(0, MAX_PRESETS);
  persist(next);
  return next;
}

export function removePreset(presets: FilterPreset[], id: string): FilterPreset[] {
  const next = presets.filter((p) => p.id !== id);
  persist(next);
  return next;
}
