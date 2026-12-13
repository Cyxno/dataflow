# DataFlow 0.6.0 — Fase G Report: UX, Accessibility & Performance Polish

Branch: `feat/dataflow-0.6-polish` (stacked on PR #9) · PR #10
Head reviewed: `95eeb1a…` · CI: run `49178022192` success · Review: GO
(no Critical/High/Medium — [FASE-G-REVIEW.md](adr/FASE-G-REVIEW.md))

## Delivered

- **Command palette (Ctrl/Cmd+K):** filterable action list with
  combobox/listbox semantics, arrow-key navigation, Enter to run,
  Escape/backdrop close. Contextual actions: Import from API (append
  semantics in editor), sample data (home only), join sheets and
  refresh API data (editor, via the existing toolbar buttons), theme
  toggle, keyboard shortcuts, go home. New `palette.*` i18n namespace
  (9 keys × 4 locales, parity type-enforced).
- **Accessibility:** global `:focus-visible` outline; `aria-current="step"`
  added to MergeWizard step pills (previously visual-only); palette
  heading/initial focus follows house patterns.
- **Fase F residual closed:** loading a saved connection now seeds the
  `arrayHandling` form state, so load→save without an intervening fetch
  preserves stored import options.
- **Performance evidence:** executor spot-check at 250k records
  (~77 ms in CI for fetch+parse with in-memory fake — sanity tripwire,
  not a benchmark claim); no workerization (ADR-0003 revisit trigger
  not met); no new dependencies.

## Validation

- Unit: **654 passed** (incl. perf spot-check), typecheck clean,
  svelte-check 0 errors / 12 warnings (baseline exact), build green.
- E2E: **104 passed** in CI (incl. new palette keyboard flow:
  Ctrl+K → filter "theme" → Enter toggles dark; Ctrl+K → "api" opens
  the wizard).

## Deferred / known Lows (reviewer-confirmed, non-blocking)

- Palette options are tabbable buttons rather than pure
  activedescendant focus retention (works in practice; L1).
- No focus return on palette close (matches existing Dialog pattern; L2).
- `refresh-api` palette action listed for non-API sheets is a silent
  no-op via the missing toolbar button — fixed by gating on the active
  sheet's provenance in Fase H.
- Global `:focus-visible` overrides some `outline-none` utilities
  (cosmetic, L4); Escape can close both palette and shortcuts dialog
  when both are open (guarded in Fase H, L5).
- PWA service worker/offline polish and compressed share links remain
  out of scope for 0.6.0 (separate security design required for both);
  profile/profiling improvements beyond the existing quality panel are
  likewise deferred without regression.
