# SheetSlicer 0.3 — Roadmap & Implementation Plan

Status: proposal. Production 0.2.0 stays untouched until this plan is
approved and implemented phase-by-phase on a feature branch.

## 1. Recommended 0.3 scope

**Ship:** multi-sheet workbooks (import all sheets, tabs, per-sheet
state, multi-sheet XLSX export), CSV append-merge with column mapping,
the transformation step system (profile architecture generalized), and
export templates.

**Explicitly out of 0.3:** joins beyond left/inner on one key (P1),
many-to-many/outer joins, formula preservation or evaluation, clipboard
paste import (P1), multi-sheet CSV export, cross-sheet references,
collaboration/accounts/backend (permanent non-goals).

## 2. Priorities

### P0 — essential for 0.3
| # | Feature | Why |
|---|---|---|
| 1 | Workbook/Sheet model + storage v2 migration | Foundation for everything; isolated, testable first |
| 2 | Sheet tabs UI with per-sheet view state (filters/sort/search/undo) | The visible “Data Workspace” change |
| 3 | XLSX import-all (sequential parse + progress) | Cheapest path to real multi-sheet data |
| 4 | Multi-sheet XLSX export (writer generalization + worker) | Completes the round-trip; the headline feature |
| 5 | Append-merge wizard (auto-match, duplicate choice, preview) | Most requested combine operation; pure lib + wizard |
| 6 | Transform steps (split, merge columns, replace values, change type, extract text, round, strip affix, date reformat, normalize whitespace) on the profile pipeline | Reuses proven profile/undo machinery |
| 7 | Export templates (order/visibility/formats/options, by label) | Small surface, high reuse value; needs one writer hook (`formatCode`) |

### P1 — important, include if schedule allows
- Left/inner join on a key pair (hash join in `merge.ts`)
- Clipboard paste (TSV) into a new/existing sheet
- Duplicate worksheet; scroll-position restore per sheet
- Presets matched by column *label* (portable across sheets/files)
- Transform “recent steps” shortcuts

### P2 — future
- Composite-key joins; CSV bundle (zip) export; drag-file-onto-tab merge;
  per-sheet export templates with name patterns per sheet; save merge
  plans as profiles; sheet-level persistence cap granularity

## 3. Implementation phases (each shippable & regression-gated)

| Phase | Content | Exit criteria | Est. complexity |
|---|---|---|---|
| **A. Model & storage** | `Workbook`/`Worksheet` types, `workbook.ts` ops + name sanitizer, storage v2 + v1 migration, Editor state extraction to `SheetViewState` (still 1 sheet UI) | Existing suites green; recents open 0.1/0.2 files correctly | M — mechanical but touches App/Editor/storage |
| **B. Tabs & import-all** | SheetTabs, rename/reorder/delete/create, XlsxPreview “import all”, CSV multi-drop → 1-sheet workbooks unchanged | e2e: tab switch retains filters; import-all fixture opens with N tabs | M |
| **C. Multi-sheet export** | Writer generalization, worker payload v2 (benchmark clone vs JSON), export dialog sheet choice | Reopen-tests: 3-sheet file via ExcelJS + our importer; 250k-row multi-sheet timing logged | M–L — highest technical risk, best isolated |
| **D. Append merge** | `merge.ts` append + mapping model, MergeWizard UI, duplicate strategies | Unit: mapping/dedupe cases; e2e: two-CSV combine flow | M |
| **E. Transforms** | `transform.ts` steps + preview/counts, panel UI, profile v2 migration (v1 profiles still apply) | Unit per step; e2e: split+apply+undo; old profiles still load | L — broadest surface |
| **F. Export templates + joins (P1)** | Template store + writer `formatCode`, dialog integration; join in merge.ts + wizard mode | e2e: template hides/reorders/formats; join match-rate preview | M |

Order rationale: A→B→C delivers multi-sheet end-to-end (the 0.3
headline) with each step revertible; D and E are independent pure-lib
features that can slip to 0.3.1 without blocking the release; F is
polish. **Recommended 0.3.0 cut: A–E.** F joins land in 0.3 if Phase E
finishes early.

## 4. Testing strategy

- **Unit (Vitest):** workbook ops + name sanitization; storage v1→v2
  migration fixtures; writer multi-sheet (reopen with ExcelJS *and* our
  importer; assert sheet order/names, per-sheet dims, autofilter refs);
  merge append/join (mapping, missing cols, dedupe keys, join match
  rates, duplicate-key warnings); every transform step (incl. edge
  cases: split overflow reuses last column, extract misses → ''); template
  application (label matching, missing labels, format overrides reach
  writer numFmts).
- **E2E (Playwright):** tab state retention; import-all; delete-sheet
  confirm; merge wizard happy path + duplicate choice; transform
  preview→apply→undo; template save→apply→export→reopen; large
  multi-sheet export (100k rows × 3 sheets) with warning + cancel.
- **Performance gates:** ≤10% regression on 0.2 benchmarks (50k import,
  250k export); workbook payload clone-vs-JSON decision recorded with
  timings; multi-sheet import-all of a 500k-cell fixture within 2× the
  single-sheet time.
- **Regression:** the full 0.2 suite (69 unit + 15 e2e at time of writing)
  must pass unchanged except for intentionally-updated copy/locators.

## 5. Risk assessment

| Risk | Impact | Mitigation |
|---|---|---|
| Editor monolith refactor (state extraction) destabilizes editing | High | Phase A alone on branch; exit gate = full suite green before any UI change |
| Multi-sheet memory blow-up (import-all + merge copies) | Medium | Cell-count warnings, sequential parsing, per-sheet import retained, caps in previews |
| Writer generalization bugs break single-sheet exports | Medium | 1-sheet wrapper path + reopen tests for both paths before UI switch |
| Storage migration edge cases (corrupt/legacy records) | Medium | Dual-read loader, defensive parsing (existing pattern), migration fixtures |
| Scope creep in merge/join semantics | Medium | Two operations, plain language, explicit non-goals (§1) |
| Column-id fragility (presets/steps across files) | Low | Documented; templates by label; steps scoped per sheet with validation on apply |

## 6. Out of scope — permanently

Backend, accounts, sync, sharing links, formula support (evaluation or
preservation beyond today's cached-value import), pivot tables/charts,
and anything requiring server-side processing. SheetSlicer remains a
private, single-container, browser-only tool.
