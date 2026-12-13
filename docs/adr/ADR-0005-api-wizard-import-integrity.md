# ADR-0005 — API wizard, import destinations, data integrity & refresh

- **Status:** Accepted (Fase B, 2026-12-13)
- **Date:** 2026-12-13

## Context

Import destinations today live outside the wizard:
`App.openImportResults(name, sheets, append)` (`App.svelte:271-301`)
either creates a new workbook or appends imported sheets as **new
worksheets** (first activated); existing sheets are never overwritten
or row-merged (`App.svelte:502`). Preview-before-apply is the house
pattern (`PreviewDialog` "never mutates data"; ImportWizard first-8-row
tables). Undo snapshots cover `{columns, rows}` only — a sheet swap is
exactly one undo step via the existing `pushHistory()` idiom.

## Decision

1. **New page-view wizard `ApiWizard`** (not a modal; no focus-trap
   burden — heading-focus pattern from ImportWizard), modeled on
   MergeWizard's stepper (with `aria-current="step"` added) and
   ImportWizard's config panels/footer. Steps:
   **1 Connection** (URL, method, query, headers/auth per ADR-0004,
   timeout) → **2 Fetch & Preview** (progress, cancel, page status;
   schema preview: sheets/record candidates, row/column counts,
   first-8-rows tables; JSON options: root path, array handling,
   separator, max depth — same semantics as the JSON file panel) →
   **3 Destination** (sheet name(s) editable, destination choice,
   optional "save connection" for non-secret config).
   Entry points: Home secondary row and SheetTabs add-menu
   (`data-testid="sheet-add-api"`), both new i18n keys (4 locales).
2. **Destinations (explicit semantics):**
   - *New workbook* — imported sheets become a workbook (existing flow).
   - *New sheet(s) in current workbook* — appended as new worksheets
     (existing flow; first activated). This is what "append" means
     everywhere in DataFlow today.
   - *Row-append into an existing sheet* — **not in 0.6.0** (needs
     column-matching semantics; deferred, documented limitation).
3. **Atomicity:** fetching/parsing never mutates the workbook. Apply
   happens once after preview confirmation, as one undo step
   (existing snapshot idiom). Cancel at any fetch stage discards all
   fetched pages; cancel during preview returns to the wizard with
   fetched data intact (re-preview without re-fetch).
4. **Schema handling on import:** sheets are built by the existing
   JSON machinery (flatten modes, `columnSources`, `columnTypes`
   hints per ADR-0001). Duplicate records are imported verbatim
   (no dedupe — matching all file importers; user tools exist).
   Ragged rows padded/truncated by `buildDataset` as today.
5. **Refresh (saved connections, Fase F):** explicit button only.
   Flow: re-enter secrets → fetch → **diff preview** (per sheet:
   rows added/removed/changed vs current grid; columns
   added/removed/renamed-by-label) → user picks per sheet:
   *Replace sheet* (one undo step) / *Add as new sheet* / *Discard*.
   - **Edited-since-import guard:** `apiGridHash` (ADR-0001) compares
     the sheet's current grid hash at refresh time; mismatch ⇒ strong
     warning in the diff preview (replace remains possible, never
     silent).
   - **Column-id stability:** on replace, columns whose label matches
     an existing column **keep that column's id** (recipes/cleaning
     profiles referencing ids keep working; label-based recipe
     resolution is the fallback). New labels get fresh ids; removed
     labels drop (preview calls this out).
   - Failed refresh (network/auth/caps) leaves the sheet untouched.
6. **No silent overwrite — ever:** no flow in 0.6.0 mutates an existing
   sheet's dataset without the diff preview + explicit choice.
   Initial import creates only new sheets/workbooks.

## Alternatives considered

- **Extend ImportWizard with a source union:** viable but invasive
  (`FileEntry` assumes `File`+bytes at `:127-141,260`); a dedicated
  wizard reusing the JSON panel *semantics* (extracting a shared
  `JsonOptionsPanel` is a Fase D implementation choice) keeps the
  file flow untouched. Revisit if panel duplication grows.
- **Synthetic File hack:** rejected as design (ADR-0003) — provenance
  and connection state have nowhere to live.
- **Auto-refresh/polling:** rejected for 0.6.0 (explicitness + secret
  model make background refresh impossible anyway).

## Consequences

- Destination/undo/preview guarantees users already trust extend to
  API data unchanged; the only new UX concepts are connection config,
  origin confirmation (ADR-0002) and refresh diffs.
- Refresh replace is a dataset swap under the existing history system
  — undo brings back the pre-refresh grid exactly.

## Security impact

Atomic apply + no-mutation-before-confirmation means a malicious or
broken response can never damage an existing workbook; worst case is
a discarded preview. Secrets never enter the apply path (ADR-0004).

## Privacy impact

Preview shows fetched data only to the user; nothing leaves the device
except the API requests themselves (ADR-0002 copy reconciliation).

## Test requirements

- E2E: full golden path (route-fulfilled API → preview → new workbook;
  → append sheets), cancel mid-fetch (no mutation), destination
  choices, refresh diff (changed/added/removed rows+columns),
  edited-since-import warning, replace-is-one-undo, failed refresh
  leaves sheet untouched, column-id preservation on replace.
- Unit: grid-hash stability/sensitivity; diff computation
  (rows/cols added/removed/changed, label matching rules).
