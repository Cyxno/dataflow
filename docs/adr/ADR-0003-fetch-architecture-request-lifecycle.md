# ADR-0003 — Fetch architecture, injectable transport, request lifecycle

- **Status:** Accepted (Fase B, 2026-12-13)
- **Date:** 2026-12-13

## Context

There is exactly **zero** network code in `src/` today (no `fetch`,
XHR, WebSocket). Import parsing is whole-buffer on the main thread
(`ImportWizard.svelte:260` → `adapter.parse(...)`); the only worker is
XLSX export (`excel.ts:76`, single-flight globals `:53-54`). Existing
contracts to reuse: `AdapterHooks {signal, onProgress, onWarning}`
(`formats/types.ts:91-97`), `throwIfAborted` (`:76-78`), the
listener-bridge abort pattern (`xlsx-adapter.ts:213-228`), pure-function
module precedent (`import-session.ts`), env-guarded worker fallback
pattern (`excel.ts:158-180`).

## Decision

1. **New module `src/lib/api/`**, split pure/IO:
   - Pure (no DOM/fetch, fully unit-testable in Node):
     `buildRequest(config) → {url, init}` (method, query merge, header
     assembly incl. auth presets per ADR-0004), pagination parsers
     (`parseNextPage(headers, body, strategy, state)`), error classifier
     (`classifyHttpError(status, headers, bodyExcerpt) → {kind, messageKey, retryAfterMs?}`),
     `redactSecrets(text, secrets)` used by every error/log path.
   - IO shell: `executeApiImport(config, hooks, deps)` where
     `deps.fetchImpl` defaults to `globalThis.fetch` — injectable
     exactly like the excel worker fallback (constructor/options style,
     no `vi.mock`, hand-rolled fakes per repo idiom).
2. **Lifecycle (state machine):** `idle → validating → confirming-origin
   → fetching(page n) → parsing → preview-ready | error | cancelled`.
   Fetching assembles records page-by-page through the existing JSON
   root/flatten machinery per page-set (ADR-0001); nothing mutates any
   workbook until the user confirms in preview (atomic apply, ADR-0005).
   Cancellation: UI `AbortController` composed with per-request timeout
   controller via the listener-bridge pattern (no `AbortSignal.any`
   dependency on runtime support); fetch `AbortError` mapped to
   `ImportCancelledError` (`types.ts:68-73`). Cancel discards all
   fetched pages (ADR-0007 caps still apply to what was held in memory).
3. **Progress:** `onProgress({done, total, label})` — done = records
   fetched so far per page-set, total = expected when known
   (page/offset modes), label = localized "Page n" (wizard renders).
4. **Methods:** GET in Fase D; POST (JSON body) in Fase E — the method
   selector stays hidden/disabled in the Fase D wizard until the Fase E
   auth work lands (no dead controls). PUT/PATCH/DELETE are **not**
   implemented in 0.6.0 (write-back is a separate trust decision;
   documented deferral). `credentials: 'omit'` always in 0.6.0 (no
   cookie auth; avoids ambient-credential confusion).
5. **Pagination origin check point:** the pure parsers return the next
   URL; the executor (not the parser) owns the ADR-0002 rule — compare
   next-URL origin to the confirmed origin before following, abort
   whole fetch on change (`origin-changed` error kind).
6. **Worker:** response parsing/pagination run on the **main thread**
   in 0.6.0, reusing the JSON adapter's 1000-record chunking/yield
   points. A dedicated parse worker is deferred: there is no precedent
   (single-flight globals would need splitting), payloads/results must
   cross the boundary by copy, and `JSON.parse` blocking is bounded by
   ADR-0007 caps. Revisit trigger (measured in Fase G perf pass):
   sustained >2 s long tasks on ≤250k-record imports.
7. **Lazy loading:** the API module is dynamically imported by the
   wizard (precedent: xml/ods adapters, `ImportWizard.svelte:239-251`)
   so the initial bundle does not grow for non-API users. No Vite
   config change needed (default dynamic-import splitting).

## Alternatives considered

- **Synthetic `File` into ImportWizard:** rejected as the design
  (kept as fallback spike): loses URL/auth/pagination state, forces
  full-buffer retention semantics, and muddies provenance.
- **Parse worker from day one:** deferred (above) — complexity without
  measured need; the clean IO/pure split keeps it addable later behind
  the same `executeApiImport` signature.
- **Streaming incremental flatten per page:** rejected for 0.6.0 —
  the JSON adapter's separate-sheet/null-tracking lives in
  `buildSheetFromRecords` (unexported); Fase C may export it behind the
  same pure API if page-wise assembly proves awkward, without changing
  this lifecycle.

## Consequences

- Unit tests never touch the network: fake `fetchImpl` returns recorded
  `{status, headers.get(), body reader}`; error taxonomy is asserted on
  the pure classifier.
- E2E uses `page.route` interception (first use in repo) with a scoped
  carve-out in the privacy test (`app.spec.ts:285`) allowing only the
  configured API origin.
- Abort/timeout composition is explicit code, tested with fake timers
  or controllable fakes.

## Security impact

Single choke point for *all* outbound traffic: scheme/origin policy
(ADR-0002), caps (ADR-0007), redaction and header discipline
(ADR-0004) are enforced in this module only. No other component may
call `fetch` (distribution test greps for stray network calls outside
`src/lib/api/`).

## Privacy impact

Requests happen only on explicit user action in the wizard (no
background polling, no prefetch, no telemetry). `credentials: 'omit'`
prevents ambient cookie sending.

## Test requirements

- Unit: request building (query merge, header assembly, auth presets),
  pagination parsers (all strategies + loop/empty termination), error
  classifier (401/403/404/429+Retry-After/5xx/timeout/CORS-TypeError/
  CSP-block heuristics), redaction (secrets absent from every error
  string), abort mapping, byte-cap stream counting with a fake reader.
- E2E: route-fulfilled success + pagination, `route.abort` network
  failure UX, mid-fetch cancel, header capture assertions.
- Distribution: no `fetch(` outside `src/lib/api/` in `src/`; no
  `{@html}` anywhere in `src/` (API values render as text only).
