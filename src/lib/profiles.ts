/**
 * Saved data-cleaning profiles — ordered lists of cleaning operations
 * stored in localStorage (browser-local only). Applying a profile runs
 * its operations in order under a single undo snapshot.
 */
import { uid } from './types.js';

export type CleanOpKind = 'emptyRows' | 'duplicates' | 'trim' | 'names' | 'emptyCols';

export const CLEAN_OP_LABELS: Record<CleanOpKind, string> = {
  emptyRows: 'Remove empty rows',
  duplicates: 'Remove duplicate rows',
  trim: 'Trim whitespace',
  names: 'Normalize column names',
  emptyCols: 'Remove empty columns',
};

export const ALL_CLEAN_OPS: CleanOpKind[] = ['emptyRows', 'duplicates', 'trim', 'names', 'emptyCols'];

export interface CleaningProfile {
  id: string;
  name: string;
  ops: CleanOpKind[];
  createdAt: number;
}

const KEY = 'sheetslicer-cleaning-profiles-v1';
const MAX_PROFILES = 20;
const OP_SET = new Set<string>(ALL_CLEAN_OPS);

export function loadProfiles(): CleaningProfile[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CleaningProfile[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p) =>
          p &&
          typeof p.name === 'string' &&
          Array.isArray(p.ops) &&
          p.ops.every((op) => OP_SET.has(op)),
      )
      .map((p) => ({ ...p, ops: [...new Set(p.ops)] }));
  } catch {
    return [];
  }
}

function persist(profiles: CleaningProfile[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(profiles.slice(0, MAX_PROFILES)));
  } catch {
    /* storage unavailable — profiles are a convenience */
  }
}

export function createProfile(name: string, ops: CleanOpKind[]): CleaningProfile {
  return {
    id: uid(),
    name: name.trim() || 'Untitled profile',
    ops: [...new Set(ops)],
    createdAt: Date.now(),
  };
}

export function addProfile(profiles: CleaningProfile[], profile: CleaningProfile): CleaningProfile[] {
  const next = [profile, ...profiles].slice(0, MAX_PROFILES);
  persist(next);
  return next;
}

export function removeProfile(profiles: CleaningProfile[], id: string): CleaningProfile[] {
  const next = profiles.filter((p) => p.id !== id);
  persist(next);
  return next;
}
