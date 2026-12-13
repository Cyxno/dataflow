# DataFlow Rebrand — Implementation Plan (Phase B)

Status: APPROVED FOR IMPLEMENTATION on branch `feat/dataflow-rebrand-foundation`
Base: `main` @ `bbcb20b` (tag `v0.5.0`), clean tree verified 2026-12-13.
Inputs: `REBRAND-INVENTORY.md` (A), `DATAFLOW-BRAND-GUIDE.md` (B), `DISTRIBUTION-MIGRATION-PLAN.md` (D),
`DOCUMENTATION-AUDIT.md` (E), `QUALITY-BASELINE.md` (F). Baseline: 528 unit tests green,
typecheck clean, `svelte-check` 0 errors / 12 pre-existing warnings, i18n 969 keys × 4 locales exact parity.

## 1. Decisions

### D1 — Compatibility identifiers are FROZEN (no rename, no migration)
The following stay byte-identical so existing SheetSlicer browser data opens transparently in DataFlow:

- IndexedDB name `sheetslicer`, version `1`, store `projects`, keyPath `id` (`src/lib/storage.ts:56-57,295,298`)
- localStorage keys: `sheetslicer-theme` (`index.html:13`, `src/App.svelte:127`), `sheetslicer-locale`
  (`src/lib/i18n.svelte.ts:21`), `sheetslicer-filter-presets-v1` (`presets.ts:18`),
  `sheetslicer-cleaning-profiles-v1` (`profiles.ts:42`), `sheetslicer-export-templates-v1` (`export-templates.ts:48`),
  `sheetslicer-import-profiles-v1` (`import-profiles.ts:52`), `sheetslicer-recipes-v1` (`recipes.ts:348`)
- Stored payload `version` / `formatVersion` fields in those records.

Rationale: renaming any of these silently orphans user workbooks/profiles (all loaders fail-soft to empty).
No migration is needed because the identifiers are internal. Each site gets a `// Legacy identifier —
renaming would orphan existing user data` comment. A literals-seeded regression test guards this (§4).

### D2 — Brand mark: Agent B framework, lead-refined geometry (v2)
B's v1 mark rendered plug-like at large sizes and mushy at 16px (verified by raster inspection).
Adopted geometry: three source nodes on flowing strokes converge into one solid hub node, then diverge
to two output nodes (import/connect → transform → explore/export). Flat `#2563eb` tile (existing accent
token; no gradient — Precision Calm). Favicon uses the simplified 2-in/2-out variant. The brand guide's
concept text is updated to match; token tables unchanged.

### D3 — Exported-file branding changes for NEW exports only
- XLSX `docProps/app.xml` Application + `core.xml` creator/title → `DataFlow` / `Exported with DataFlow`.
- ODS `<meta:generator>` → `DataFlow`.
- Default sheet name for unnamed data `SheetSlicer data` → `DataFlow data` (xlsx-writer, excel.ts, ods-writer, xml-adapter fallback).
- Download default base names `sheetslicer-export` → `dataflow-export`; recipes file `sheetslicer-recipes.json` → `dataflow-recipes.json`.
- XML generated namespace URN `urn:sheetslicer:namespace:<prefix>` → `urn:dataflow:namespace:<prefix>`.
  Safe: this URN is only invented when a prefix has no known URI; the importer treats URIs as opaque
  provenance metadata and accepts any value, so old files still import and round-trip. Golden test updated;
  a test asserts an old-URN file still imports.
- Importers are NOT changed to reject anything; creator metadata in files is ignored on import (verify by tests).

### D4 — User-visible copy
- `index.html`: title `DataFlow — Your data. Your workflow.`, new meta description, OG tags, favicon/manifest links.
  Pre-paint theme script keeps the `sheetslicer-theme` key (D1) with an explanatory comment.
- Header wordmark (`App.svelte:560`): `Data` + accent `Flow`, brand mark replaces the Lucide `Table2` tile glyph.
- Home hero: brand mark; `home.heroSub` rewritten to the DataFlow positioning (all 4 locales).
- i18n: the 15 branded keys × 4 locales rewritten (same keys, same placeholders) — `app.home`, `home.heroSub`,
  `app.toastOldXls`, `app.toastTooBig`, `xlsx.formulaNote`, `adapter.{jsonTooLarge,xmlTooLarge,xmlEntitiesRefused,
  xmlExternalDtd,odsTooLarge,odsEntities,odsTooWide,odsTooManyRows,xlsxTooLarge}`, `cat.changeType.desc`,
  plus `app.tagline` → `Your data. Your workflow.` (localized).
- Code comments naming SheetSlicer as the current product → DataFlow (comments only; storage-key literals untouched).

### D5 — PWA surface (additive, no plugin)
No manifest/SW exists today. Add `public/manifest.webmanifest` (name/short_name `DataFlow`, theme `#0b1220`,
background from theme tokens, `display: standalone`, relative `start_url`/`scope`), SVG favicon, PNG icons
(192/512 any + 512 maskable + 180 apple-touch) rendered from the brand SVGs, linked from `index.html`.
No service worker in this sprint (roadmap item, §9 of brief). Manifest paths are relative so any origin works.

### D6 — Versioning (recommendation; publishing stays gated)
Existing tag `v0.5.0` already points at the pre-rebrand release commit, so the rebrand cannot ship as
`0.5.0` without moving a tag (history rewrite — rejected). Recommendation: first DataFlow release =
**0.5.1 (rebrand/maintenance)**, then **0.6.0 (API Data Sources)**. This sprint sets
`package.json` name `dataflow`, description DataFlow, and version `0.5.1` on the feature branch only.
No tag, no release, no GHCR publish, no production change.

### D7 — Infrastructure files in this sprint vs rename-time
This sprint: Dockerfile gains OCI labels (title/description/license; `source` stays the current
`Cyxno/sheetslicer` URL — true until rename); repo `docker-compose.yml` rebranded (`dataflow` service/image/container,
`DATAFLOW_PORT` with `SHEETSLICER_PORT` fallback retained); `ci.yml` smoke-grep flips `SheetSlicer`→`DataFlow`.
NOT this sprint (approval gates A1–A9 in the distribution plan): GitHub repo rename, GHCR publish/default change
(incl. resolving the `sheetslicer` vs `sheetslicer-web` package-name discrepancy), Unraid compose changes,
`publish-ghcr.yml` default image name, nginx changes (none needed; no branding present).

### D8 — Historical material stays
`docs/0.*.md`, historical CHANGELOG blocks, `docs/phase-*.png`, LICENSE copyright line, and the two
`rc-*-docker-validation.yml` workflows are untouched. Compatibility test fixtures keep old literals.

## 2. Change list (implementation order)

1. Brand assets: final SVGs in `docs/rebrand/assets/`; copies + PNG renders in `public/`; `manifest.webmanifest`;
   `DATAFLOW-BRAND-GUIDE.md` concept text aligned to v2 geometry. New `src/components/DataFlowMark.svelte`.
2. `index.html` rebrand (title/meta/OG/icons/manifest; theme key preserved + comment).
3. `src/App.svelte` wordmark + mark; `src/components/Home.svelte` hero mark.
4. i18n: 15 keys × 4 locales (+ `app.tagline`) rewritten EN/NL/DE/FR; parity re-verified by script + existing types.
5. Writers/adapters: metadata, default sheet names, download filenames, XML URN (D3); comments.
6. `package.json` (name/description/version), README, CONTRIBUTING, issue templates, CHANGELOG `[Unreleased]`,
   new `SECURITY.md`. Historical docs untouched. README screenshot: keep path `docs/screenshot.png`;
   re-shoot from the built app during validation if Playwright screenshots permit, else flag.
7. Dockerfile labels; `docker-compose.yml`; `.github/workflows/ci.yml` grep flip.
8. New docs: `docs/roadmap/0.6.0-API-DATA-SOURCES.md`, `docs/roadmap/PRODUCT-ROADMAP.md` (Phase D, lead-authored).
9. Tests: update assertions pinning old export branding (xml golden URN, metadata, filenames, e2e title/wordmark);
   add compatibility regression (§4); keep all seeded-old-key literals.

## 3. UX improvements included (small only, §7 of brief)
Brand mark in header/hero; tagline surfaced in header (already `app.tagline`) and hero copy rewritten to the
new positioning; consistent `DataFlow` naming in download defaults; favicon/manifest/tab-title coherence.
No new features, no layout surgery, no new dependencies.

## 4. Compatibility regression test (brief §4)
New Playwright spec `tests/rebrand-compat.spec.ts`:
seed IndexedDB `sheetslicer` v1 `projects` store with a current-shape project record (literals, not app constants)
+ set all 7 `sheetslicer-*` localStorage keys with literal names (theme dark, locale, a filter preset, cleaning
profile, import profile, recipe, export template) → load app → assert DataFlow branding visible, seeded project
listed, dark theme + locale applied, profiles present → open project, edit a cell → reload → assert persistence →
export XLSX → assert download starts → assert no second/shadow database was created. Companion unit guard:
`DB_NAME`/`STORE` exported from `storage.ts` and asserted equal to the literals `'sheetslicer'`/`'projects'`.

## 5. Validation (Phase E)
`pnpm test`, `pnpm typecheck`, `pnpm check`, `pnpm build`, `pnpm test:e2e`; i18n parity script; grep sweep proving
no user-visible `SheetSlicer` remains in `src/` UI/`index.html` (compat literals enumerated explicitly);
manifest JSON validity; SVG XML validity + renders at 16/32/48/180/192/512; viewport spot-checks at
1440/1024/768/390/320 via Playwright screenshots; independent quality re-review (Agent F follow-up).
Docker unavailable locally → isolated CI validation plan in the distribution doc (existing `ci.yml` docker job).

## 6. Risks
R-01 DB/key rename orphans data → frozen by D1 + §4 tests. R-02 missed locale/wordmark surface → grep sweep with
allow-list. R-03 tests renamed in lockstep masking breakage → seeds use literals independent of app constants.
R-04 XML URN change → importer is URI-agnostic (verified in code) + old-file import test. R-05 compose env rename
breaks repo-file users → `SHEETSLICER_PORT` fallback retained. R-06 version/tag confusion → D6, no tags created.

## 7. Hard boundaries honored
No production/GHCR/GitHub-rename/tag/release/push actions. All work on `feat/dataflow-rebrand-foundation`;
push requires explicit approval (gate A2). Rollback = abandon branch; `main` and production untouched.
