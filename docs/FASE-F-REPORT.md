# DataFlow 0.6.0 — Fase F Report: Workflow Integration

Branch: `feat/dataflow-0.6-workflow-integration` (stacked on PR #8) · PR #9
Head: `f691a00…` · CI: run `49177442750` success · Independent review: GO
([FASE-F-REVIEW.md](adr/FASE-F-REVIEW.md), re-verified after fixes)

## Delivered

- **Saved Sources management** in ApiWizard step 1: search/filter list of
  saved connections (name, URL, last-fetch status), Load (fills the form;
  secrets stay empty — memory-only), Test (1-page fetch via the Fase C
  executor with touch bookkeeping; **POST connections refused** at test
  time like refresh), Duplicate, Delete. Saving happens in step 3 through
  the full validation + secret-free persist projection, including the
  connection's import options (rootPath/arrayHandling/separator) and
  origin; load→fetch restores those options into the preview.
- **Refresh** (Editor): button appears only on sheets with API provenance.
  Dialog prompts for session secrets (per stored auth kind), executes
  **GET only** (POST connections refused with a clear message), shows a
  positional diff (added/removed/changed rows, column deltas), warns when
  the sheet was edited since import (grid hash), then applies atomically:
  replace (one undo step, column ids preserved by label) or add-as-new
  (all datasets pre-built before any sheet is added). Cancel/failure
  leaves the workbook untouched. Provenance (origin/fetchedAt/connection/
  hash) restamped on every apply.
- **Recipe `apiFetch` step (ADR-0006):** reference by connection id only;
  allowlist param validation + first-position rule; sync runner refuses
  it; panel executes fetch (secret prompt when needed) → remaining steps
  via the shared engine core → shared PreviewDialog confirm. POST replay
  refused at both panel and runner layers; missing connection fails loud
  with data untouched; legacy recipes unaffected.
- **Join existing sheets:** `datasetToMergeSource` adapter + JoinDialog
  over the existing engine (inner/left/right/full, multi-key, match-all
  opt-in, case sensitivity, engine pre-count with the 1M-row guard),
  result as a new sheet.
- Refactor: `buildDataset`/`worksheetsFromImportResults` extracted to
  `src/lib/import-build.ts` (behavior-identical, unit-pinned), enabling
  id-preserving refresh builds.

## Evidence

- Unit: **653 passed** (38 files) — incl. schema extensions, touch/upsert,
  import-build extraction + id preservation, refresh diff, recipe
  validation/engine refusal, recipe-fetch outcomes (missing/POST-refused/
  success/sheetName hard-fail).
- E2E: **103 passed** in CI (8 new workflow tests: refresh replace-as-one-
  undo, edited-warning, POST-refresh refused, recipe apiFetch happy path,
  bearer prompt + sentinel absence, missing-connection, join creation,
  saved-sources CRUD/search).
- Security review: no Critical/High; 3 Mediums (POST test bypass,
  load→save dropped import options, add-as-new atomicity) fixed and
  re-verified resolved. Residual Low accepted into Fase G: seed
  `arrayHandling` form state on load (load→save without fetch).

## Boundaries honored

No auth persistence (secrets memory-only), no POST refresh/replay, no
recipe credential material (id references only), no storage-identifier
changes, no production changes.
