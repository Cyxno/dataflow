/**
 * Saved transformation profiles — named, ordered TransformStep
 * sequences stored in localStorage (browser-local only).
 *
 * v2 profiles store full TransformSteps. v1 profiles (0.2 cleaning
 * profiles with bare CleanOpKind strings) are migrated on load:
 * each old op becomes the equivalent parameterless step.
 */
import { TRANSFORM_CATALOG, type TransformStep } from './transform.js';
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

/** Maps a legacy clean-up op to its equivalent transformation step. */
export function cleanOpToStep(kind: CleanOpKind): TransformStep {
  switch (kind) {
    case 'emptyRows': return { kind: 'removeEmptyRows' };
    case 'duplicates': return { kind: 'removeDuplicates' };
    case 'trim': return { kind: 'trimWhitespace' };
    case 'names': return { kind: 'normalizeColumnNames' };
    case 'emptyCols': return { kind: 'removeEmptyColumns' };
  }
}

export interface CleaningProfile {
  id: string;
  name: string;
  steps: TransformStep[];
  createdAt: number;
}

const KEY = 'sheetslicer-cleaning-profiles-v1'; // Legacy SheetSlicer-era key — FROZEN: renaming orphans existing user data.
const MAX_PROFILES = 20;
const VALID_KINDS = new Set<string>(TRANSFORM_CATALOG.map((e) => e.kind));

function isValidStep(v: unknown): v is TransformStep {
  return (
    v != null &&
    typeof v === 'object' &&
    typeof (v as { kind?: unknown }).kind === 'string' &&
    VALID_KINDS.has((v as { kind: string }).kind)
  );
}

function migrateSteps(raw: unknown): TransformStep[] | null {
  if (!Array.isArray(raw)) return null;
  const steps: TransformStep[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      // v1 op kind
      if ((ALL_CLEAN_OPS as string[]).includes(item)) steps.push(cleanOpToStep(item as CleanOpKind));
      else return null;
    } else if (isValidStep(item)) {
      steps.push(item);
    } else {
      return null;
    }
  }
  return steps;
}

export function loadProfiles(): CleaningProfile[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown[];
    if (!Array.isArray(parsed)) return [];
    const out: CleaningProfile[] = [];
    for (const p of parsed) {
      if (p == null || typeof p !== 'object') continue;
      const rec = p as Record<string, unknown>;
      if (typeof rec.name !== 'string' || typeof rec.id !== 'string') continue;
      const steps = migrateSteps(rec.steps ?? rec.ops);
      if (!steps || steps.length === 0) continue;
      out.push({
        id: rec.id,
        name: rec.name,
        steps,
        createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function persist(profiles: CleaningProfile[]): void {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(profiles.slice(0, MAX_PROFILES).map((p) => ({ version: 2, ...p }))),
    );
  } catch {
    /* storage unavailable — profiles are a convenience */
  }
}

export function createProfile(name: string, steps: TransformStep[]): CleaningProfile {
  return {
    id: uid(),
    name: name.trim() || 'Untitled profile',
    steps: steps.map((s) => ({ ...s })),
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

export function renameProfile(profiles: CleaningProfile[], id: string, name: string): CleaningProfile[] {
  const next = profiles.map((p) => (p.id === id ? { ...p, name: name.trim() || p.name } : p));
  persist(next);
  return next;
}

export function duplicateProfile(profiles: CleaningProfile[], id: string): CleaningProfile[] {
  const src = profiles.find((p) => p.id === id);
  if (!src) return profiles;
  const copy: CleaningProfile = {
    ...src,
    id: uid(),
    name: `${src.name} copy`,
    steps: src.steps.map((s) => ({ ...s })),
    createdAt: Date.now(),
  };
  const next = [copy, ...profiles].slice(0, MAX_PROFILES);
  persist(next);
  return next;
}
