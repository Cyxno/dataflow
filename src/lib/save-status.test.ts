import { describe, expect, it } from 'vitest';
import {
  beginSave,
  completeSave,
  createSaveState,
  isDirty,
  markDirty,
} from './save-status.js';

describe('save status state machine', () => {
  it('dirty → saving → saved happy path', () => {
    let s = createSaveState();
    expect(s.status).toBe('saved');
    s = markDirty(s);
    expect(s.status).toBe('dirty');
    const begun = beginSave(s);
    s = begun.state;
    expect(s.status).toBe('saving');
    s = completeSave(s, begun.seq, 'saved', 1000);
    expect(s.status).toBe('saved');
    expect(s.lastSavedAt).toBe(1000);
    expect(isDirty(s)).toBe(false);
  });

  it('dirty → saving → error, then retry → saved', () => {
    let s = markDirty(createSaveState());
    const first = beginSave(s);
    s = completeSave(first.state, first.seq, 'error', 0);
    expect(s.status).toBe('error');
    // retry: begin again (same requestSeq — nothing newer arrived)
    const retry = beginSave(s);
    expect(retry.seq).toBe(first.seq);
    s = completeSave(retry.state, retry.seq, 'saved', 2000);
    expect(s.status).toBe('saved');
    expect(s.lastSavedAt).toBe(2000);
  });

  it('rapid successive changes: only the latest completion applies', () => {
    let s = createSaveState();
    s = markDirty(s);
    const first = beginSave(s);
    s = first.state;
    // user keeps typing while the first save is in flight
    s = markDirty(s);
    expect(s.status).toBe('saving'); // in-flight still running
    // first (now stale) save completes successfully — must NOT mark saved
    s = completeSave(s, first.seq, 'saved', 111);
    expect(s.status).toBe('dirty');
    expect(s.lastSavedAt).toBeNull();
    // second save completes → saved
    const second = beginSave(s);
    s = completeSave(s, second.seq, 'saved', 222);
    expect(s.status).toBe('saved');
    expect(s.lastSavedAt).toBe(222);
  });

  it('stale error completion does not overwrite a newer saving state', () => {
    let s = markDirty(createSaveState());
    const first = beginSave(s);
    s = markDirty(s);
    const second = beginSave(s);
    s = second.state;
    s = completeSave(s, first.seq, 'error', 0);
    expect(s.status).toBe('saving'); // unaffected by stale failure
    s = completeSave(s, second.seq, 'saved', 5);
    expect(s.status).toBe('saved');
  });

  it('no changes: state stays saved and beginSave is harmless', () => {
    let s = createSaveState();
    const begun = beginSave(s);
    s = completeSave(begun.state, begun.seq, 'saved', 42);
    expect(s.status).toBe('saved');
    expect(s.lastSavedAt).toBe(42);
  });

  it('workbook switch resets to a fresh saved state', () => {
    let s = markDirty(createSaveState());
    const begun = beginSave(s);
    s = completeSave(begun.state, begun.seq, 'error', 0);
    expect(s.status).toBe('error');
    const fresh = createSaveState();
    expect(fresh.status).toBe('saved');
    expect(fresh.lastSavedAt).toBeNull();
    expect(isDirty(fresh)).toBe(false);
  });

  it('markDirty during error returns to dirty (next attempt can succeed)', () => {
    let s = markDirty(createSaveState());
    const begun = beginSave(s);
    s = completeSave(begun.state, begun.seq, 'error', 0);
    expect(s.status).toBe('error');
    s = markDirty(s);
    expect(s.status).toBe('dirty');
  });
});
