# Changelog

All notable changes to DataFlow (formerly SheetSlicer) are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.8.0] — 2026-12-15

Smart Import Detection: report-style spreadsheets are understood
structurally instead of assuming a clean table at A1. Titles and
metadata above the table, headers on any row, blank rows/columns,
formatting-only cells and merged titles no longer end up as data;
several tables on one sheet are detected and imported separately.
See `docs/SMART-IMPORT.md` (audit: `docs/SMART-IMPORT-AUDIT.md`).

### Added
- **Smart Import Detection engine** (`src/lib/formats/smart-import.ts`)
  for XLSX, ODS, CSV and TSV: content bounds (values only, never
  formatting), scored header detection with confidence
  (high/medium/low), preamble skipping, and multiple-table (block)
  detection. JSON/XML record selection is unchanged.
- **Detection panel in the import preview:** detected range, header
  row, first data row, confidence, skipped preamble rows and table
  count — plus manual **header-row** (automatic / none / specific row)
  and **table** selectors that override the automatic choice before
  import. Adapter options `headerRow` and `blockIndex` expose the same
  control programmatically; invalid values throw a plain-language
  error.
- **Precise empty-sheet messages:** formatting-only sheets, truly
  empty sheets, detected headers below preamble, low-confidence
  headers, multiple tables and merged ranges each get a specific
  explanation with a next step (all four locales).
- CSV adapter `encoding` option (utf-8/windows-1252/iso-8859-1) for
  byte inputs, matching the wizard's encoding choice.

### Fixed
- XLSX: a formatting-only row beyond 1,000,000 rows (Excel allows
  1,048,576) no longer rejects the whole worksheet; value-free rows
  are skipped during parsing instead of building huge sparse ranges.
- XLSX/ODS headers on rows 2+ (B1–B8 in the audit) are now detected
  instead of the title/metadata row being imported as the header or
  the real header becoming a data row; duplicate headers are
  recognised as headers (deduplicated to `Name`, `Name (2)`, …).

### Compatibility
- Existing import flows, profiles, storage keys and IndexedDB schema
  are unchanged. Legacy `hasHeader` adapter option keeps its meaning
  (`true` = header at the first content row). Detection metadata is
  additive (`ImportSheetResult.detection`). No new dependencies; all
  detection runs locally in the browser.

## [0.7.0] — 2026-12-14

Complete UI/UX overhaul ("Werkbladprecisie"): a recognisable, desktop-grade
data workspace built on a token-based design system. Presentation only —
no functional, storage, or security changes; existing workbooks, profiles,
recipes, saved API connections and preferences carry over verbatim.

### Changed
- **New visual identity:** own deep-blue accent (measured WCAG contrast in
  both themes), hairline-based surfaces instead of shadowed cards, a
  token-driven radius/shadow scale, and an explicit system font stack.
  Dark and light are separately tuned themes, not inversions.
- **Workspace:** compact app header with sheet tabs inline and a visible
  ⌘K button; editor toolbar on one row at desktop (grouped Bewerken /
  Transformeren / Inspecteren, Export pinned right); Quality, Columns,
  Transformations and Recipes consolidated into one tabbed inspector;
  Filters and Find/Replace are overlay strips that no longer push the
  grid down; denser 34px grid rows.
- **Every dialog and wizard** now uses the shared design-system
  primitives (Button, Menu, ModalShell with focus trap/restore, inputs,
  alerts, empty states) with consistent focus and Escape behaviour —
  one Escape press closes exactly one layer.
- **Responsive:** no horizontal overflow from 320px to 1920px, wrapped
  toolbar below 1024px, ≥40px touch targets on touch devices, sheet tabs
  with full keyboard navigation (arrows/Home/End, roving tabindex).

### Added
- Design-system primitives in `src/components/ui/` and visual-regression
  screenshot tests for home, editor, palette, dialogs and mobile.
- Storage-compatibility tests pinning all eight legacy `sheetslicer-*`
  localStorage keys plus the IndexedDB identifiers.

### Compatibility
- IndexedDB database `sheetslicer` / object store `projects` and all
  eight `sheetslicer-*` localStorage keys are unchanged — no migration,
  no data loss. CSP and security headers unchanged. No new dependencies.

## [0.6.0] — 2026-12-13

API Data Sources: fetch data directly from REST APIs in the browser,
transform it with the existing tooling, and export as usual. Still no
backend, no account, no uploads by DataFlow itself.

### Added
- **API import wizard:** GET and JSON POST from user-entered endpoints
  with query parameters and custom headers, all four pagination
  strategies (page, offset, cursor, next-link), response preview with
  JSON root/flattening options, and import into a new workbook or as
  new worksheets. Requests are capped (50 MiB per response, 100 MiB
  total, 250k records, 100 pages), cancellable, and origin-checked
  (redirects and next-links never silently change origin).
- **Authentication presets:** Bearer token, API key (configurable
  header), Basic, and custom headers (literal or secret-marked).
  Credentials exist **only in tab memory** — never in localStorage,
  IndexedDB, recipes, provenance, exports or logs (enforced by
  sentinel-absence tests). POST requires an explicit confirmation
  step and is never retried automatically.
- **Saved connections:** non-secret configurations (URL, method,
  pagination, import options, confirmed origin) with search, load,
  test, duplicate and delete. Secret-shaped query parameters are
  rejected at save time.
- **Refresh:** API sheets can be re-fetched (GET only) with a diff
  preview (added/removed/changed rows and columns), an
  edited-since-import warning, one-undo replace with stable column
  ids, or add-as-new-sheet — never a silent overwrite.
- **Recipe `apiFetch` step:** recipes can fetch from a saved
  connection by id (first step only, credentials resolved at run
  time; POST replay refused). Commands palette (Ctrl/Cmd+K) for
  quick actions, join dialog for existing sheets (inner/left/right/
  full, multi-key).

### Security
- CSP `connect-src` widened per ADR-0002 (`'self' https:` + loopback
  literals, all header copies) with a `CONNECT_SRC_EXTRA` env override
  for self-hosters to restrict allowed API origins.
- Publish workflow hardened (see 0.5.2): env-only inputs, strict SHA
  validation, GHCR overwrite guard, non-persisted checkout credentials.
- API provenance stores origin + fetch timestamp + connection
  reference + grid hash only — never URLs with queries or secrets.

### Compatibility
Existing workbooks, profiles and recipes are unchanged: storage
identifiers (IndexedDB `sheetslicer`, all `sheetslicer-*` keys) are
frozen, and API sheets remain ordinary `format:'json'` sheets for
every existing feature.

## [0.5.2] — 2026-12-13

Distribution and release-pipeline hardening on top of the 0.5.1 image.
No product-feature changes; application behavior is identical to 0.5.1.

### Security
- Publish workflow: all inputs now flow through `env:` (no shell
  interpolation), with strict fail-closed validation — `source_sha` must
  be exactly 40 lowercase hex characters and is required for
  branch-based (SHA-pinned) publishes.
- GHCR overwrite guard: publishing refuses to overwrite an existing
  image tag (checked before build/push); deliberate overwrites require
  `overwrite_tag=true` plus a pinned SHA and are logged with the
  existing digest. Transient registry errors fail closed.
- GitHub Actions checkouts no longer persist credentials
  (`persist-credentials: false`) in any workflow.
- Release-tag validation: tag-mode publishes verify the checked-out
  HEAD is exactly the requested tag.

### Fixed
- `manifest.webmanifest` is now served as `application/manifest+json`
  (previously `application/octet-stream`); CI asserts the manifest and
  favicon content types on every build.

### Changed
- OCI metadata single-sourced: the published image's `version` label is
  read from `package.json` at build time and `revision` records the
  exact commit SHA; the Dockerfile fallback label is kept in sync by
  test. Default publish target is the canonical
  `ghcr.io/cyxno/dataflow` package (`0.5.1` and the legacy SheetSlicer
  images remain untouched and pullable by digest for rollback).

### Quality assurance
- New distribution regression tests (OCI sync, MIME mapping, workflow
  guards, credential handling); negative dispatch tests prove invalid
  SHAs and existing-tag overwrites are refused before any push;
  independent security review of the pipeline.

## [Unreleased]

### Changed
- **Rebrand: SheetSlicer becomes DataFlow** (branch `feat/dataflow-rebrand-foundation`,
  planned for 0.5.1). New product name, tagline ("Your data. Your workflow."), logo and
  app icons, PWA manifest, refreshed documentation, and DataFlow creator metadata in
  newly exported XLSX/ODS/XML files. Existing browser data is fully compatible: the
  IndexedDB database (`sheetslicer`) and all `sheetslicer-*` localStorage keys keep their
  legacy identifiers on purpose, so workbooks, profiles and preferences from SheetSlicer
  open unchanged in DataFlow (see `docs/rebrand/IMPLEMENTATION-PLAN.md`). The no-backend,
  no-account, no-upload design is unchanged. Production (SheetSlicer 0.5.0) is untouched
  by this work; no release has been published from this branch.

## [0.5.0-rc.1] — UNRELEASED (release candidate)

Universal data formats on the unified workbook model. Production remains
0.4.0 until explicit release approval; see `docs/0.5.0-RC-VALIDATION.md`.

### Added
- **TSV** (Fase 2): `.tsv`/`.tab` import/export on the shared PapaParse
  engine (fixed tab, needed-only quoting), header toggle, detector support.
- **JSON** (Fase 3): native parsing with an iterative flatten engine —
  nested objects via dot paths, arrays as JSON text / expanded by index /
  separate worksheets, `data`-property and explicit root paths, typed
  export (pretty/compact, empty-cell modes, multi-sheet keyed objects,
  primitive arrays), prototype-safe unflattening.
- **XML** (Fase 4): `fast-xml-parser` 5.12.1 pinned as parser-only plus a
  hand-rolled serializer — record-element detection, attributes,
  namespaces, CDATA-as-text, repeated elements, strict entity/external-DTD
  refusal, XML injection-safe export. Lazy-loaded chunk.
- **ODS** (Fase 5): hand-rolled ODF package reader/writer on fflate —
  multi-sheet, typed cells (string/number/boolean/date/percentage/
  currency), cached formula values, ZIP-bomb header inspection before
  inflating; validated headless with LibreOffice in both directions.
- **Unified Import Wizard** (Fase 6): one flow for all six formats —
  automatic detection with manual correction at ambiguity, per-format
  configuration and preview, append support, delimited multi-file merge
  via the existing Merge Wizard.
- **Unified Export Wizard** (Fase 7): destination (rows + worksheet scope),
  format settings, live overview with expected file count, warnings and
  data preview; CSV/TSV multi-sheet handling as separate files, one ZIP
  (default), or one explicitly chosen sheet — never silently merged.
- **UX/i18n polish** (Fase 8): all adapter errors/warnings localized
  (EN/NL/DE/FR, 969 keys at exact parity), focus traps in dialogs,
  progressbar semantics, 320px responsive fixes.

### Security
- XLSX imports now inspect the ZIP central directory before inflating
  (entry/size/ratio caps, Fase 9); JSON/XML path resolution cannot traverse
  prototypes; prototype-pollution, zip-bomb, XXE and formula-injection
  payloads are covered by regression tests. Runtime dependencies have zero
  known advisories; remaining `pnpm audit` findings are dev-tooling only
  (see the RC validation document).

## [Unreleased]

### Added
- **Advanced duplicate detection** (0.4.0 Fase 1): find duplicate rows
  on one or more key columns with exact, case-insensitive,
  whitespace-normalized or normalized-text (NFKC + accents) comparison;
  preview groups, keep first/last or choose a survivor per group,
  optionally fill missing values from duplicates, then remove as a
  single undoable step. Frozen columns now also survive a workbook
  reload (0.4.0 D8 fix).
- **Split & merge columns** (0.4.0 Fase 2): split a column by delimiter,
  first/last delimiter, fixed width or validated regex, optionally
  keeping the source and naming the outputs; merge columns in a chosen
  order with a custom separator, prefix/suffix, and optional
  trim/skip-empty/keep-sources — with a live preview on the exact
  result and one undo step per application. Existing profiles and
  transform sequences keep working unchanged.
- **Group & aggregate** (0.4.0 Fase 3): group by one or more columns
  (blank keys form their own group by default) with count, count
  non-empty, sum, average, min, max, median, distinct count, first and
  last — multiple at once, sorted by group key or aggregate value.
  Results land on a new worksheet by default (original untouched) or
  replace the current sheet after confirmation as one undo step.
  Non-numeric values are skipped and reported, never treated as zero;
  currency metadata carries over to aggregate columns.
- **Advanced joins** (0.4.0 Fase 4): multi-column key pairs, inner,
  left, right and full outer joins, first-match (legacy default) or
  all-matches with an explicit many-to-many confirmation. Expected
  output is pre-counted before building: a warning above 250,000
  rows and refusal above 1,000,000. Right-column selection and
  prefixes are configurable; existing single-key joins are unchanged.
- **Transformation Recipes** (0.4.0 Fase 5): reusable, versioned step
  sequences (all transforms, filter/sort rows, find & replace,
  advanced duplicate removal and group & aggregate) stored locally,
  with a Recipe Manager (create, reorder/edit steps, preview, apply
  as one undo step) and JSON export/import. Columns resolve by id →
  label → normalized label across files, failing loudly instead of
  guessing. Cleaning profiles keep working unchanged alongside.
- **Generic preview dialog** (0.4.0 Fase 6): one reusable
  PreviewDialog over a typed preview model (before/after totals,
  column additions/removals/changes, capped samples with full-dataset
  statistics, warnings) now confirms split/merge, group-replace,
  recipe application and transform/clean operations. Row identity is
  explicit: aligned diffs only for same-shape in-place edits, opaque
  output samples for sort/filter/group/join-shaped results.
- **Polish & full localisation** (0.4.0 Fase 7): Deutsch and Français
  now cover all 816 UI keys at parity with English (compiler-enforced,
  no silent English fallback for known strings); dialog focus
  management with focus restoration, nested-Escape handling, and a
  remaining set of hardcoded UI strings moved to the catalogues.

## [0.2.0] — 2026-12-12

Export Engine 2.0, XLSX import and productivity features.

### Added
- **XLSX import** (.xlsx/.xlsm): worksheet selection, header detection,
  shared/inline strings, style-driven date & percent conversion.
  Formula cells import as their last calculated values with explicit
  counts and a preview warning — never silently. Legacy .xls gets a
  plain-language "save as .xlsx" message.
- **Find & Replace**: substring search (all columns or one, optional
  case sensitivity), match counter, next/previous navigation with
  scroll-to-cell and highlighting, replace one / replace all (undoable).
- **Saved filter presets**: name and reuse search + filters + sort
  combinations (localStorage, browser-local only).
- **Cleaning profiles**: save ordered clean-up step sequences and
  re-apply them under a single confirmation + undo (localStorage).

### Changed
- **Export Engine 2.0**: hand-rolled XLSX writer (fflate zip) running
  in a Web Worker with progress reporting and cancellation. Benchmarks
  at 100k rows: ~0.7 s vs ExcelJS ~2.7 s / +900 MB heap; 250k-row
  export ≈ 2.8 s with flat main-thread heap. Same formatting as before
  (styled headers, banding, freeze panes, AutoFilter, typed cells,
  number/currency/date formats). Large-export memory warnings added.
  ExcelJS is now a dev-only test dependency; the 940 kB runtime chunk
  is gone (worker chunk ≈ 19 kB).

### Fixed
- CSV parsing no longer overflows the call stack on very large files
  (300k+ rows) — column width is computed with a loop instead of
  spreading rows into `Math.max`.
- Excel exports now actually run in the Web Worker: Svelte $state
  proxies are not structured-cloneable, so the job is sent to the
  worker as JSON text (previously it silently fell back to blocking
  main-thread generation and cancellation was a no-op).

## [0.1.1] — 2026-12-12

Stabilization pass: production audit, real Docker build validation on
Unraid, real-world dataset validation (Dutch/European CSVs, formula-like
values, 50k-row and 260k-cell files) and a performance audit.

### Fixed
- Cell editor and column-rename inputs now receive focus (with text
  selected) when opened. Previously keyboard input went to the page,
  so edits typed right after double-clicking a cell were lost.

### Added
- Real-world regression tests (`src/lib/realworld.test.ts`) covering
  Dutch semicolon CSVs, European decimals, EUR currency, ambiguous
  day-first dates, quoted delimiters, Unicode, formula-injection
  exports (verified by reopening XLSX files), and large datasets.
- End-to-end test for inline cell editing focus/commit.

## [0.1.0] — 2026-12-12

First MVP.

### Added
- CSV import with drag & drop, delimiter auto-detection (comma, semicolon,
  tab, pipe), BOM handling, quoted-field support and an import preview with
  plain-language warnings.
- Virtualized data editor: sticky headers, row numbers, column resizing and
  drag-to-reorder, inline cell editing, undo (Ctrl+Z).
- Global search, multi-column filters (text/number/date/empty operators),
  multi-level sorting.
- Column management: rename, hide/show, reorder, type override, duplicate,
  remove.
- Automatic column type detection (number, currency, date, boolean),
  including European number formats and percents.
- Data cleaning with confirmation + undo: remove empty rows, remove
  duplicate rows, trim whitespace, normalize column names, remove empty
  columns.
- Data overview bar with row/column counts, empty-cell and duplicate
  statistics, active filter/sort indicators.
- Excel export (ExcelJS) with styled headers, banded rows, frozen panes,
  AutoFilter, fitted widths and typed cells; CSV export.
- "Current view" vs "all data" export modes.
- Formula-injection protection on export.
- Dark/light themes; recently opened projects in IndexedDB (local only).
- Sample dataset for instant trying-out.
- Docker image (nginx, gzip, security headers, /healthz) and Compose file.
- Unit tests (Vitest) and end-to-end tests (Playwright); GitHub Actions CI.
