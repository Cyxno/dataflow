# Fase E security review — PR #8 (`feat/dataflow-0.6-api-auth-post`)

Head `b1a94be` vs stack base `4a98c9a`. Scope: `connections.ts`
(`projectStoredAuth` allowlist + persist projection + limits rebuild),
`execute.ts` (POST, no-retry, `assertBodyWithinCap`), planner UTF-8 Basic
(Fase C), `ApiWizard.svelte` (auth UI, POST confirmation, secret
lifecycle), `api.auth*`/`api.post*` locales, Fase E e2e section.
Basis: ADR-0002/0003/0004/0007, audit §4, FASE-C-REVIEW residuals.

Evidence: CI run 49173239681 **completed/failure** (attempt 1; docker job
success, build-and-test failed — 3 new e2e test defects + the known
freeze-test timeout flake, analysed under M1). Local unit suite re-run:
**628 passed** (claim verified). Read-only review.

## Verdict: GO-WITH-FIXES

No Critical/High product findings. The auth/POST implementation is
sound: secrets are memory-only by construction with a fail-loud stored-auth
allowlist closing the Fase C residual, POST is confirmation-gated and
never retried, and GET behaviour is unchanged. The one Medium is in the
**new e2e tests themselves**: three deterministic selector/copy defects
make CI red on this head. Fix the tests (product code needs no change),
re-run to green, and Fase E is GO.

---

## Findings

### Critical / High

_None._

### Medium

#### M1. Three new e2e tests fail deterministically (CI red) — test defects, product correct

CI attempt 1 failures in `tests/api.spec.ts` (Fase E section):

1. `api-key and basic presets…` (`:252`): strict-mode violation —
   `getByRole('button', { name: 'Connection' })` matches 2 elements
   (the step pill **and** "Back to connection"). Fix: scope to the step
   pill testid/exact name.
2. `custom secret header…` (`:274`): strict-mode violation —
   `getByLabel('Value')` matches 3 elements (query value input, header
   value input, and the "Secret value" checkbox label). Fix: scope
   within the Headers fieldset or add testids to header row inputs.
3. `POST: 429 is never retried…` (`:323`): expects alert text
   "never retried" (the *executor's* POST-specific message), but the
   wizard's `errorText()` maps every `rate-limited` kind to the generic
   locale copy `api.errRateLimited` ("…Wait a moment, then try fetching
   again."), so the assertion times out at 15s before the
   `captured.toHaveLength(1)` no-retry proof. Fix the test to assert
   the locale copy (and keep the request-count assertion, which is the
   substantive check), **or** add a POST-specific localized message.
   The underlying behaviour is correct in all three cases: bearer
   header capture passed in the same run, and the POST 429 alert shown
   proves the no-retry path executed (a retry would have delayed/
   repeated the request).

These are the only build-and-test failures besides the known freeze
timeout flake (`app.spec.ts:1487`, untouched code, same signature as
A6). Docker job (incl. CSP asserts) is green. **Fix tests + rerun to
green is the sole pre-GO gate.**

### Low

- **L1 — Secrets retained after a *failed* fetch (deliberate, document).**
  `clearAuthSecrets()` runs on success, cancel, origin change, and
  unmount — but not on fetch error, so a retry after e.g. a 500 keeps
  the typed credentials resident (step pill back to Connection with
  fields intact). This deviates from a maximal reading of ADR-0004's
  clear list but is the only usable retry UX, remains memory-only, and
  every exit/origin-change path still clears. Acceptable; consider
  stating the retry-retention explicitly in ADR-0004 at Fase F.
  Related: switching `authKind` retains the other presets' typed values
  in memory (unused while not selected; cleared at the same points).
- **L2 — Sentinel scan omits `sessionStorage`.** `expectNoSentinelInStorage`
  scans localStorage values + the `sheetslicer` DB `projects` records.
  sessionStorage is never written by `src/lib/api/` or the wizard
  (grep: 0 hits — only `localStorage` in `connections.ts` load/persist),
  so the risk is theoretical, but adding `Object.values(sessionStorage)`
  to the helper is one line and closes the ADR-0004 test list literally.
- **L3 — POST body parsed on every keystroke.** `bodyParse` derived
  re-runs `JSON.parse(bodyText)` per input event (`ApiWizard` bodyParse);
  pasting a multi-MB body janks per keystroke. Session-local, no
  persistence; debounce or parse-on-blur if it ever matters. Executor
  side is correctly bounded: `assertBodyWithinCap` runs on the planned
  body **before** any fetch (`execute.ts`), fail-closed.
- **L4 — Persist projection drops now-invalid entries silently.**
  Carried from Fase C re-verification: e.g. renaming a connection to an
  empty name drops it at next persist (fail-closed). Fase D/E wizard
  does not persist connections yet; Fase F save UI must validate before
  rename/save so users get errors, not vanishing entries.

### Informational (verified sound)

- **Secret leakage (§10.1): no path found.** Wizard secrets live only in
  `$state`; `clearAuthSecrets` covers success/cancel/origin-change/
  unmount (L1 nuance aside). Executor `PlannedRequest` headers/secrets
  live only for the request's lifetime; results carry no headers.
  Error excerpts are **response-only** (request body never echoed),
  redacted with the full secret list incl. Bearer token, API-key value,
  Basic password **and** its base64 form, and custom secret-header
  values — a server echoing `Authorization` back is scrubbed (token
  substring redaction covers the `Bearer …` composite). All error
  messages are static templates; validation errors echo header/query
  **names** only, never values. No logging in `src/lib/api/`.
  Password-type inputs used for all secret fields; `apiKeyHeader`/
  `basicUser` are non-secret text (username savable by design, ADR-0004).
- **Auth-object closure (§10.2) complete.** `projectStoredAuth`
  allowlists per kind (`none`/`bearer`: kind only; `api-key`:
  kind+header; `basic`: kind+username), **rejects** (fail-loud, with the
  key name in the message) any extra field, type-checks values, and
  validates the api-key header name — closing the Fase C residual.
  Headers are rebuilt field-by-field, query spread is policed by the
  secret-shaped-name rejection, pagination rebuilt from known fields,
  limits rebuilt from known keys only (unknown dropped; `maxRetries`
  intentionally not persistable — subset by design). `persist()` is the
  sole write path to the connections key (grep-verified: only
  `loadApiConnections` reads, `persist` writes; add/remove/rename all
  route through it); `createApiConnection` is an unpersisted
  constructor. Load path re-validates identically (smuggled entries
  drop at load). Rename touches name only — nothing secret-shaped can
  ride it.
- **POST confirmation (§10.3) unbypassable via UI paths.** No `<form>`
  element in the wizard (Enter cannot implicit-submit; all buttons
  `type="button"`). Gating is triple: Fetch `disabled` includes
  `method==='POST' && (!postConfirmed || !bodyParse.ok)`, `doFetch`
  re-checks the same predicate, and `postConfirmed` resets on body edit
  (`$effect`) and on origin change. GET unaffected by stale
  `postConfirmed` (exact scope of the guard).
- **POST retries/CSRF (§10.4–5):** retry branch now requires
  `planned.method === 'GET'`; POST 429 throws immediately with the
  POST-specific executor message and `fetchImpl` is called once
  (unit + e2e coverage, modulo M1-3's assertion text). Network errors
  never retry by construction (retry exists only in the 429/503
  branch). `credentials: 'omit'` unchanged in the fetch init for POST.
  Redirect semantics documented in code (301/302 POST→GET body dropped
  by fetch spec; 307/308 preserve-on-origin-check). Forced
  `Content-Type: application/json` makes POST non-simple (preflight) —
  intentional and honest; CORS refusal surfaces via the standard
  network-error copy, and `api.postWarning`/`api.originBody` set
  expectations before sending.
- **Header injection (§10.6):** wizard rows flow to planner
  `assertValidHeader` (token-charset names, forbidden-header denylist,
  CRLF/NUL value rejection) at `buildRequest` time — before any fetch —
  with names-only error messages. A `Headers` constructor throw would
  additionally land in the generic network mapping. No injection path.
- **Basic/Unicode (§10.7):** `TextEncoder` → binary-string → `btoa`;
  secrets list contains both password and encoded form, so excerpts
  echoing either are redacted. Unit test covers non-Latin1 credentials.
- **GET regression (§10.8): none.** Executor diff is the method check
  on the retry condition, the POST message branch, the GET-only gate
  removal, and the pre-fetch body cap (no-op for GET: `body` undefined).
- **Lifecycle test quality (§10.9), modulo M1/L2:** sentinel scans run
  after full import (localStorage + IDB enumeration) for bearer,
  api-key, basic password, and custom secret header; header-capture
  assertions prove values reached the wire only as headers; reopen-
  emptiness asserted after import-confirm **and** after Escape-leave;
  POST gate, invalid-body rejection (zero captured requests),
  and 429 single-request assertions are the right shapes. Missing
  sessionStorage scan is L2.

---

## Required fixes before GO

1. M1 — fix the three e2e selectors/assertion (tests only), rerun CI to
   green on this head (freeze flake may require the usual one rerun;
   anything else red is a stop).

Recommended same-pass: L2 one-line sessionStorage scan addition.
Everything else is Low/Informational or Fase F scope.

---

## Re-verification — fix commit `a398a09`

Scope: `ApiWizard.svelte` errorText mapping, 4 locale files,
`tests/api.spec.ts` locators. CI re-run on this head:
**49173664713 completed/failure** (verified via `gh`).

- **Fix 1 (step pill) — RESOLVED, CI-verified.**
  `getByRole('button', { name: 'Connection', exact: true })`; the
  api-key/basic e2e now passes (run 49173664713 log ✓).
- **Fix 3 (POST rate-limit copy) — RESOLVED, CI-verified.**
  `errorText` maps `rate-limited` + `method==='POST'` to the new
  `api.errRateLimitedPost` (present in en/de/fr/nl, EN contains
  "never retried automatically"); the POST 429 e2e now passes in 1.1s
  including its single-request assertion.
- **Fix 2 (header locators) — INCOMPLETE.** Scoping to the Headers
  group removed the query-input collision but not the in-group one:
  `headersGroup.getByLabel('Value')` still strict-mode-fails with
  **2 elements** — the value input (`aria-label="Value"`) and the
  "Secret value" checkbox (substring match, `exact` defaults false).
  This is now the **sole** CI failure on the head (freeze flake did
  not recur; all other Fase E tests pass). One-line completion:
  `headersGroup.getByLabel('Value', { exact: true })` (or
  `getByPlaceholder('Value')` scoped the same way). Product behaviour
  remains correct — the test never reaches its header assertions.
- **Residual Lows disposition (unchanged):** sessionStorage scan gap
  (L2), per-keystroke body `JSON.parse` (L3), persist-drop on invalid
  rename (L4) — all remain acceptable non-blocking follow-ups for
  Fase F; none interacts with M1.

### Updated verdict: GO-WITH-FIXES

M1 is 2-of-3 resolved with CI proof; the third needs the one-line
`exact: true` completion above plus a green rerun. No product-code
changes are required. Once that single locator is fixed and CI is
green on the head, Fase E is GO with no further conditions.
