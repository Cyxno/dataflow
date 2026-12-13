# Fase C security review — PR #6 (`feat/dataflow-0.6-api-foundation`)

Head `bcd94fe` vs `main@40cc2da`. Code scope: `src/lib/api/{types,planner,
execute,connections,provenance}.ts` + tests, additive fields in
`src/lib/types.ts` (+19) and `src/lib/storage.ts` (+7). Normative basis:
ADR-0001/0003/0004/0007, audit §4. Read-only review; suite re-run locally:
**607 passed / 37 files** (claim verified).

## Verdict: GO-WITH-FIXES

No Critical/High. Two Mediums — both latent-at-Fase-C (no UI caller yet),
both must be fixed before Fase D wires the executor/store to the wizard:
(1) body-read timeout/cancel does not actually abort a pending stream
read; (2) the connection persist path does not itself enforce the
secret-free invariant. Secret hygiene on all *implemented* paths is
otherwise strong: redaction at the single excerpt choke point, static
error templates, names-only echoes in validation messages, load-time
re-validation with secret stripping.

---

## Findings

### Medium

#### M1. Read-phase timeout/cancel never interrupts a pending `reader.read()`

`execute.ts:296-325`: after headers, the fetch timer/controller from the
request phase is cleared (`:243-246`), and body reading uses a *new*
`readController` whose signal is only polled between chunks
(`readBodyWithCap`, `:128`). Aborting that controller does not reject a
pending `reader.read()`, and it is never wired to the fetch signal or to
`reader.cancel()`. A server that sends headers then drips bytes forever
(or never sends the next chunk) hangs the import indefinitely: the 30s
timeout (ADR-0007) and the UI cancel both become no-ops during body
read — despite the comment at `:296-297` claiming timeout "also aborts
via the same controller". The fallback `arrayBuffer()` path (`:170-176`)
is likewise untimed. Memory stays bounded by the byte caps *if* bytes
flow, so this is an availability/contract defect, not memory exhaustion;
but a user must kill the tab. The test suite covers hanging *fetch*
(`execute.test.ts:428`) but no hanging/trickling *body*.
**Fix (pre-Fase D):** race `reader.read()` against the composed signal
(reject + `reader.cancel()` on abort), or keep the fetch controller
armed through body completion; apply the same guard to the fallback
path; add a trickle-stream test (chunk, then never-resolving read →
`timeout`/`cancelled` within bounds).

#### M2. Connection persist path does not enforce secret-freedom (`createApiConnection`/`addApiConnection`)

`validateApiConnection` correctly strips secret header values and
rejects secret-shaped query params, and load-time parsing re-validates
(`connections.ts:240`). But `createApiConnection` (`:270-273`) spreads
input unvalidated and `addApiConnection`/`persist` (`:262-279`)
serialize whatever they are given — a Fase D caller bug (e.g. passing
`{kind:'secret', value}` through) would persist a secret silently,
defeating the store's raison d'être. No caller exists yet, so this is
latent, but Fase C is the foundation whose invariant this is.
**Fix (pre-Fase D):** run `validateApiConnection` (or at minimum the
secret-stripping projection) inside `addApiConnection`/persist and
refuse/strip on failure; add a sentinel test through the create→add→
reload path, mirroring the load-path stripping test.

### Low

- **L1. Excerpt redaction happens after slicing** (`execute.ts:351-352`):
  `slice(0,500)` then `redactSecrets`. A secret straddling the 500-char
  boundary leaks a *partial* fragment (prefix of the secret) in the
  excerpt. Redact first (cap the pre-redaction read at 8192 bytes as
  now), then slice. Partial-only, bounded ≤ secret length; still,
  redact-then-slice is free.
- **L2. Fallback body path materializes before cap check**
  (`execute.ts:170-180`): `arrayBuffer()`/`text()` fully buffers, then
  `checkLength`. Reachability with real browser `fetch` is ~nil
  (responses always expose a stream body; 204-style null bodies are
  empty), and an honest `Content-Length` pre-check (`:115-119`) fires
  first. A lying/absent CL in a hypothetical non-stream fake defeats
  it — test-double surface only. Document-or-guard: treat fallback as
  test-only (assert in distribution test), or stream-count via
  `res.text()` chunking is impossible — gating the fallback to
  `!globalThis.ReadableStream` environments is cleaner.
- **L3. Content-Length parsing** (`execute.ts:115-119`): duplicate CL
  headers join with commas → `Number()` NaN → skipped (stream counting
  still protects); negative skipped; scientific notation accepted
  (fail-closed). All safe-direction; noted for completeness. Stream
  counting remains the real enforcement (tested: lying CL, `:365`).
- **L4. Basic auth `btoa` throws raw `InvalidCharacterError` on
  non-Latin1 credentials** (`planner.ts:204`) — escapes as a generic
  Error, not `ApiFetchError` (message contains no secret). Wrap or
  UTF-8-encode (`TextEncoder` → binary string). Also `:` in username is
  accepted, producing ambiguous Basic encoding (functional, not a leak).
- **L5. `buildRequest` next-link URL is unvalidated**
  (`planner.ts:436-437`): raw `state.nextUrl` goes straight to fetch;
  `new URL(finalUrl)` throws a raw `TypeError` on malformed input,
  breaking the "throws only ApiFetchError" contract (`execute.ts:8-10`
  claim). Executor origin gating covers scheme/host changes when
  `expectedOrigin` flows (`execute.ts:412`, `:256`), and fetch itself
  rejects non-http(s) schemes — so no bypass found — but planner-level
  `validateApiUrl(state.nextUrl)` would fail closed earlier and
  uniformly. Apply same validation to redirect… (redirects are
  fetch-internal; fine as-is.)
- **L6. Loop detection deviates from ADR-0007's stated mechanism.**
  ADR-0007:33-35 specifies repeated cursor/next **or** identical
  first-record signature ≥3. Implemented: state signatures only
  (`page:N`/`offset:N` are monotonic and can never repeat;
  cursor/next-URL repeats abort). A server returning fresh cursors
  while repeating the same page evades loop detection until
  pages/bytes/records caps fire (bounded, so safe; slower). Either
  implement the first-record signature or amend ADR-0007 to the
  implemented semantics.
- **L7. `countPageRecords` undercounts non-array bodies** (counts 1,
  `planner.ts:262-266`): a single huge object record bypasses the
  records cap until Fase D adapter caps (nodes/chars) apply. Bounded
  by byte caps meanwhile. Acceptable layering; note in Fase D.
- **L8. `warnRecords` semantics edges:** `warned` is strict `>`
  (`execute.ts:465`) so exactly-100k doesn't warn (ADR-0007 "warn at
  100,000" — trivial); validator permits `warnRecords == maxRecords`
  (`planner.ts:112`), making the warning unreachable — harmless.

### Informational

- **Secret paths checked and clean:** excerpt is the only place body
  text can reach an error, and it is redacted (`execute.ts:342-356`);
  all other messages are static templates (status is numeric).
  Validation messages echo header/query **names** only
  (`planner.ts:151,428`), never values; URL errors echo nothing.
  No logging anywhere in `src/lib/api/` (no `console`). Cursor/next
  signatures (which can embed signed-cursor tokens) stay in-memory and
  never enter messages (`execute.ts:449-454` static text).
  `ApiFetchPage.url` exposes the full final URL to the Fase D caller —
  provenance must store origin only (ADR-0001); `provenance.ts` takes
  `origin` as a trusted precondition (`:51-54`) — Fase D must pass
  planner `origin`, ideally asserted (`origin === new URL(origin).origin`).
- **Redirect/origin logic sound:** `res.url` empty→planned fallback is
  test-fake-only (real fetch always populates final URL); parse failure
  → `''` ≠ expected → abort (fail-closed, `:250-262`). Page≥2 planned
  origin checked before fetch (`:412`), covering next-link; cursor/
  page/offset params cannot change origin by construction.
  `expectedOrigin` undefined makes first-planned origin the baseline
  (`:386`), so cross-origin later pages still abort; mismatch with a
  supplied expectation refuses pre-fetch (`origin-not-confirmed`, `:388`).
- **Abort/retry mechanics otherwise correct:** per-attempt
  timer/listener cleanup in `finally` (fetch `:243-246`, read
  `:322-325`, sleep listener self-removes `DEFAULT_SLEEP:84-92`);
  external-abort precedence over timeout is consistent; retry count
  semantics = initial + ≤`maxRetries` (attempt `< maxRetries` at
  `:266` ⇒ 4 total tries at default 3) ✓; Retry-After delta + HTTP-date
  parsed, waits capped, cancel-during-backoff tested (`:414`);
  error body cancelled before retry (`:272`). Minor: retries without a
  `Retry-After` header use exponential backoff (2s/4s/8s) — a
  reasonable reading of ADR-0007's "429/503 + Retry-After" row, but the
  ADR could say so explicitly.
- **`totalBytes` excludes retried attempts' error bodies** (cancelled
  unread; final excerpt ≤8 KiB uncounted) — negligible vs 100 MiB.
  `onProgress.total` is the record *cap*, not an expected total
  (misleading progress semantics; Fase D UX detail).
- **Prototype pollution: none found.** `getByDotPath` uses
  `hasOwnProperty` (`planner.ts:248`), read-only walks; `JSON.parse`
  without reviver is safe absent merge semantics; connections
  `Object.fromEntries` query rebuild (`connections.ts:222`) creates
  own properties safely (`__proto__` becomes data, never setter);
  spread/rebuild patterns throughout are assignment-free w.r.t.
  parsed keys. One gaplet: load-time `auth` is passed through
  unvalidated (`connections.ts:234,191`) — stray fields on a tampered
  localStorage entry (e.g. `auth.token`) would survive a
  load→persist cycle. Requires same-origin write access already;
  strip known-secret keys in the load projection for hygiene.
- **Legacy regressions: none.** `storage.ts` diff is purely additive
  (three `str()` fields + floored-number `apiFetchedAt`, same tolerance
  idiom); `types.ts` fields optional; DB v1/record v2 untouched;
  recipes module untouched by the diff (no new leak path — ADR-0006
  integration remains Fase F). Full suite green locally (607).
- **ADR conformance otherwise faithful:** GET-only executor with
  planner POST assembly (documented `types.ts:9-11`, refused at
  `execute.ts:370-375` — contract for Fase E, not a deviation);
  hard caps non-raisable (`planner.ts:90-98`); timeout 5–120s and
  pages 1–500 ranges as ADR-0007; concurrency 1; `credentials:'omit'`
  (`execute.ts:227`); atomic return-or-throw (`:395-457`).

---

## Recommended fix order (pre-Fase D)

1. M1 — wire read-phase abort (race/cancel reader; trickle test).
2. M2 — enforce secret-free projection in the persist path (+ sentinel
   test through create→add→reload).
3. L1 redact-before-slice; L5 planner-validate next-link URL;
   L6 implement-or-amend loop detection; L4 btoa hardening.

---

## Re-verification — fix commit `14c71e9`

Scope: single fix commit on reviewed head `bcd94fe` (6 files:
execute/planner/connections + tests). CI run 49168432579 **success** on
`14c71e9` (verified via `gh`); local suite re-run **612/612 passed**
(37 files) — claim verified.

- **M1 RESOLVED.** One controller+timer per attempt now spans fetch and
  body read (`execute.ts:225-348`, single try/finally — retry `continue`
  also runs cleanup, so no timer/listener leaks across attempts).
  `readBodyWithCap` wires the signal straight to `reader.cancel()`
  (`:130-133`), removes that listener in `finally` (`:167`), and
  re-checks the signal after the loop (`:172-174`) so a cancel-resolved
  `done` is not mistaken for a complete body. Excerpt reads share the
  attempt signal (`:296`, `:361`). Timeout now bounds fetch+read
  combined per attempt (the correct per-request reading of ADR-0007);
  retry sleep sits inside the try but uses the hooks signal, so a timer
  firing during backoff is harmless (fresh controller next attempt;
  `timedOut` remap in fetch/read catches checks external-abort first,
  then timeout — consistent). Trickle regression test present and
  passing (`execute.test.ts`: "trickling body hits the timeout instead
  of hanging (M1 regression)"). Residual, accepted: the non-stream
  `arrayBuffer()` fallback (`:184-194`) remains untimed — unreachable
  with real fetch Responses (stream body always present except
  empty null-body statuses), as noted in the original L2.
- **M2 RESOLVED.** `persist()` (the sole storage chokepoint) now maps
  every entry through `sanitizeForPersist` → `validateApiConnection`
  before `JSON.stringify`; add/remove/rename all route through it and
  return the cleaned list (`connections.ts` persist section). Secret
  header values stripped, secret-shaped-query entries dropped.
  Sentinel tests added ("strips secret header values even when
  smuggled in the object", "refuses entries with secret-shaped query
  params"). `createApiConnection` remains an unpersisted constructor —
  acceptable, since the only path to storage is the projecting
  persist(). Load path unchanged (already re-validates/strips).
  Residual **Low**: `validateApiConnection` passes `auth` through
  verbatim, so an untyped smuggled extra field (e.g. `auth.token`)
  would survive projection; TS-typed callers cannot express it, and
  the realistic Fase D paths (headers/query) are covered. Optional
  hardening: rebuild the auth object field-by-field in the projection.
  Related informational: projection drops entries that fail validation
  on *any* persist (e.g. rename to empty name silently removes the
  connection) — fail-closed, but Fase D UI should validate before
  rename to avoid surprising data loss.
- **Lows confirmed addressed:** excerpt redacts before slicing
  (`execute.ts:365`); UTF-8 Basic via `TextEncoder` (`planner.ts`,
  non-Latin1 test added); next-link URL parse wrapped as
  `invalid-pagination` (`planner.ts` buildRequest); first-record loop
  detection implemented per ADR-0007 (≥3 identical
  `JSON.stringify(firstRecord)` signatures abort, `execute.ts`
  first-record guard, test added) — layered with the existing
  state-signature check.
- **New-issue scan of the restructure:** timer-during-sleep semantics
  benign (above); excerpt under a fired timer degrades to `undefined`
  excerpt, error kind unaffected; listener cleanup present on all
  paths (fetch, read, sleep, excerpt-shared); no other behavior
  changed in the diff (planner/connections diffs confined to the
  noted items; GET-only gate, origin checks, caps untouched).

### Updated verdict: GO for Fase C completion

Both Mediums resolved with regression tests; cheap Lows addressed;
612/612 green locally and CI green on head. Residuals are Low
(auth-object verbatim passthrough, untimed non-stream fallback) and
do not block Fase C sign-off or Fase D start.
