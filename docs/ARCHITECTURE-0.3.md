# SheetSlicer 0.3 — Architecture Blueprint

Status: design proposal (no code changes). Grounded in an audit of the
0.2.0 codebase at commit `0797f3f`.

## 1. Audit of the 0.2.0 architecture

### 1.1 What exists today

| Area | Current state | Consequence for 0.3 |
|---|---|---|
| Data model (`src/lib/types.ts`, 77 lines) | `Dataset { id, name, columns: Column[], rows: string[][] }`; columns carry generated ids; `ViewOptions { filters, sorts, search }` is separate from data | `Dataset` becomes one worksheet inside a new `Workbook` aggregate. Column ids are per-dataset randoms — filters/presets referencing them **silently no-op on other files** (already true today). |
| Data engine (`data-engine.ts`) | Pure functions: parse/detect, `applyView` returns row indices, cleaning ops, stats, find/replace helpers. No copies of rows. | Reused as-is per worksheet. New pure modules slot beside it (`merge.ts`, `transform.ts`). |
| Editor (`Editor.svelte`, 1,087 lines) | Owns *all* per-dataset view state: search, filters, sorts, editing cell, rename, undo history (JSON snapshots), panels | The single biggest refactor risk. Multi-sheet needs this state **per sheet**. Recommended: extract a `SheetViewState` object held by the workbook store; Editor consumes one sheet at a time. |
| Import — CSV | PapaParse → rows → preview → `buildDataset()` in `App.svelte` | Becomes "create workbook with one worksheet". |
| Import — XLSX (`xlsx-import.ts`) | `listXlsxSheets(data)` + `parseXlsxSheet(data, target)` — already per-sheet, on-demand from retained bytes | Import-all-sheets is mostly a loop + progress UI. Formula policy (cached values + counts) carries over. |
| Export writer (`xlsx-writer.ts`, 345 lines) | Single-sheet hardcoded in ~5 places: `workbook.xml` emits one `<sheet>`, `[Content_Types].xml` one worksheet override, workbook rels fixed ids, output path fixed `xl/worksheets/sheet1.xml`, `generateXlsx(columns, rows, options)` signature | Generalize to N sheets; styles + shared strings stay **workbook-global** (smaller files, one style allocator). |
| Worker (`excel.ts` + `excel-worker.ts`) | JSON payload `{columns, rows, options}` (JSON because Svelte proxies aren't cloneable), progress per 5k-row chunk, cancel via `terminate()` | Payload becomes `{ sheets: [...] }`. For very large workbooks, JSON-stringify on the main thread is measurable (~100–300 ms per 250k rows); `$state.snapshot()` + structured clone is the alternative to benchmark in Phase A. |
| Storage (`storage.ts`) | IndexedDB `projects` store, one `Dataset` per record, keyed by dataset id; persistence skipped above 250k cells total | Becomes `StoredWorkbook` (v2) with a v1 reader for migration (wrap single dataset as a 1-sheet workbook). Cap becomes per-workbook total cells. |
| Presets / profiles (`presets.ts`, `profiles.ts`) | localStorage JSON; presets reference column ids; profiles are ordered `CleanOpKind[]` with no parameters | Presets: acceptable — document "presets belong to the file they were saved from" or match by label (see §7). Profiles: evolve op list into parameterized transform steps with a v1→v2 migration. |
| UI state (`App.svelte`) | View state machine `home → preview/xlsx-preview → editor`, one `dataset` `$state` | Becomes `home → import(previews) → workspace(workbook)`. Editor mounts per active sheet. |

### 1.2 What must NOT change

- Rows-as-strings model, typed conversion only at export (editing never loses raw text).
- `applyView` index-based view computation (no row copies).
- Worker export with progress/cancel; formula-injection safety; cached-value formula policy on import.
- All existing tests keep passing; CSV single-sheet workflow is byte-for-byte the same UX initially.

## 2. Proposed data model

```ts
// types.ts additions (Dataset/Column unchanged)
export interface Worksheet {
  id: string;              // uid, stable across renames
  name: string;            // Excel-safe: ≤31 chars, none of []:*?/\ , unique in workbook (case-insensitive)
  dataset: Dataset;        // columns + rows (unchanged shape)
}

export interface SheetViewState {           // extracted from Editor.svelte today
  search: string;
  filters: ColumnFilter[];
  sorts: SortSpec[];
  hiddenColumnIds: Set<string> /* via column.visible already */ ;
  scrollRowIndex: number;    // restore position on tab switch (nice-to-have)
  history: string[];         // undo snapshots (per sheet!)
}

export interface Workbook {
  id: string;
  name: string;              // file/workbook name (sanitized display name)
  sheets: Worksheet[];
  activeSheetId: string;
  viewBySheetId: Record<string, SheetViewState>; // in-memory; persisted only if cheap (see §5)
  createdAt: number;
  updatedAt: number;
}
```

Design rules:

- **Sheet identity is the worksheet `id`, never the name or index.** Renames/reorders can't break references.
- **Sheet names are validated at the model boundary** (`sanitizeSheetName()` in `types.ts` or a new `workbook.ts`): trim, strip `[]:*?/\`, collapse whitespace, truncate to 31 chars, ensure case-insensitive uniqueness with ` (2)` suffixes — same helper for import, create, rename, export.
- **View state lives outside `Dataset`** (as `ViewOptions` already does) but is now *retained per sheet* in the workbook store instead of dying with the Editor component.
- **Undo history is per sheet.** Cross-sheet undo (e.g. merge results) is out of scope.
- **Presets remain column-id based.** Multi-sheet doesn't make this worse; templates (§8) match by label because they must travel across files.

### Workbook operations (new `src/lib/workbook.ts`, pure)

`createWorkbook(name, sheets)`, `addWorksheet(wb, sheet)`, `removeWorksheet(wb, id)`,
`renameWorksheet(wb, id, name)`, `moveWorksheet(wb, id, toIndex)`,
`sanitizeSheetName(name, existingNames)`, `duplicateWorksheet(...)` (P1).
All return new workbook objects (consistent with the engine's no-mutation style); the store swaps state.

## 3. Component changes

```
App.svelte
  view: home | import | workspace
  workbook = $state<Workbook | null>          (was: dataset)
  activeSheet = $derived(...)                  (was: dataset directly)
  <Workspace>                                  (new shell, see UX doc)
    <SheetTabs/>                               (new: switch/add/rename/delete/reorder)
    {#key activeSheet.id}
      <Editor dataset={activeSheet.dataset} viewState={...} />   (existing, now receives its state)
```

- `Editor.svelte` keeps rendering/editing logic; its ~15 `$state` fields move into a `SheetViewState` object created/restored by the workspace (init from `workbook.viewBySheetId[sheet.id]`). Editor code changes are mostly mechanical (state reads/writes go through the passed object).
- `Home.svelte`: recent projects become workbooks (name, sheet count, total rows); drop zone also accepts multiple files → merge wizard; "Combine files" entry point.
- `ImportPreview` / `XlsxPreview`: gain an **“Import all worksheets”** mode (XLSX) that parses every sheet into a workbook; single-sheet choice keeps today's behaviour. CSV preview unchanged; multi-file selection routes to the merge wizard instead.
- New components: `Workspace.svelte` (tabs + toolbar hosting), `SheetTabs.svelte`, `MergeWizard.svelte`, `TransformPanel.svelte`, `ExportDialog` gains template section (§8).

## 4. Export engine evolution (multi-sheet writer)

Current coupling points and their generalization:

| Today (single-sheet) | 0.3 |
|---|---|
| `workbookXml(sheetName)` — one `<sheet>` | Emit N `<sheet>` entries, `sheetId` = index+1, `r:id` = `rId1..N` |
| `[Content_Types].xml` — one worksheet `Override` | One override per sheet (`sheet1.xml … sheetN.xml`) |
| `xl/_rels/workbook.xml.rels` — fixed rId1..3 | Worksheet rels rId1..N, then styles/sharedStrings rels |
| `generateXlsx(columns, rows, options)` | `generateXlsxWorkbook(sheets: SheetExport[], options)` where each entry is `{ name, columns, rows }`; old signature kept as a 1-sheet wrapper for tests/back-compat |
| Styles allocator per call | Allocator runs once over **all** sheets' columns (union of number formats) — xf indices shared workbook-wide |
| Shared strings per call | One workbook-level dictionary across sheets (dedupe wins; header labels shared too) |
| Progress `{rowsDone, totalRows}` | Same shape; totals summed across sheets; optional `sheetIndex` for the dialog label (“Sheet 2 of 3…”) |

Worker payload: `{ sheets: [{name, columns, rows}], options }`. Memory notes in §6.

CSV export in multi-sheet mode: exporting “all sheets” to CSV has no standard form — offer per-sheet download choice in the dialog (active sheet / each sheet zipped? No zip of CSVs in 0.3 — P2). XLSX is the multi-sheet format; CSV export stays per active sheet. This must be explicit in the dialog copy.

## 5. Storage evolution (IndexedDB v2)

- New record `StoredWorkbook { id, name, sheets: {id,name,columns,rows}[], updatedAt, totalCells, sheetCount }` (same object store, same key — workbook id).
- **Migration:** `loadProject` reads either shape: v1 `StoredProject` (has top-level `rows`) wraps into a 1-sheet workbook (sheet name from a sanitized `Data`/`Sheet1`); v2 read directly. Recents migration is lazy (on open), no bulk rewrite needed.
- **Cell cap:** apply to the *workbook total* (250k cells). If exceeded: persist nothing for that workbook and show the existing notice (per-sheet granularity is a P2 nicety). View state (filters/sorts/search) is **not** persisted in 0.3 — reopening a recent file lands on the sheet you left, with default view. (Persisting `SheetViewState` is cheap since filters are tiny; history snapshots are the expensive part — skip those.)
- Presets/profiles/templates stay in localStorage, unchanged keys, with additive migrations (§7, §8).

## 6. Performance & memory considerations

Baselines from 0.2.0: 250k-row import ≈ 2.2 s, heap ≈ 490 MB (rows are strings in memory — inherent); worker export 250k ≈ 2.8 s with flat main-thread heap.

- **Multi-sheet import-all:** parse sheets sequentially (existing parser is per-sheet on retained bytes). Total memory = all sheets' rows. Mitigation: warn in preview when total cells > 1M (“large workbook — import may use a lot of memory”) and keep per-sheet “import just this sheet” path. No streaming parse in 0.3.
- **Export payload:** JSON-stringifying 3×250k rows on the main thread ≈ 0.5–1 s and a large transient string. Benchmark `$state.snapshot()` + structured clone in Phase A; whichever wins ships. Worker generation itself is unaffected.
  - *Phase A result (measured):* for 250k rows × 4 cols of plain string data, `JSON.stringify` ≈ 34 ms + worker-side `JSON.parse` ≈ 42 ms vs `structuredClone` ≈ 87 ms — JSON wins for string grids (clone only wins for binary/typed-array payloads), and it reads through Svelte proxies natively whereas `structuredClone` throws `DataCloneError` on them. Decision: keep the JSON-string payload; revisit only if payloads contain binary data.
- **Merge:** append holds source + target + result simultaneously (≈3× rows, but rows are shared references until copied — `applyView`-style index mapping avoids copies for append; column remapping needs new row arrays only for mapped rows. Join builds a hash map over the right side's key column (strings) — fine to ~250k keys.
- **Transforms:** most ops map row→row creating new arrays (result = 2× dataset transiently). Preview computes on a 200-row sample for display + full-scan counts only where cheap (string ops) — document per-op. Undo snapshot already JSON-copies the dataset today; transforms inherit that cost (existing behaviour, unchanged).
- **Tabs switching:** `{#key}` remount re-renders the virtualized table (fast; virtualization means ~30 DOM rows). Scroll position restore via `SheetViewState.scrollRowIndex` + `virtualizer.scrollToIndex` on mount (P1 polish).

## 7. Merge & combine design (data layer)

New pure module `src/lib/merge.ts`. No SQL surface — two operations, plain-language names:

### Append (“Stack rows together”)
Input: target columns + source rows + mapping.
- Auto-match by normalized label (trim, case-fold, collapse spaces — reuse `normalizeColumnNames` logic).
- User adjusts per-source-column dropdowns (map to target column / “ignore” / “add as new column”).
- Missing target columns fill `''`; unmapped source columns dropped (or appended as new columns — user choice, preview shows them).
- Duplicate handling choice: **Keep all rows** / **Remove exact duplicates** / **Remove duplicates by chosen key columns** (reuse `removeDuplicateRows(rows, colIndexes)` — already supports key subsets).
- Output: new worksheet (named after merge) or appended to chosen sheet (P0: new sheet only — safer, reversible by deleting the sheet).

### Join (“Match rows by a key column”)
- Left join (default) and inner join toggle.
- User picks key column on each side (dropdowns of labels; types shown). Keys compared as trimmed strings (case-sensitive toggle).
- Right-side duplicate keys: **first match wins**, count reported (“12 keys appear more than once on the right — first occurrence used”).
- Colliding non-key column names get suffix from the right file name.
- Preview: match rate (% left rows matched), resulting row/column counts, first rows table.
- Explicitly **not** in 0.3: many-to-many joins, outer joins, join conditions beyond equality on one (composite P2) key pair.

Both operations produce a `MergePlan` (plain serializable object) so the wizard is a thin UI over testable functions; plans can be saved as part of a cleaning profile later (P2).

## 8. Transformations & templates

### Transformations generalize cleaning profiles

Today: `CleanOpKind` (5 kinds, no params) in `profiles.ts`, applied by `applyCleanOps` in the Editor. 0.3 unifies into **transform steps**:

```ts
export type TransformStep =
  | { kind: 'removeEmptyRows' } | { kind: 'removeDuplicates'; keyColumnIds?: string[] }
  | { kind: 'trimWhitespace' } | { kind: 'normalizeWhitespace' }   // collapse internal runs
  | { kind: 'normalizeColumnNames' } | { kind: 'removeEmptyColumns' }
  | { kind: 'splitColumn'; columnId: string; mode: 'delimiter' | 'fixedWidth'; by: string | number; into: number }
  | { kind: 'mergeColumns'; columnIds: string[]; separator: string; newLabel: string }
  | { kind: 'replaceValues'; columnId: string; pairs: { from: string; to: string }[] }
  | { kind: 'changeType'; columnId: string; to: DataType }
  | { kind: 'extractText'; columnId: string; mode: 'before' | 'after' | 'between' | 'position'; arg: string; arg2?: string; position?: [number, number] }
  | { kind: 'dateReformat'; columnId: string; format: string }      // token format, e.g. dd/mm/yyyy
  | { kind: 'roundNumber'; columnId: string; decimals: number }
  | { kind: 'stripAffix'; columnId: string; where: 'prefix' | 'suffix'; text: string };
```

Pure implementations in new `src/lib/transform.ts` (`(dataset, step) => dataset`), each with a `describe()` for the confirmation dialog and a `countAffected()` for previews. Migration: v1 profiles (`ops: CleanOpKind[]`) map 1:1 to parameterless steps on load.

Column-id fragility: steps reference column ids within one dataset — fine for profiles applied to similar files (same caveat as presets today); templates (below) match by **label** because they must travel across files.

### Export templates

```ts
export interface ExportTemplate {
  id: string; name: string;
  columnOrder: string[];              // labels, in export order
  hiddenLabels: string[];             // labels excluded from export
  formats: Record<string, { type?: DataType; currencySymbol?: string; percent?: boolean; formatCode?: string }>; // by label
  options: XlsxWriteOptions;          // styling/freeze/autofilter/sheet-name pattern
  sheetNamePattern?: string;          // e.g. "{file}" or fixed name (multi-sheet: "{sheet}")
}
```

Application is **non-destructive**: at export time, columns are selected/reordered by label (missing labels skipped with a note), format overrides flow into the writer via a new optional `Column.formatCode` (writer's `numFmtFor` checks it first) and type overrides via the existing typed-cell conversion. Stored in localStorage (`sheetslicer-export-templates-v1`) beside presets/profiles.

## 9. Regression risks

| Risk | Mitigation |
|---|---|
| Editor refactor breaks editing/undo/filters | Extract `SheetViewState` mechanically first (Phase A exit criteria: full existing e2e green with 1-sheet workbooks) |
| Writer multi-sheet breaks single-sheet files | Keep `generateXlsx` 1-sheet wrapper; reopen-tests for both paths (ExcelJS + importer round-trip) |
| Storage migration corrupts recents | Dual-read loader + migration unit tests on v1 fixture records; recents list unchanged UX |
| Workbook total memory (import-all + merge) | Cell-count warnings; per-sheet import path retained; caps documented |
| Worker payload regressions | Benchmark snapshot-clone vs JSON in Phase A; keep payload a string if clone loses |
| Column-id presets applied to wrong sheet | Presets scoped in UI to current sheet; apply validates ids against sheet and drops unknowns with a notice |

## 10. Diagrams

### System (0.3 target)
```mermaid
flowchart LR
  subgraph Browser
    UI[Workspace UI\ntabs · editor · panels] --> Store[Workbook store\n$state runes]
    Store --> Engine[data-engine\nper-sheet views]
    Store --> Merge[merge.ts\nappend / join]
    Store --> Transform[transform.ts\nsteps]
    Store --> IDB[(IndexedDB\nworkbooks v2)]
    UI -->|JSON payload| Worker[Excel worker\nxlsx-writer]
    Worker -->|ArrayBuffer| UI
    Import[xlsx-import\nper-sheet parse] --> Store
    LS[(localStorage\npresets · profiles · templates)] --> UI
  end
```

### Export data flow (multi-sheet)
```mermaid
sequenceDiagram
  participant UI as Export dialog
  participant W as Web Worker
  UI->>W: { sheets:[{name,columns,rows}], options, template }
  loop per sheet, per 5k rows
    W-->>UI: progress {sheetIndex, rowsDone,totalRows}
  end
  W-->>UI: done ArrayBuffer (transferable)
  UI->>UI: download .xlsx
```

### Import-all flow
```mermaid
flowchart TD
  A[Drop .xlsx] --> B[listXlsxSheets]
  B --> C{User choice}
  C -->|One sheet| D[parseXlsxSheet → 1-sheet workbook]
  C -->|All sheets| E[parse sequentially + progress]
  E --> F[Workbook with N worksheets]
  D --> F
```

See `UX-0.3.md` for screen wireframes and `ROADMAP-0.3.md` for phasing, priorities and estimates.
