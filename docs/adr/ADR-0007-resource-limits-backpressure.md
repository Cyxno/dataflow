# ADR-0007 — Resource limits, timeouts, retry and cancellation bounds

- **Status:** Accepted (Fase B, 2026-12-13)
- **Date:** 2026-12-13

## Context

Existing bounds the API layer must compose with (not duplicate):
100 MB file gate (`App.svelte:224`), JSON 100M-char / 5M-node / 512-col
caps (`json-adapter.ts:48-51`), `PERSIST_CELL_CAP = 250_000`
(`storage.ts:54`), join 250k-warn/1M-refuse (`merge.ts:386-389`),
history 64M-char budget. The grid is fully materialized as
`string[][]` in `$state` and `JSON.parse` is synchronous — peak memory
is a multiple of payload size, so caps must bite *during* fetch, not
after parse.

## Decision — concrete limits

| Limit | Value | Configurable? | Rationale |
|---|---|---|---|
| Per-response bytes | **50 MiB** | No (hard) | Stream-counted via `AbortSignal`+reader abort; below the 100 MB file gate; bounds single-parse memory |
| Total bytes per import | **100 MiB** | No (hard) | Matches existing file-size philosophy; JSON char cap (100M) remains second line |
| Records per import | **250,000** (warn at 100,000) | Warn threshold per-connection; hard cap fixed | Order-of-magnitude of `JOIN_WARNING_ROWS` (250k) and the app's tested 250k-row handling; note the persist cap counts *cells* (`PERSIST_CELL_CAP`, 250k cells) — wide sheets hit session-only sooner via that existing mechanism, which the UI already communicates. Warn early so users can paginate smarter |
| Pages per import | **100** default | Yes, 1–500 per connection | Byte/record caps still bind; prevents runaway loops |
| Columns | **512** | No | Existing JSON adapter cap, inherited |
| Request timeout | **30 s** default per request | Yes, 5–120 s per connection | Via composed AbortController |
| Concurrency | **1** in-flight request | No | Sequential pagination is rate-limit friendly and memory-bounded |
| Retry | 429/503 + `Retry-After` only: ≤3 retries, wait = min(Retry-After, 30 s), cancellable | No | Other 4xx/5xx and network errors: no auto-retry (user retries manually); no jitter needed at concurrency 1 |
| Cancellation | User cancel aborts fetch + timeout composition; all partial pages discarded | — | Atomicity per ADR-0005 |

Breach behavior: exceeding any hard cap **aborts the fetch phase with a
specific, localized error** (which cap, how much was read) — never a
silent truncation, never a partial import. Page-loop detection
(repeated cursor/next URL, or page returning identical first-record
signature ≥3 times) aborts as a pagination error.

Memory rationale: worst case ≈ 100 MiB wire → decoded text ≈100–200 MB
chars (UTF-16) → parsed objects + string grid copies ≈ several× that.
On typical hardware this is heavy but survivable; the caps keep the
*bounded* worst case at the same order as today's 100 MB file imports
(which the app already accepts). Fase G perf pass measures long-task
behavior at 250k records and may tighten defaults with evidence.

## Alternatives considered

- **Higher caps (500 MB):** rejected — exceeds every existing bound in
  the app; browser tab OOM risk dominates.
- **Parallel page fetching:** rejected — rate-limit hostility, memory
  spikes, complexity; sequential with progress is sufficient.
- **Partial import on cap breach:** rejected — violates atomicity
  (ADR-0005); user can raise page-size/pagination strategy instead.

## Consequences

- Some very large APIs need server-side filtering/pagination tuning by
  the user — documented limitation, error copy says so plainly.
- Caps are enforced in the pure/IO fetch layer (ADR-0003) identically
  in dev, Docker and tests.

## Security impact

Bounds resource-exhaustion (hostile or broken endpoints) to
predictable memory/time envelopes; loop detection prevents infinite
pagination; single-flight prevents self-inflicted rate-limit storms.

## Privacy impact

None direct; caps are local computations.

## Test requirements

- Fake-reader tests: per-response and total byte caps abort mid-stream;
  record/page caps abort with correct error kinds; loop detection.
- Retry tests: 429 with/without `Retry-After` (fake clock/fetch),
  retry exhaustion, cancel during backoff.
- Perf spot-check (Fase G): 250k-record import long-task profile vs
  file-import baseline in `perf.test.ts` scales.
