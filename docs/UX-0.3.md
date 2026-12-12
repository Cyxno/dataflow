# SheetSlicer 0.3 — UX Concept

Status: design proposal. Builds on the existing “Precision Calm” system
(CSS-variable tokens, light/dark themes, Lucide icons, plain language).
Nothing here looks like a traditional spreadsheet editor: no ribbon, no
formula bar, no cell-reference chrome. The unit of work changes from
“a file” to **“a workbook you are assembling”**.

## 1. Principles

1. **Tabs, not a sidebar, are the primary sheet switcher.** People who
   dislike Excel still understand browser tabs. A sidebar appears only
   as an optional “Workbook overview” (sheet list with row counts,
   rename/reorder/delete) — evaluated below, recommended as a compact
   dropdown from the tab bar’s “Sheets” button on small screens, not a
   permanent panel. (Keeps the editor full-width; matches 0.2 layout.)
2. **The editor doesn’t move.** Toolbar, filters, columns, clean-up,
   replace, export stay where 0.2 users know them. New capabilities
   attach to existing patterns (dropdowns, right-side panels, dialogs).
3. **Every destructive or transformative action previews first** and is
   undoable per sheet (existing snapshot mechanism).
4. **Multi-file operations are wizards with defaults**, not query
   builders: auto-match columns, sensible defaults, counts before
   committing.
5. **Names are Excel-safe by construction** — users never see an
   invalid-name error; the app sanitizes and shows the result inline.

## 2. Information architecture

```
Home
├─ Open a file (CSV/XLSX drop zone) ──────────────► Workspace (tabs appear if >1 sheet)
├─ Combine files… (multi-select / add files) ────► Merge wizard ──► Workspace
└─ Recently opened (workbooks: name · sheets · rows · opened)

Workspace (per workbook)
├─ Header: workbook name · Save state · Export workbook…
├─ Sheet tabs: [ Orders ] [ Customers‍ + ]  …  [Sheets ▾]
├─ Editor toolbar (unchanged) + Transformations button
└─ Panels: Filters/Columns (existing) · Transform (new right panel)

Export dialog
├─ Format / rows / file name (existing)
├─ Sheets to include: Active sheet | All sheets (new, XLSX only)
└─ Template: [None ▾] [Save current as template…]
```

## 3. Wireframes (screen-level)

### 3.1 Home (evolution of 0.2 home)

```
┌ SheetSlicer ───────────────────────────── [theme] ┐
│        From raw data to polished spreadsheets     │
│   ┌───────────────────────────────────────────┐   │
│   │   ⤴  Drag & drop CSV or Excel files here  │   │
│   │      [ Choose files ]                     │   │
│   │   Drop several CSVs to combine them, or   │   │
│   │   open an Excel workbook with many sheets │   │
│   └───────────────────────────────────────────┘   │
│   [ Try the sample data ]  ✓ Your files stay here │
│   How it works: 1 Open  2 Tidy (per sheet)  3 Export workbook │
│   Recently opened                                 │
│   ▸ orders-q4.xlsx — 4 sheets · 128,400 rows · 2h ago │
└───────────────────────────────────────────────────┘
```

Changes vs 0.2: plural drop (“files”), one line explaining multi-file,
recents show sheet counts. Sample data unchanged.

### 3.2 XLSX import — “all worksheets” choice

Extends the existing XlsxPreview: after the sheet selector,

```
Workbook: q4-orders.xlsx · 4 worksheets · 18,240 rows total
(✓) Import all worksheets      ( ) Import only: [ Orders ▾ ]
⚠ 2 formula cells will import as last calculated values.
                        [ Back ]        [ Open workbook ]
```

Default: “all” when ≤ 10 sheets and ≤ 1M total cells (pre-count from
sheet dimensions is not reliable in our parser — count after parse with
progress; if the workbook turns out huge, the parse itself reports
progress and can be cancelled at the sheet boundary).

### 3.3 Workspace with sheet tabs

```
┌ ← New file   q4-orders.xlsx  4 sheets      [Export workbook] ┐
│ [Orders] [Customers] [Returns] [+ Sheet]        [Sheets ▾]  │
├──────────────────────────────────────────────────────────────┤
│ [search…] [Replace] [Filters] [Columns] [Transform] [Clean ▾]│
│ # │ Order ID │ Product │ ...  (existing editor, unchanged)   │
└──────────────────────────────────────────────────────────────┘
Tab                → switch sheet (view state retained per sheet)
Double-click tab   → rename inline (sanitized live, ✓/✗ hints)
Drag tab           → reorder
Tab ▾ / right-click→ Rename · Duplicate (P1) · Delete… (confirm)
+ Sheet            → blank sheet from scratch, or from a CSV file
```

“+ Sheet” menu: *Blank sheet*, *From CSV file…*, *From Excel file…*.
The “Sheets ▾” button opens the overview popover (list with row/column
counts + rename/delete/reorder) — the sidebar concept, as a popover so
the editor keeps its width.

### 3.4 Combine files wizard (append shown; join mirrors it)

```
Combine files
Step 1 — Files
  orders-jan.csv   1,204 rows      [remove]
  orders-feb.csv     986 rows      [remove]
                       [+ Add CSV file]
Step 2 — Match columns (auto-matched; adjust if needed)
  orders-jan ⭢ orders-feb
  Order ID    [Order ID           ▾]
  Product     [Product            ▾]
  Discount %  [— ignore —         ▾]      ← exists only in feb
  Region      (missing in feb → empty)    ← exists only in jan
                                   (✓) Add “Discount %” as new column
Step 3 — Duplicate rows
  (•) Keep all   ( ) Remove exact duplicates
  ( ) Remove duplicates by key: [Order ID ▾]
Preview: 2,190 rows · 1 duplicate · 6 columns
                    [ Back ]  [ Create combined sheet ]
```

Join variant replaces Step 2 with two key-column dropdowns + join type
(Keep all rows from the first file / Only rows that match) and a
match-rate preview (“91% of left rows matched”).

### 3.5 Transformations panel (right drawer, mirrors Columns panel)

```
Transformations                              [×]
Add a step:
 [Split column…] [Merge columns…] [Replace values…]
 [Change type…]  [Extract text…]  [Round numbers…]
 [Date format…]  [Remove prefix/suffix…] [More…]

Clipboard tidy-up (saved profiles)
 [Weekly tidy ▾ Apply]   [Save current steps as profile…]

Preview (first rows, before → after)
  "City"  "  Berlin  " → "Berlin"
                       [ Apply steps ]  [Undo-friendly ✓]
```

Each step opens a small inline form in the panel (column picker +
step-specific fields), previews affected-cell count, and appends to a
visible step list (reorderable, removable) — the cleaning-profile UX
users already know, generalized. “Apply” runs the whole list under one
undo snapshot + one confirmation summarising counts.

### 3.6 Export dialog with templates

```
Export your spreadsheet
Format: (•) Excel (.xlsx)   ( ) CSV — active sheet only
Sheets: (•) All sheets (4)  ( ) Active sheet “Orders”
Rows:   (•) Current view    ( ) All rows in sheet   [per-sheet basis]
Template: [none ▾]  [Save settings as template…]
  └─ “Finance monthly” — hides Internal notes, € formats, frozen header…
⚠ Large workbook (412k cells)…        ⠿⠿⠿░░ 62%  [Cancel export]
```

Templates store: sheet inclusion default, per-label column
order/visibility, per-label format overrides, writer options, sheet-name
pattern (`{sheet}`, `{file}`, fixed). Applying a template never mutates
the editor — it shapes the export only. Missing labels are reported
(“Template column ‘Region’ not found in this sheet — skipped”).

## 4. Interaction details worth keeping

- **Per-sheet memory:** switching tabs restores search/filters/sort and
  scroll position; undo stacks are independent (Ctrl+Z never crosses sheets).
- **Confirmations:** delete sheet, apply transform list, apply merge —
  all via the existing Dialog component with counts.
- **Empty states:** new blank sheet shows “Add data: drop a CSV onto
  this sheet, or paste…” (paste-from-clipboard TSV is a cheap P1 win).
- **Mobile:** tabs scroll horizontally; panels become full-width sheets
  (existing pattern); the merge wizard stacks steps vertically.
- **Accessibility:** tabs use real `tablist` semantics with arrow-key
  navigation; rename inputs follow the existing focus-select pattern.

## 5. Explicitly rejected in 0.3

- Permanent left sidebar (wastes editor width; popover covers the need).
- Spreadsheet grid editing features (formulas, cell formatting painter).
- A generic “query builder” for joins (two plain-language join modes only).
- Dragging files *between* sheets as the merge gesture (wizard is clearer
  and previewable; drag-onto-tab is P2 polish).
