# Smart Import Detection (0.8.0)

DataFlow no longer assumes every spreadsheet is a clean table starting
at cell A1. Real Excel/ODS/CSV files often carry report titles,
metadata blocks, blank rows, merged title cells, stray formatting far
below the data, or even several tables on one sheet. Smart Import
Detection inspects the parsed value grid and decides where the table
actually is — before anything reaches the editor — and the import
preview shows that interpretation so it can be corrected by hand.

Everything runs locally in the browser, exactly like the rest of the
import pipeline. No file ever leaves the device for detection.

## Which formats

| Format | Detection | Notes |
|--------|-----------|-------|
| XLSX / XLSM | full (bounds, header, blocks, merges) | merged ranges come from `<mergeCells>` |
| ODS | full (bounds, header, blocks, merges) | merged ranges from spanned cells |
| CSV / TSV | full (bounds, header, blocks) | delimiters/BOM/encoding unchanged |
| JSON / XML | unchanged | record/root choice is their structural equivalent; no grid header exists |

## How it works

The engine lives in `src/lib/formats/smart-import.ts` (pure, DOM-free,
unit-tested) and runs on the value grid the existing parsers produce.
It never invents values; it only selects a sub-grid and a header row.
Labels then go through the same `dedupeLabels` normalisation as before
(duplicates get a ` (2)` suffix, empty headers become `Column N`).

1. **Content bounds.** First/last row and column that contain an actual
   cell *value*. Formatting-only cells (styled but empty) never count:
   a sheet formatted down to row 1,048,576 still imports its real table
   at the top, and a formatting-only sheet reports
   “contains formatting but no cell values” instead of a generic
   “empty”. This replaces the old failure mode where a styled row
   beyond row 1,000,000 could sink a whole worksheet import; value-free
   rows are now skipped during parsing entirely.
2. **Header search.** Candidate rows in the first 25 content rows are
   scored (see below). The best candidate at or above the acceptance
   threshold becomes the header; everything above it — titles,
   subtitles, key-value metadata, blank rows — is preamble and is not
   imported as records. If no candidate is plausible, the block is
   header-less and every row is data (legacy behaviour for clean
   header-less files).
3. **Multiple tables.** After the first table, a blank-row-separated
   segment restarts as a separate block only when it carries its own
   plausible header whose column-kind pattern differs from the running
   block's data pattern. Otherwise it is a continuation (an empty row
   between data rows stays a data row, as before). In “import all”
   mode each block becomes its own worksheet (`Sheet`, `Sheet (2)`, …);
   in single-sheet mode the preview's table selector picks one.

### Scoring signals

Each candidate row scores 0–1 from weighted signals (penalties are
multiplicative):

- **fill ratio** — fraction of the table width filled on this row;
- **text ratio** — fraction of filled cells that look like text
  (not numbers/dates/booleans);
- **uniqueness** — distinct-value ratio (duplicate headers are allowed
  but score lower; they are deduplicated afterwards);
- **type contrast** — per column, whether the dominant kind *below*
  differs from the candidate cell (header text above numbers is the
  classic strong signal);
- **width consistency** — rows below fill a similar width;
- **below consistency** — columns below are internally homogeneous
  (metadata rows above mixed text/date/number values score lower).

Penalties: a mostly-numeric row is data, not labels
(`numeric-majority`); a row matching the data pattern below it is a
record, not a header (`matches-data-pattern`); a single filled cell in
a wide row is a title (`single-cell-row`); a wide merged range starting
on the candidate row is a merged title (`merged-title`); the last row
of a sheet can never be a header (`no-data-below`).

**Confidence:** score ≥ 0.78 → *high* (applied automatically),
≥ 0.52 → *medium* (applied, but the preview flags it for a check),
below → *low* (no automatic header is forced). The numeric threshold
for accepting a header at all is 0.52.

### Merged cells

Excel/ODS store a merged value only in the top-left cell; DataFlow
keeps exactly that (never duplicated) and reports the merged-range
count in the preview warnings. Merged titles above a table are
recognised as preamble via the `merged-title` penalty and the
title-gate for block starts. A merged *data* cell therefore appears
once, with empty cells underneath it — this cannot be flattened to a
rectangular table without inventing values, so DataFlow does not try.
If you need the category repeated on every row, use **Fill down** in
the editor after import.

### Manual correction

The import preview shows how the file was read: detected range
(A1-style), header row, first data row, confidence, skipped preamble
rows and detected table count. Two controls override the automatic
choice before import:

- **Header row** — *Automatic*, *No header*, or any specific row from
  the block's first content row onward. “No header” restores preamble
  rows as data.
- **Table** — shown when several tables were detected on one sheet.

Adapters expose the same controls programmatically:
`headerRow` (1-based; `0` = no header) and `blockIndex` on the
CSV/TSV, XLSX and ODS parse options. The legacy `hasHeader` option is
unchanged in meaning (`true` = header at the first *content* row,
`false` = no header) and `headerRow` wins when both are given.
Out-of-range `headerRow`/`blockIndex` values throw a plain-language
error instead of silently importing an empty sheet.

## Error messages

Generic “file is empty” messages are replaced where detection can be
more precise:

- formatting but no values → “contains formatting but no cell values —
  there is no data to import from here. Choose a different worksheet
  or file.”;
- truly empty sheet → “contains no data at all. Choose a different
  worksheet or file.”;
- detected header below preamble → “column names were detected on
  row N; title/metadata rows above it were skipped”;
- multiple tables → “N separate tables were detected; each table is
  imported as its own sheet”;
- uncertain header → “DataFlow could not be sure which row holds the
  column names. Check the preview and choose the header row if
  needed.”

## Limitations

- **Single-column tables** are inherently ambiguous (a one-cell title
  looks like a one-cell header). Detection still applies the scoring
  rules, but confidence will often be *medium* — use the manual
  header-row choice.
- **All-text tables without a header** can be mistaken for a header
  row (the pre-0.8.0 heuristic had the same behaviour); the preview
  confidence flag and the *No header* choice cover this.
- **A second table whose header pattern matches the first table's
  data pattern** (e.g. two all-text tables) may be merged into one
  block instead of splitting. Splitting is deliberately conservative
  to avoid breaking tables with blank rows between records.
- **Subtotal/total rows inside a table stay data rows.** Detection
  skips preamble above the header; it does not remove rows from inside
  the imported range. Filter or delete them in the editor.
- **Formulas** keep the existing policy: last calculated (cached)
  values are imported and counted; formulas without a cached value
  import as empty and are counted. Detection cannot see a formula
  that has no cached value as content.
- **ODS interactive correction** is not offered in the wizard (the
  adapter options `headerRow`/`blockIndex` do work); ODS sheets show
  the detection summary and warnings. XLSX and CSV/TSV previews are
  fully interactive.
- The **CSV merge wizard** (combining several clean delimited files)
  intentionally keeps its row-1 header logic; Smart Import applies to
  the main import wizard and the format adapters.

## Audit trail

`docs/SMART-IMPORT-AUDIT.md` records the pre-0.8.0 pipeline trace, the
reproduced bugs this work fixes, and the implementation order.
