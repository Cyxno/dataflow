# Fase F security review — PR #9 (`feat/dataflow-0.6-workflow-integration`)

Head `4837d58` vs stack base `8ef5c59`. Scope: connections schema
extensions (import options + last-fetch + upsert/touch), `import-build`
extraction, ApiWizard saved sources (load/save/test/duplicate/delete/
search), `RefreshDialog` (auth prompt, GET-only, diff preview,
edited-hash warning), Editor refresh wiring + App source paths,
recipe `apiFetch` (validator allowlist + first-position rule, engine
sync refusal, `applyRecipeSteps` extraction, `recipe-fetch` runner,
`RecipesPanel` async apply + `ApiSecretPrompt`), `JoinDialog` +
`datasetToMergeSource`. Basis: ADR-0001/0004/0005/0006/0007, Fase C–E reviews.

Evidence: CI run 49176800767 **success attempt 1** on head (verified via
`gh`; docker + build-and-test incl. 8 new `api-workflow` e2e). Local unit
re-run: **652 passed / 41 files** (brief's "642+34" does not match either
figure — 652 total unit tests observed). Read-only review.

## Verdict: GO-WITH-FIXES

No Critical/High. Three Mediums, all cheap and localized: POST
test-connection executes a real empty-body POST without the confirmation
every other POST path requires; load→save round-trip silently drops
stored import options (rootPath/arrayHandling/separator); refresh
"add as new" loop is not atomic despite the atomicity framing.
Refresh/recipe/join cores are otherwise sound: confirm-only mutation,
one-undo id-preserving replace, id-only recipe references with an
allowlist validator, POST refused at both recipe layers, secrets
memory-only throughout.

---

## Findings

### Critical / High

_None._

### Medium

#### M1. `testConnection` executes a real POST for POST connections — bypasses the POST-confirmation invariant

`ApiWizard.svelte` `testConnection(conn)` builds
`toExecutorConfig(conn, sessionSecretsFromForm())` and calls
`executeApiImport` directly. For a saved POST connection this sends a
real POST with an **empty body** (no `bodyJson` in the stored config) to
the endpoint — no `postConfirmed`-style gate anywhere on this path.
Every other execution path enforces the Fase E invariant pair:
RefreshDialog refuses POST outright (`isPost` branch + `doFetch`
guard), recipe runner refuses POST at both panel and runner layers.
An empty-body POST can still mutate (create-empty-resource endpoints).
The click is user-initiated on that connection's row, which caps
severity, but the feature's own rule — POST only behind explicit
confirmation — is silently dropped here.
**Fix:** refuse POST connections in `testConnection` with the same
localized `refresh.postRefused`-style message (or route through an
explicit confirm). One-branch change.

#### M2. Load→save round-trip silently drops stored import options (rootPath / arrayHandling / separator)

`loadIntoForm` restores url/method/query/headers/auth/pagination/
recordsPath but **not** `rootPath`, `arrayHandling`, or `separator`
(they aren't form state; `selectedRoot`/`arrayHandling` are
preview-stage state defaulting to AUTO/`json-string`). `saveConnection`
then writes `arrayHandling` from the (default) form state and includes
`rootPath` only if `selectedRoot !== AUTO_ROOT` — i.e. only if the user
re-fetched and re-chose a root in this session — and never writes
`separator`. Sequence: load a connection saved with `rootPath:'data'`,
`arrayHandling:'expand-safe'` → tweak name → Save → stored options are
gone/defaulted. Refresh and recipe-fetch then parse with the wrong
options (wrong root ⇒ wrong/empty sheets; wrong array handling ⇒
wrong columns) — silent config corruption of saved sources, the exact
data ADR-0005 refresh depends on. **Fix:** seed preview option state
from the loaded connection in `loadIntoForm` (selectedRoot/rootPath,
arrayHandling) and persist `separator` through load→save; add a
round-trip unit/e2e assertion (load → save → stored fields unchanged).

#### M3. Refresh "add as new" loop is not atomic (partial-apply on failure)

Editor `applyApiRefresh` mode `new` loops sheets calling
`onAddSheet(name, ds, source)` per sheet; App's `addGroupedSheet`
(source branch) creates + activates + **persists** each sheet
immediately. A throw mid-loop (e.g. `buildDataset` OOM on a
near-cap payload — plausible within ADR-0007 envelopes) leaves earlier
sheets added and persisted, later ones missing, and `refreshOpen`
still true, so a retry Apply duplicates the already-added sheets
(unique naming prevents collisions, not duplicates). This contradicts
the atomic-apply framing inherited from ADR-0005 ("Apply happens once
… as one undo step" — note add-as-new is also outside dataset undo by
design, like all appends). **Fix:** pre-build all datasets/source
pairs first (the only throw-prone step), then add; or snapshot-restore
on failure. Pre-building closes the realistic failure window.

### Low

- **L1 — Recipe `sheetName` miss silently falls back to first sheet.**
  `recipe-fetch.ts:53-56`: named sheet not found ⇒ `stamped.sheets[0]`
  instead of an error. A renamed upstream sheet silently substitutes
  the wrong data into later steps. Fail loud instead.
- **L2 — `RecipesPanel.runApiFetch` assumes `apiFetch` is `steps[0]`.**
  Validator guarantees first-position for *valid* recipes, and the
  panel flow requires an `apiFetch` step to exist; a hand-crafted
  stored recipe violating position (loaders validate, so unreachable
  via normal paths) would read the wrong step's params and fail as
  missing-connection — fail-safe. Use the found step's params for
  symmetry.
- **L3 — Refresh diff is positional and first-sheet-shown.**
  `diffGrids` compares rows index-wise over label-common columns
  (documented semantics in code) — an inserted row marks all following
  rows "changed". Duplicate labels (possible after manual column
  rename) resolve first-index only, undercounting diffs. Diff preview
  shows sheet[0] only (`refresh.firstSheetOnly` copy exists) while
  `new` mode adds *all* sheets — the preview understates `new` mode.
  Acceptable Fase F scope; document positional semantics in UI copy
  eventually.
- **L4 — Hash domain vs column renames.** Stored hash covers labels +
  cells (`provenance.ts`), so a pure column rename (no cell edits)
  triggers the edited-since-import warning. Intended-conservative
  (warning only, replace still previewed) — noted, no change needed.
- **L5 — JoinDialog recomputes `countJoinOutput` on every plan change**
  (derived `preCount`, `JoinDialog.svelte:77-85`) over full datasets;
  on 250k-row sheets each key-pair/mode tweak recounts synchronously.
  Engine counting is index-based, so this is jank risk, not correctness.
  Debounce or compute-on-apply-only if profiling complains.
- **L6 — A11y copy reuse:** close (×) buttons in RefreshDialog and
  JoinDialog use `aria-label={t('api.cancelFetch')}` ("Cancel fetch")
  for a close action; `ApiSecretPrompt` has Escape handling but no
  focus trap (RefreshDialog/JoinDialog have one). Cosmetic; fix with
  the Fase G a11y pass.
- **L7 — Recipe panel error surface:** non-`ApiFetchError` failures in
  `runApiFetch` surface raw `e.message` (adapter errors are static
  strings — no secret path found — but unlocalized English leaks into
  UI). Map to localized generic like the wizard does.
- **L8 — Test gaps:** no e2e for cancel-during-refresh-fetch
  (RefreshDialog cancel button/Escape path untested end-to-end;
  executor cancel is unit-covered from Fase C) and the join e2e's
  assertions (`ACME` + `Wireless Mouse` both present) would also pass
  under swapped left/right orientation with this fixture — orientation
  correctness rests on `merge.test.ts` unit coverage, which exists.
  The edited-warning e2e is genuinely end-to-end (real cell edit
  AMS→XXX, warning, replace restores) ✓.

### Informational (verified sound)

- **Refresh atomicity (replace path):** mutation only via Apply;
  `pushHistory()` precedes `setDataset` (exactly one undo) ✓;
  `onSourceChange` then swaps provenance on the active sheet (App
  always supplies it; absent-handler would leave a stale hash → false
  edited-warnings later — warning-only consequence, and unreachable in
  current wiring). Cancel during fetch: abort → `cancelled` error,
  `clearSecrets`, dataset untouched; no `onApply` path exists pre-confirm.
  POST refresh refused in dialog branch **and** `doFetch` guard.
  Diff-preview always precedes Apply; edited-hash warning is
  advisory-only (replace remains possible, never silent).
- **Recipe security:** validator is a true allowlist
  (`connectionId` non-empty string, optional `sheetName` string, any
  other key — nested or not — is an error); `apiFetch` must be step 0;
  sync engine refuses `apiFetch` both at `runRecipe` entry and inside
  `applyRecipeSteps`; runner re-refuses POST and missing connections
  fail loud with nothing applied (all-or-nothing preserved). Legacy
  recipes: validator changes are additive (new kind + new rule);
  existing tests green. `ApiSecretPrompt` clears on submit (before
  `onSubmit`), cancel/unmount (onDestroy); secrets exist only as the
  in-memory runner argument.
- **Saved sources:** load clears secrets first, maps secret headers to
  empty password fields, restores pagination via
  `applyPaginationToForm`; save builds kind-only auth specs (secret
  rows stored name+kind, no value field) and routes through
  `validateApiConnection` + persist projection; duplicate copies only
  stored shapes (no secret material can exist to copy) and drops
  last-fetch metadata; touch records outcomes for loaded/tested
  connections only. Kind-mismatch on test-connection sends the form's
  secret to the *saved* connection's origin (user-clicked) and surfaces
  as a normal auth error + `touch(false)` — fail-safe.
- **Join:** `allowManyToMany` is tied to the matchAll checkbox, which
  is the engine's required opt-in (`countJoinOutput.requiresOptIn`
  ⇐ matchMode all + multiplication; `buildJoinV2` throws without the
  flag) — consistent, and pre-count surfaces limit/opt-in state before
  Apply (button disabled on preCount error). Index bounds are guarded
  in the derived plan (`pairs` out-of-range ⇒ null plan) in addition to
  `resetPairs` on sheet change. Result naming collisions resolve via
  `createWorksheet` unique naming in `addGroupedSheet`. Result typing
  re-detects via `buildDataset` — same as file-join results today.
- **Extract equivalence:** `import-build.ts` `buildDataset` is
  byte-equivalent to the removed App implementation plus the
  `preserveIdsByLabel` option (default `{}` → identical behaviour;
  duplicate-preserved-id guard falls back to fresh `uid()`), and
  `worksheetsFromImportResults` moved verbatim. Full suite green
  (652 unit incl. new `import-build`/`refresh-diff`/`recipe-fetch`
  suites; 103 e2e in CI).
- **Refresh diff labelling:** duplicate-label first-index mapping is
  safe because adapter-produced labels are deduped at import; manual
  renames can create duplicates post-import (L3).

---

## Required fixes before Fase F GO

1. M1 — refuse (or confirmation-gate) POST in `testConnection`.
2. M2 — restore `rootPath`/`arrayHandling`/`separator` on
   load→save round-trip (+ assertion).
3. M3 — pre-build all datasets before the add-as-new loop.

All three are small, localized, and none touches the reviewed cores.
Everything else is Low/Informational or Fase G scope.

---

## Re-verification — fix commit `f691a00`

Scope: ApiWizard (test refusal + load/save prefs), Editor pre-build,
recipe-fetch sheetName hard-fail, close-button labels. CI run
49177442750 **success** on `f691a00` (verified via `gh`); local unit
suite **653 passed** (one new recipe-fetch test).

- **M1 RESOLVED.** `testConnection` returns early for POST connections
  with the localized `refresh.postRefused` message in `testResults` —
  before `testingId` is set, no fetch issued, no `touch` recorded.
  GET testing path unchanged.
- **M2 RESOLVED (one residual Low).** `loadIntoForm` captures stored
  `rootPath`/`arrayHandling` into `loadedParsePrefs`; after a fetch,
  `selectedRoot` is restored when the stored root is among the
  candidates and `arrayHandling` is restored from prefs;
  `saveConnection` falls back to the stored `rootPath` when no new
  root was chosen and preserves the stored `separator` from the
  loaded connection. Residual: saving *without* an intervening fetch
  still writes the form-default `arrayHandling` (`json-string`)
  over a stored `expand-safe` (prefs restore is fetch-gated), so the
  load→rename→save-without-fetch path remains lossy for that one
  field. Fail-safe direction (valid enum value, no corruption beyond
  option preference) — Low, non-blocking; seeding the form
  `arrayHandling` in `loadIntoForm` closes it fully.
- **M3 RESOLVED.** Add-as-new pre-builds every dataset
  (`result.sheets.map(buildDataset)`) before the first `onAddSheet`
  call; a build failure now leaves the workbook untouched. The add
  loop itself (create + persist per sheet in App) has no realistic
  throw window left.
- **Lows addressed:** recipe-fetch `sheetName` miss now throws
  `invalid-pagination` naming the sheet (no silent first-sheet
  fallback; unit test added); RefreshDialog/JoinDialog close buttons
  use `common.close`. Remaining Lows from the original review
  (positional diff semantics, JoinDialog recount perf, RecipesPanel
  unlocalized adapter messages, missing refresh-cancel e2e) are
  unchanged and stay Fase G scope.

### Updated verdict: GO for Fase F completion

All three Mediums resolved (M2 with the noted Low residual), CI green
on the fix head, local suite 653/653. No blockers remain for Fase F
sign-off.
