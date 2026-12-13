# DataFlow 0.6.0 — Fase A Audit Report

Date: 2026-12-13 · Baseline: `main` @ `40cc2da` (v0.5.2) · Production: 0.5.2 on Unraid
Method: five parallel read-only audits (architecture/storage, import-export/workers,
transforms/recipes, UI/CSP, tests/performance) + lead threat-model/product synthesis.
No code was changed for this audit. Supersedes/validates the earlier sketch in
`docs/roadmap/0.6.0-API-DATA-SOURCES.md` — where they differ, this report wins.

---

## 1. Executive summary

DataFlow 0.6.0 (API Data Sources) is **architecturally feasible with low
structural risk**: after import, API data is an ordinary sheet for every
existing feature (transforms, recipes, joins engine, quality, export)
with zero special-casing, because the whole workflow layer consumes only
`Dataset {columns, rows: string[][]}`. The genuinely new work is a
bounded fetch layer (injectable, capped, abortable), a connection/auth
UX, pagination, and one deployment decision that cannot be dodged:

> **The Docker CSP (`connect-src 'self'`, nginx template lines 31/47/58)
> blocks every cross-origin API call in production, while dev/preview
> (no CSP) would happily pass tests.** Fase B must ratify a
> `connect-src` policy before any connector code is worth writing.

Everything else — JSON parsing/flattening, provenance, preview,
destinations, persistence patterns — already exists and is reusable.
Recommendation: **GO for Fase B** (architecture finalization, no code yet).

## 2. Current architecture (evidence)

- **Model:** `Workbook → Worksheet {dataset, source?} → Dataset {columns, rows: string[][]}`
  (`src/lib/types.ts:60-159`). `FormatId` is a closed union
  `'csv'|'tsv'|'xlsx'|'json'|'xml'|'ods'` (`types.ts:11`).
  `SheetSourceMetadata` is flat/additive-optional (`types.ts:28-58`).
- **Persistence:** IndexedDB `sheetslicer` v1 / store `projects`
  (`storage.ts:63-64,302`), record v2, on-read v1 migration, tolerant
  `sanitizeSheetSource` (unknown `format` ⇒ whole metadata dropped,
  `storage.ts:99-101`), `PERSIST_CELL_CAP = 250_000` cells/book
  (`storage.ts:54`). Seven frozen `localStorage` profile keys; pattern:
  capped JSON arrays, pure `parseStored*` loaders, silent quota catch.
- **State:** App-owned `$state` (no store lib), props-down/callbacks-up,
  per-sheet undo snapshots `{columns, rows}` (64M-char/30-entry budget,
  `workbook.ts:286-287`), save-status reducer with 700 ms debounce
  autosave (`save-status.ts`, `App.svelte:141-177`). i18n is the one
  module-singleton precedent.
- **Import:** `ImportAdapter {probe, parse(input, hooks)}`
  (`formats/types.ts:185-195`) → `ImportResult` →
  `App.buildDataset/openImportResults` (`App.svelte:179-301`): new
  workbook vs append-as-new-sheets, provenance attached. JSON path is
  mature: root candidates (`jsonRootCandidates`, `json-adapter.ts:271`),
  flatten engine with prototype-safe unflatten (`flatten.ts:280-353`),
  array modes, `columnSources` for round-trip export. 100 MB file-size
  gate exists for **files only** (`App.svelte:224`); JSON char/node/
  column caps exist post-materialization (`json-adapter.ts:48-51`).
- **Export:** worker-based XLSX (single-flight, progress/cancel,
  main-thread fallback), CSV formula-injection neutralization at
  `csv.ts:151`/`data-engine.ts:377-380`; JSON export reconstructs from
  `column.sourcePath` (envelope not reconstructed — documented caveat).
- **Transforms/recipes/joins:** 26 transform ops as pure `Dataset`
  functions with preview + exactly-one-undo; recipes are versioned JSON
  with strict validation and id→label→normalized column resolution
  (`resolveColumnIndex`, `recipe-engine.ts:68-96`); join engine ready
  (250k warn / 1M refuse, `merge.ts:386-389`) but its only UI producer
  is file-based — joining two existing sheets is **not wired** today.
- **UI/design:** 18 components, Precision Calm tokens (`app.css`),
  wizard patterns (ImportWizard one-page, MergeWizard stepper),
  focus-trap only in `Dialog`/`ExportWizard` (other dialogs trap-less),
  type-enforced i18n parity (969 keys × 4 locales), no Ctrl+K anywhere,
  no password-input precedent, no service worker.
- **Tests/perf:** 33 unit files (~540 tests) cover the pure core
  thoroughly; **zero** component unit tests (no jsdom/testing-library)
  and **zero** `fetch`/network code exists. E2E: 79 Playwright tests
  (incl. a privacy test asserting zero external requests). One worker
  (XLSX export); all import parsing is main-thread; main bundle ~845 KB
  (gzip ~246 KB), xml/ods adapters lazy-split.
- **Network:** `grep fetch(/XHR/WebSocket` over `src/` = **0 hits**.
  The app today makes no external requests at all.

## 3. Key technical findings (the load-bearing ones)

1. **CSP is the gating decision** (§4 of this report). In Docker,
   `connect-src 'self'` blocks cross-origin fetch *before* CORS; in
   dev/preview there is no CSP, so tests pass while production fails.
   Any policy change must touch all three header copies
   (`default.conf.template:31,47,58`); a `<meta>` CSP cannot loosen it.
   The template is already envsubst'd (`${PORT}`), so an env-driven
   extra-origins hook is mechanically trivial.
2. **`FormatId` closed-union trap:** adding `'api'` requires touching
   `types.ts:11`, `storage.ts:88` (+ sanitizer whitelist `:96-138`) and
   the `ExportOptions` union — and until then, `sanitizeSheetSource`
   silently **drops API provenance on reload**. Cheaper: keep
   `format: 'json'` for API sheets (payload *is* JSON; exporters already
   key off it) and add flat optional API fields (see §7/D1).
3. **No payload bound for fetched bytes:** every existing size cap is
   post-materialization or file-only. The fetch layer must enforce caps
   *while reading* (stream reader byte-count) — first such code in repo.
4. **String-grid contract:** API numbers/booleans/nulls/objects must be
   stringified upstream (`isRows` gate rejects non-strings,
   `storage.ts:84-86`); type fidelity needs `columnTypes` hints from
   JSON value types (precedent: ODS hints) or `detectType` heuristics
   will misclassify (leading-zero IDs, epoch dates).
5. **No secret storage exists:** all persistence is plaintext
   (localStorage JSON; IndexedDB via `workbookToStored` which spreads
   `source`). Anything secret-shaped placed in connection configs,
   recipes (plain JSON end-to-end, `validateRecipe` clones params
   verbatim) or sheet provenance **will persist and can be exported**.
   Secrets must be session-memory-only by construction in 0.6.0.
6. **Append path drops provenance:** `appendDatasetsToWorkbook`
   (`workbook.ts:233-256`) has no `source` slot — API appends must go
   through `worksheetsFromImportResults` pattern or extend it.
7. **Test seams are clean:** injectable `fetch` mirroring `AdapterHooks`
   + pure planner functions (import-session precedent), `page.route`
   for E2E (first use; privacy test needs a scoped allowlist), textual
   distribution guards for CSP (precedent: `distribution.test.ts`).
8. **Joins between existing sheets are unwired** (engine ready,
   producer file-only) — a small adapter unlocks API↔sheet joins as a
   by-product worth including in Fase F.
9. **History/memory:** 64M-char undo budget + full-grid materialization
   bound practical API sheet sizes near the existing 250k-cell persist
   cap; over-cap sheets are session-only by design (existing toast).

## 4. Threat model (lead synthesis)

Browser-enforced (DataFlow cannot weaken them, must design around):
CORS (server opt-in per origin), mixed-content (HTTPS page → HTTP API
blocked), Private Network Access preflights (public origin → LAN),
redirect limits (20), header restrictions (forbidden headers), cookie
rules (credentials mode), CSP `connect-src` (our own header).

DataFlow must defend itself:
- **Credential leakage** (highest product risk): tokens in saved
  configs, recipes (JSON export), workbook provenance (IndexedDB),
  error messages/logs, share links (future). Mitigation: memory-only
  secrets, header-name-only persistence, redaction in all error paths,
  connection-id-only recipe references, tests asserting absence.
- **Malicious/huge/slow responses:** stream-counted byte caps
  (per-response + total), record/page caps, timeouts, iterative
  flatten + node caps (existing), no HTML rendering of payload values
  (grid renders text; existing export neutralization covers CSV).
- **Infinite pagination:** max pages/records/bytes, empty-page and
  loop detection (repeated cursor/next URL), same-origin default for
  next-link with per-origin confirmation on change.
- **Token exfiltration by design (user-entered URL):** first-request
  origin confirmation; https-only (loopback exception with warning);
  never send credentials cookies+headers by default (`credentials: 'omit'`).
- **Redirect abuse:** follow default but record final URL in provenance
  preview; cross-origin redirect to a different host than confirmed →
  surface, don't silently honor auth headers (fetch strips Authorization
  on cross-origin redirect per spec — document, plus our origin check).
- **SSRF-shaped risk (browser variant):** requests originate from the
  *user's* browser/LAN — a tricked user could hit LAN services. HTTPS-
  only + confirmation + no automatic requests (explicit Fetch click
  only) bound this; residual risk documented, not solvable client-side.
- **Rate limits:** honor 429/`Retry-After` with bounded, cancellable
  backoff; sequential pagination (no parallel page floods).
- **XSS via API data:** values are text in grid/preview (Svelte
  escaping); JSON cells re-parsed only on JSON export; CSV export
  neutralization exists. No `innerHTML` sinks allowed in new UI.

**Proxy position:** a backend proxy would change the product's trust
model (servers see data+credentials) — **not** in 0.6.0 scope; requires
separate architecture decision if ever revisited.

## 5. Product opportunities (MoSCoW for 0.6.x)

**Must-have (0.6.0):** GET connector (URL, query params, custom
headers, timeout, cancel); response preview + root/flatten options
(reuse JSON machinery); pagination (page/offset/cursor/next-link);
Bearer/API-key/Basic/custom-header auth (session-only secrets);
saved non-secret connection configs; import to new workbook/sheet/
append; honest CORS/CSP/error UX; i18n parity; full test suite incl.
negative security tests.

**Should-have (0.6.x fast-follow):** POST with JSON body; refresh
semantics with change preview ("edited since import" warning; replace/
new-sheet/append); command palette (Ctrl+K — slot is free, small);
join-existing-sheets wiring (unlocks API↔sheet joins); connection
test button; request history (metadata only, no secrets).

**Could-have:** share links (needs its own security design: fragment
compression exists via fflate; encryption investigation); PWA service
worker + offline shell (independent track, installability polish);
worker-based response parsing if profiling demands; OAuth2 (see §7/D4 —
manual-token guidance instead for 0.6.0).

**Later:** write-back/export-to-API (PUT/PATCH/DELETE semantics, CSRF
and credential posture change), GraphQL, polling/auto-refresh,
query-param API keys, multi-step chained requests.

## 6. Proposed 0.6.0 scope (the commit-able core)

GET (+POST JSON in Fase E), custom headers/query, pagination ×4,
auth presets (none/Bearer/API-key/Basic/custom), session-only secrets,
saved connections (non-secret), preview via existing JSON machinery,
import to workbook/sheet/append, provenance (origin + fetchedAt +
connectionId, flat additive fields, `format:'json'`), refresh in
Fase F, no proxy/backend/OAuth-flow/PUT/DELETE, CSP decision §7/D2
implemented with the connector. Everything else = 0.6.x.

## 7. Architecture decisions to ratify in Fase B

- **D1 Provenance:** keep `format:'json'`; add flat optional
  `apiOrigin?`, `apiFetchedAt?`, `apiConnectionId?` to
  `SheetSourceMetadata` + sanitizer whitelist entries. Rejected:
  new `FormatId 'api'` (union/sanitizer/export-union churn + detect
  semantics mismatch) and nested objects (shallow-copy trap).
- **D2 CSP:** widen to `connect-src 'self' https:` in all 3 header
  copies **and** add envsubst override hook (`${CONNECT_SRC}`-style,
  default `'self' https:`) so self-hosters can restrict; reconcile
  privacy copy (DataFlow sends nothing itself; user-configured APIs
  receive requests *from the user's browser*); per-origin confirmation
  UI. Rejected: static allowlist-only (feature DOA for arbitrary APIs),
  proxy (trust-model change). Fase B records this as an ADR.
- **D3 Fetch seam:** `src/lib/api/` — pure planner
  (`buildRequest`, pagination parsers, `classifyHttpError`, `redact`)
  + IO shell with injected `fetch` (default `globalThis.fetch`),
  `AdapterHooks` signal/progress, stream-counted caps
  (proposed: 100 MB total / 50 MB per response — ratify in B),
  AbortError→`ImportCancelledError` mapping, validation step before
  any network traffic. Main-thread first; worker deferred pending
  profiling (precedent: excel worker pattern exists if needed).
- **D4 Auth:** presets none/Bearer/API-key(header)/Basic/custom rows;
  secrets in component memory only, cleared on wizard close; saved
  configs store header *names* + `valueKind: 'literal'|'secret'`
  (secret values never persisted; literal = non-secret init headers).
  OAuth2 full flow: **deferred** (PKCE possible in principle, but
  redirect-URI constraints on arbitrary LAN origins + token storage
  make it a poor 0.6.0 fit; guidance = paste a personal token).
  Query-param keys: not supported (URL persistence leak).
- **D5 Wizard:** dedicated `ApiWizard` page-view (MergeWizard stepper
  + ImportWizard panels), emitting `ImportSheetResult[]` into the
  existing `openImportResults` flow. Rejected: synthetic-File hack
  (loses URL/auth/pagination state; acceptable fallback for a spike).
  Entry points: Home secondary row + SheetTabs add-menu.
- **D6 Recipes:** reference connections **by id only**; validator
  rejects credential-shaped params (URL/header/token keys) in recipe
  steps. Refresh = explicit, previewed, never silent overwrite.

## 8. Phased implementation plan (Fases B–H)

**Fase B — Architecture finalization (docs only).** Goal: ratified ADR
(D1–D6), CSP decision, caps numbers, threat model sign-off, updated
`docs/roadmap/0.6.0-API-DATA-SOURCES.md`. Files: roadmap doc, new ADR in
`docs/roadmap/`. Tests: none (doc). Risks: CSP tradeoff disagreement.
Acceptance: decisions recorded; no code. Rollback: n/a.

**Fase C — Foundation.** Goal: `src/lib/api/` skeleton — pure planner
(request build, pagination state machines, error classification,
redaction), injectable-fetch shell with stream caps + abort
composition, connection-store module (`sheetslicer-api-connections-v1`,
non-secret config, sanitizers), provenance extension + sanitizer
whitelist, `appendDatasetsToWorkbook` source-carrying fix.
Files: `src/lib/api/*.ts`, `types.ts`, `storage.ts`, `workbook.ts`,
locale `api.*` keys (4 locales). Tests: planner unit tests (pagination
walkers, caps, redaction, error mapping), storage round-trip +
secret-absence assertions. Acceptance: engine tested with fake fetch;
no UI. Rollback: additive code, revert commit.

**Fase D — REST connector (GET).** Goal: end-to-end fetch→preview→import:
ApiWizard (Connection → Fetch/Preview → Destination), response
preview reusing JSON root/flatten options, pagination strategies,
progress/cancel, error screens (CORS/CSP/timeout/HTTP/size),
Home + SheetTabs entries, CSP header change (D2) with Docker-level
verification (container curl + browser against nginx build).
Files: `ApiWizard.svelte`, `App.svelte` view wiring, `Home.svelte`,
`SheetTabs.svelte`, `nginx/default.conf.template`, locales.
Tests: unit (engine↔adapter shape), E2E via `page.route`
(success/pagination/cancel/errors; privacy-test allowlist scoping),
Docker smoke incl. header asserts. Acceptance: import from a local
test API in dev **and** Docker; oversized/loopy responses refused.

**Fase E — Authentication & security hardening.** Goal: Bearer/API-key/
Basic/custom-header presets, memory-only secret fields (password
inputs, clear-on-close), origin-confirmation + https enforcement
(loopback exception), POST JSON body, redirect-origin surfacing,
recipe-secret guardrails, security test battery (secret in no storage/
export/log; metachar inputs; cross-origin next-link refusal).
Files: `ApiWizard` auth step, `src/lib/api/auth.ts`, `recipes.ts`
validator tweak, locales. Acceptance: auth flows against `page.route`
echo servers; secret-scan tests green.

**Fase F — Workflow integration.** Goal: saved-connection management
(Data Sources overview in wizard/Home), refresh semantics (explicit
re-fetch → change summary → replace/new-sheet/append with
edited-since-import hash warning), provenance display, join-existing-
sheets wiring (`Dataset→MergeSource` adapter + Editor entry),
export round-trip verification. Files: wizard/Home/App wiring,
`merge.ts` adapter, `storage.ts` provenance reads.
Tests: refresh e2e (route-interception), join e2e, recipe-by-reference
tests. Acceptance: refresh never silently overwrites; joins work
sheet↔API-sheet.

**Fase G — UX & polish.** Goal: loading/empty/error states everywhere,
focus-trap + `aria-current` step semantics, keyboard flow, large-
response performance pass (chunked progress, record caps UX),
copy reconciliation for privacy strings (4 locales), a11y fixes for
new components. Tests: a11y smoke (keyboard-only wizard pass), perf
spot-checks vs `perf.test.ts` scales. Acceptance: keyboard-only
completion of fetch→import; no console errors.

**Fase H — Release readiness.** Goal: independent security/code review
(second agent), full regression (unit+e2e+Docker), docs (roadmap →
release notes, user docs), version bump + changelog, release PR.
No publication without separate approval (existing pipeline).
Acceptance: review GO, all suites green on release head.

Each phase ends with its own report + GO/NO-GO before proceeding
(standing instruction), tests run per phase, small commits on a
feature branch, no production changes until a separately approved
release step.

## 9. Complexity & risk estimate

- **Size:** new `src/lib/api/` ~1,500–2,500 LOC incl. tests;
  `ApiWizard.svelte` ~800–1,200 LOC; wiring/locales/nginx ~300 LOC;
  Fase F refresh/join wiring ~400 LOC. Comparable to the 0.5.0
  format-adapter wave, not to a rewrite.
- **Top risks:** (1) CSP decision becomes contested (product promise
  vs feature viability) — mitigated by ADR + env override;
  (2) CORS reality — many public APIs will simply refuse browser calls;
  UX must set expectations (test-connection flow, plain-language
  errors); (3) secret-handling regressions in recipes/exports —
  mitigated by construction (nothing secret-shaped is serializable)
  + absence-assertion tests; (4) e2e flakiness under load (observed
  60s timeouts in CI) — keep API e2e network-free via `page.route`.

## 10. Recommendation

**GO for Fase B.** The codebase admits this feature cleanly: the
parse/flatten/provenance/destination machinery is reused as-is, the
new surface is one bounded module + one wizard, and the two hard
decisions (CSP policy, secret lifecycle) are identifiable now, before
code. Fase B deliverable: ratified ADR set (D1–D6 above) + updated
roadmap doc + go/no-go per-phase estimates. No code changes in Fase B.
