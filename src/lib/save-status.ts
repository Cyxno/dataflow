/**
 * Autosave status state machine (0.3.1 Phase C) — pure reducer.
 *
 * Race safety: every change increments `requestSeq`. A save attempt
 * captures the sequence at dispatch (`beginSave` returns it); when the
 * async IndexedDB write completes, `completeSave` only applies the
 * result if its sequence is still the latest request. A slower older
 * save can therefore never overwrite a newer dirty/saving state, and
 * a completion can never mark unsaved newer changes as saved.
 *
 * Status semantics:
 *  - dirty:   changes exist that have not been handed to IndexedDB yet
 *  - saving:  an IndexedDB write for the latest request is in flight
 *  - saved:   the latest request completed successfully
 *  - error:   the latest request failed (retry re-dispatches)
 *  - session: deliberately not persisted (workbook over the cell cap)
 * Workbook switches reset via `createSaveState()` (a freshly loaded
 * workbook is by definition persisted → 'saved').
 */
export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error' | 'session';

export type SaveOutcome = 'saved' | 'error' | 'skipped';

export interface SaveState {
  status: SaveStatus;
  /** Monotonic counter, bumped on every change request. */
  requestSeq: number;
  /** Sequence of the in-flight save, or null when idle. */
  inFlightSeq: number | null;
  lastSavedAt: number | null;
}

export function createSaveState(requestSeq = 0): SaveState {
  return { status: 'saved', requestSeq, inFlightSeq: null, lastSavedAt: null };
}

/** A change happened that is not yet persisted. */
export function markDirty(state: SaveState): SaveState {
  return { ...state, status: state.inFlightSeq !== null ? 'saving' : 'dirty', requestSeq: state.requestSeq + 1 };
}

/** Dispatches a save attempt for the latest request sequence. Returns the captured seq. */
export function beginSave(state: SaveState): { state: SaveState; seq: number } {
  const seq = state.requestSeq;
  return { state: { ...state, status: 'saving', inFlightSeq: seq }, seq };
}

/**
 * Completes a save attempt. Stale completions (seq !== requestSeq, i.e.
 * a newer change already arrived) leave status untouched — the newer
 * request's own save will settle it. `now` is injected for tests.
 */
export function completeSave(
  state: SaveState,
  seq: number,
  outcome: SaveOutcome,
  now: number,
): SaveState {
  if (seq !== state.requestSeq) {
    // A newer change superseded this attempt; if nothing newer is in
    // flight either, the state stays dirty (a retry is scheduled by
    // the caller). Never mark saved from a stale completion.
    return { ...state, status: state.inFlightSeq === seq ? 'dirty' : state.status, inFlightSeq: state.inFlightSeq === seq ? null : state.inFlightSeq };
  }
  if (outcome === 'saved') {
    return { status: 'saved', requestSeq: state.requestSeq, inFlightSeq: null, lastSavedAt: now };
  }
  if (outcome === 'skipped') {
    // Intentionally not persisted (cell cap): distinct from both saved and error.
    return { ...state, status: 'session', inFlightSeq: null };
  }
  return { ...state, status: 'error', inFlightSeq: null };
}

export function isDirty(state: SaveState): boolean {
  return state.status === 'dirty' || state.status === 'saving';
}
