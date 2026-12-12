# SheetSlicer

**From raw data to polished spreadsheets.**

SheetSlicer turns messy CSV files into clean, professional Excel spreadsheets —
for people who would rather not wrestle with Excel formulas, pivot tables or
ribbon menus. Open a file, tidy it with plain-language controls, export a
polished `.xlsx` (or `.csv`). That's it.

- **Private by design** — everything runs locally in your browser. Files are
  never uploaded; there is no account, no telemetry, no analytics.
- **Lightweight & self-hostable** — a single static site served by nginx in
  one small Docker container. Perfect for Unraid or any home server.
- **Free and open source** (MIT).

![SheetSlicer editor](docs/screenshot.png)

## Features

**Import**
- Drag & drop or pick a file; comma, semicolon, tab and pipe separators with
  automatic detection (adjustable in the preview)
- UTF-8 with or without BOM, quoted fields, ragged rows — explained in plain
  language instead of error codes
- Import preview with row/column counts before you commit

**Editor**
- Fast virtualized table (tested with 5,000+ rows) with sticky headers,
  row numbers, resizable and draggable columns
- Inline cell editing (double-click), undo (Ctrl+Z)
- Global search plus combinable per-column filters (contains, greater than,
  before/after, empty, …) and multi-column sorting (Shift+click)
- Column management: rename, hide/show, reorder, change detected type,
  duplicate, remove
- Automatic type detection: numbers, currency (€/$/£…), dates, yes/no —
  including European number formats (`1.234,56`) and percents
- Data overview bar: shown/total rows, empty cells, duplicate rows, column
  types, active filters

**Clean up (always with preview + undo)**
- Remove empty rows · Remove duplicate rows · Trim whitespace ·
  Normalize column names · Remove empty columns

**Data preparation (0.4.0)**
- Workbooks with multiple worksheets: XLSX import-all, sheet tabs,
  multi-sheet export
- Advanced duplicate finder: group duplicates by one or more key
  columns (exact / case-insensitive / whitespace / normalized-text
  comparison), choose survivors per group, optionally fill missing values
- Split & merge columns: by delimiter (every/first/last), fixed width
  or regex; merge in a chosen order with separator, prefix/suffix and
  keep-source options
- Group & aggregate: count, sum, average, min, max, median, distinct
  count, first/last — onto a new worksheet or replacing the current one
- Advanced joins: multi-key inner/left/right/full joins, first-match or
  all-matches with a many-to-many safety gate (pre-counted, warned
  above 250k rows, refused above 1M)
- Transformation Recipes: reusable, versioned step sequences stored
  locally with JSON import/export; columns resolve by id → label →
  normalized label across files and fail loudly instead of guessing
- One generic preview dialog confirms destructive operations over the
  exact computed result (always exactly one undo step)

**Export**
- Excel `.xlsx` via Export Engine 2.0 (background worker, progress + cancel): styled headers, alternating row colours, frozen
  header row, AutoFilter buttons, fitted column widths, correct number /
  currency / date formats, real typed cells (not text)
- CSV export with selectable separator
- Export the current view (visible columns + filtered/sorted rows) or all data
- Spreadsheet formula injection is neutralised on export

**General**
- Dark/light themes (follows your system, remembered locally)
- Recently opened workbooks stored only in your browser (IndexedDB)
- Four complete UI languages: English, Nederlands, Deutsch, Français
- Fully responsive; keyboard-accessible core flows

## Quick start

### Docker (recommended)

```bash
docker compose up -d          # or: docker run -d -p 8080:8080 sheetslicer
```

Open http://localhost:8080. Change the host port with
`SHEETSLICER_PORT=9090 docker compose up -d`. No volumes or database needed —
it works well on Unraid (add the container, map port 8080, done).

### Local development

Requires Node.js ≥ 20 and pnpm ≥ 9 (corepack will provide pnpm).

```bash
pnpm install
pnpm dev        # http://localhost:5173
```

### Production build (static files only)

```bash
pnpm build      # → dist/
pnpm preview    # smoke-test the production build locally
```

Any static file server works; for nginx use the included
`nginx/default.conf.template` (SPA fallback, gzip, security headers,
immutable asset caching, `/healthz` endpoint).

## Privacy

SheetSlicer has **no backend**. CSV parsing and Excel generation happen
entirely in your browser with PapaParse and SheetSlicer's own XLSX engine. The app makes no network
requests besides loading its own static files (enforced by a strict
Content-Security-Policy in the Docker nginx config). "Recently opened"
projects live in IndexedDB on your device; delete them any time from the home
screen. There is no telemetry, analytics or third-party tracking of any kind.
Very large files (>250k cells) are kept only for the current session and are
not stored in "Recently opened".

## Technology

| Layer | Technology |
|---|---|
| Framework | Svelte 5 (runes) + Vite (no SvelteKit — static SPA) |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS 4 with a CSS-variable design-token system |
| CSV | PapaParse |
| Virtualization | TanStack Virtual (Svelte adapter) |
| Excel generation | Hand-rolled XLSX writer + fflate, in a Web Worker (Export Engine 2.0) |
| Excel import | Hand-rolled tokenizer parser over fflate unzip |
| Icons | Lucide |
| Persistence | IndexedDB (hand-rolled, no dependency) + localStorage for theme |
| Tests | Vitest (unit) + Playwright (end-to-end) |
| Deployment | nginx in Docker |

### Architecture

```
src/
  lib/            framework-free domain logic (pure, unit-tested)
    types.ts      data model: Dataset, Column, filters, sorts
    data-engine.ts type detection, filtering, sorting, cleaning, stats
    csv.ts        PapaParse import/export, delimiter detection
    xlsx-writer.ts Export Engine 2.0: streamed XML + fflate zip (worker-safe)
    excel.ts      export facade: worker dispatch, progress, cancellation
    excel-worker.ts Web Worker entry for workbook generation
    xlsx-import.ts .xlsx parsing: sheets, styles, shared strings, formulas policy
    format.ts     display formatting
    storage.ts    IndexedDB workbooks (record v2, on-read migration)
    workbook.ts   workbook/sheet model + per-sheet undo snapshots
    transform.ts  26-operation transformation engine + catalog
    duplicates.ts advanced duplicate detection (Fase 1)
    group.ts      group & aggregate engine (Fase 3)
    merge.ts      append/merge suggestions + join engines (v1 + v2)
    preview.ts    before/after diff + generic preview model (Fase 6)
    recipes.ts + recipe-engine.ts  versioned recipes, validation, runner (Fase 5)
    quality.ts    data-quality analysis (facts vs indications)
    i18n.ts + locales/  EN source of truth; NL/DE/FR full parity
    sample.ts     built-in demo dataset
  components/
    Home.svelte         landing, drop zone, recents
    ImportPreview.svelte delimiter/header check before opening (CSV)
    XlsxPreview.svelte     worksheet selection + preview (XLSX)
    MergeWizard.svelte     combine files: append mapping + joins
    Editor.svelte       toolbar, filters, virtualized table, columns panel
    TransformPanel.svelte  transformation builder + cleaning profiles
    DuplicateFinder.svelte  duplicate groups, survivor choice (Fase 1)
    SplitMergeDialog.svelte split/merge columns (Fase 2)
    GroupAggregateDialog.svelte group & aggregate (Fase 3)
    RecipesPanel.svelte    recipe manager (Fase 5)
    PreviewDialog.svelte   generic before/after confirmation (Fase 6)
    SheetTabs.svelte       worksheet tabs
    FindReplace.svelte     find & replace panel
    ProfilesDialog.svelte  cleaning profile builder
    ExportDialog.svelte export configuration
    Dialog.svelte       confirmations
  App.svelte            view state machine (home → preview → editor)
  app.css               design tokens (light/dark) + Tailwind theme
```

Key decisions:

- **No backend, ever.** All processing is client-side JavaScript; the
  "server" only serves static files.
- **Pure data engine.** Filtering/sorting/cleaning operate on plain arrays
  and return row *indices*, so the UI never copies whole datasets.
- **Rows are stored as raw strings** and converted to typed values only at
  export time, so editing never loses the original text.
- **Export Engine 2.0** (0.2): benchmarked against ExcelJS buffered
  (100k rows ≈ 2.7 s / ~900 MB heap) and write-excel-file (AutoFilter
  silently dropped). ExcelJS streaming is excluded from its browser
  bundle, so the engine is a small hand-rolled writer + fflate running
  in a Web Worker with progress and cancellation: 100k rows ≈ 0.7 s,
  250k ≈ 2.8 s, main-thread heap stays flat during export. ExcelJS is
  now a dev-only dependency used to verify exported files in tests.
- **TanStack Table was evaluated but not used**: SheetSlicer's needs
  (sorting/filtering as pure functions over row indices) are covered by the
  tested data engine, and the Svelte adapter's store-based reactivity
  conflicts with Svelte 5 runes. TanStack Virtual is used for rendering.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server |
| `pnpm build` | Production build to `dist/` |
| `pnpm preview` | Serve the production build |
| `pnpm check` | TypeScript + Svelte typecheck |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm test:e2e` | End-to-end tests (Playwright, builds + previews first) |

## Known limitations

- Excel import can import one worksheet or all of them; formula cells
  import as their last calculated values (counted and warned in the
  preview) — formulas are never preserved. The legacy binary .xls
  format is not supported (re-save as .xlsx).
- Recipes run on the active worksheet only; joins are not recipe steps
  yet (no stable cross-file second-source reference). Recipe column
  resolution by label can fail loudly when a column was renamed or
  removed — by design, never by guessing a position.
- Column types are detected heuristically; ambiguous date formats
  (e.g. `03/04/2024`) are interpreted day-first, and can be overridden per
  column in the Columns panel.
- Very large files: import works, but "Recently opened" persistence is
  skipped above 250k cells; extremely large exports may take a moment.
- Browser-only: no accounts, sync or collaboration (by design).

## Roadmap

- **0.2** — ✅ XLSX import, Export Engine 2.0 (worker-based), find &
  replace, saved filter presets and cleaning profiles.
- **0.3 / 0.3.1** — ✅ Multi-sheet workbooks and export, transformation
  engine (26 operations), export templates, left/inner joins, full
  EN/NL/DE/FR interface foundation, autosave, frozen columns.
- **0.4** — ✅ Data Intelligence: advanced duplicate detection,
  split & merge, group & aggregate, multi-key/right/full joins with
  many-to-many safety, Transformation Recipes, generic preview dialog.
- **Later** — Command palette (Ctrl+K, deferred from 0.4.0), optional
  server-free "share link via compressed URL", PWA install/offline polish.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and ideas:
[GitHub issues](.github/ISSUE_TEMPLATE/).

## License

MIT — see [LICENSE](LICENSE).
