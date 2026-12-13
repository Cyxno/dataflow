# Fase G review — PR #10 (`feat/dataflow-0.6-polish`)

Head `95eeb1a` vs stack base `f691a00`. Scope: `CommandPalette.svelte`
(new), App palette wiring + Ctrl/Cmd+K handler, `app.css` global
`:focus-visible`, MergeWizard `aria-current`, ApiWizard load-seed fix
(Fase F M2 residual), palette locales ×4, palette e2e, executor perf
spot-check. (Diff also commits the Fase C–F review artifacts — docs only.)

Evidence: CI run 49178022192 **success** on head (both jobs, verified via
`gh` after completion); local unit **654 passed**; `pnpm check`
**0 errors / 12 warnings** (baseline exact). Read-only review.

## Verdict: GO for Fase G completion

No Critical/High/Medium findings. The palette's keyboard handling,
focus management, and action wiring are correct on every reachable
path checked; remaining items are Low a11y/CSS polish suitable for the
Fase H pass. The Fase F residual (arrayHandling seed) is closed.

---

## Findings

### Critical / High / Medium

_None._

### Low

- **L1 — Listbox options are tabbable `<button>`s (combobox pattern drift).**
  Items render as `<button role="option">` (`CommandPalette.svelte:90-99`):
  they remain in the tab order, so Tab moves focus off the input onto
  option buttons, while `aria-activedescendant` assumes focus stays in
  the combobox. Practical impact is mild (arrows still drive
  `activeIndex`, Enter/Space on a focused button selects the intended
  row, mouseenter syncs highlight), but strict ARIA practice for this
  pattern is `role="option"` on non-focusable elements with the input
  retaining focus. Fase H a11y pass: drop tabbability
  (`tabindex="-1"` on options) or switch to button-only semantics
  without listbox roles.
- **L2 — No focus return on palette close.** Autofocus targets the input
  (`:28-30`), but nothing restores focus to the invoker on
  close/select; focus falls to `<body>`. This matches the existing
  `Dialog.svelte` pattern (trap-in, no restore — checked), so it is
  house-consistent rather than a palette regression. Still the cheapest
  a11y win available: capture `document.activeElement` on open, restore
  on close (except when an action navigates views).
- **L3 — Join/Refresh palette actions are DOM-click coupled.**
  `executePaletteAction` clicks `[data-testid="editor-join"]` /
  `[data-testid="editor-refresh-api"]` (`App.svelte`). The refresh
  button only exists when the active sheet has `apiConnectionId`, but
  the palette lists `refresh-api` for *every* editor sheet — selecting
  it on a non-API sheet silently no-ops (palette closes, nothing
  happens, no feedback). Same silent no-op class if Editor renames a
  testid. Prefer direct callback props (Editor exposes
  `openJoin`/`openRefresh` functions) or gate the action's presence on
  the same condition as the button. UX-only; no safety impact (join
  dialog and refresh dialog retain their own guards).
- **L4 — Global `:focus-visible` overrides intentional `outline-none`
  and shifts cell outline.** The unlayered rule in `app.css` (end of
  file) beats Tailwind's layered `outline-none` at equal specificity:
  the palette search input (autofocused text input ⇒ `:focus-visible`
  matches) and other `outline-none` surfaces (e.g. wizard headings with
  `tabindex="-1"`) now render the accent outline. For `.cell-input`
  (own `outline: 2px solid var(--accent); outline-offset: -2px` at
  `app.css:141`), the later global rule wins on keyboard focus and
  shifts the outline from inset `-2px` to outset `+2px` — visible
  change in the grid (possible overlap/clip against neighbours).
  Mouse users are mostly unaffected (buttons don't match
  `:focus-visible` on click in Chrome; text inputs do by heuristic,
  gaining a ring alongside their border — consistent if slightly
  noisy). Fase H: scope the global rule (e.g. `:focus-visible { … }`
  after utilities with `.cell-input` re-asserted inset, or exclude
  `[outline-none]` intent via a utility override). No functional harm.
- **L5 — Escape with shortcuts dialog *and* palette both open closes
  both.** App's window handler (registered first) closes
  `shortcutsOpen` on Escape without stopping propagation;
  CommandPalette's own window handler then also fires `onClose`.
  Reachable only by opening the palette while ShortcutsDialog is open
  (Ctrl+K is checked before everything, `App.svelte` handler). Minor;
  `stopPropagation` in the App Escape branch or exclusive-open state
  would fix.
- **L6 — Palette e2e gaps.** Covered: Ctrl+K open, filter, Enter-run,
  click-run, wizard navigation. Uncovered: Escape close, arrow-key
  navigation/wrap, Enter on empty filter (no-op path), Cmd+K (macOS),
  editor-context actions (join/refresh/sample gating). The uncovered
  paths are the ones with the most custom logic (move/empty-guard);
  add at least Escape + arrows-empty cases in Fase H.

### Informational (verified sound)

- **Keyboard correctness:** Ctrl/Cmd+K is the *first* check in App's
  shortcuts handler — before the typing guard — so it toggles reliably
  while typing in the palette input itself, in cells, or anywhere
  (`preventDefault` included). Palette-local keys: Escape closes;
  ArrowDown/Up `preventDefault` + modulo wrap in `move()` with
  empty-list early return; Enter `preventDefault` + bounds-safe
  `filtered[activeIndex]` read (query changes reset `activeIndex` via
  `$effect`, and `aria-activedescendant` is guarded by existence).
  No form element exists, so no implicit-submission path.
- **Contextual actions are correctly scoped:** `sample` only listed on
  home; `home` only off-home; `join`/`refresh-api` only in editor;
  `api-import` passes `view === 'editor'` so append semantics match
  the SheetTabs entry point; unsupported ids fall through the switch
  harmlessly after close.
- **Backdrop click:** `e.target === e.currentTarget` on the outer
  fixed div correctly ignores clicks on panel children (panel is a
  child element, clicks inside it have a different target).
- **ARIA wiring (modulo L1):** combobox input with
  `aria-expanded`, `aria-controls` → listbox id, stable option ids
  `cmd-palette-<id>` matching `aria-activedescendant`,
  `aria-selected` mirrors `activeIndex`, mouseenter syncs highlight.
  MergeWizard steps gained `aria-current="step"` (ApiWizard already
  had it) ✓.
- **Fase F residual closed:** `loadIntoForm` now seeds form
  `arrayHandling` from the stored connection, so load→save without
  fetching no longer clobbers `expand-safe`/`separate-sheet`.
- **Perf spot-check:** 250k-record single-page executor test with a
  15s bound. Meaningful as a regression tripwire (catches accidental
  quadratic blowups; local/CI execution is ~1s scale via fake fetch)
  but loose — it would not catch a 5–10× slowdown, and it measures
  fetch+parse only, not wizard assembly (the ADR-0003 >2s long-task
  trigger it gestures at). Flake risk at 15s under CI load is low
  (in-memory fake response, no network). Acceptable as a sanity bound;
  tighten to ~5s once runner variance is characterized.
- **Locales:** 9 new palette/focus keys… (palette keys added ×4
  locales; `common.close` pre-existing) — parity type-enforced and
  svelte-check clean at baseline warnings.

---

## Conclusion

Fase G delivers exactly its scope: palette works via keyboard and
mouse with correct toggling/focus/filter semantics, focus-visible is a
net a11y gain with cosmetic side effects (L4), MergeWizard reaches
aria parity with ApiWizard, and the Fase F seed residual is closed.
Suite evidence: CI green on head (both jobs), 654 unit tests,
svelte-check at baseline. **GO for Fase G completion**; L1–L6 are
Fase H polish items, none blocking.
