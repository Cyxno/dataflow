# Changelog

All notable changes to SheetSlicer are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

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
