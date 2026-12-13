# ADR review — DataFlow 0.6.0 Fase B (independent)

Scope: `docs/adr/README.md` + ADR-0001…0007, Fase B banner in
`docs/roadmap/0.6.0-API-DATA-SOURCES.md`, link edit in
`docs/roadmap/PRODUCT-ROADMAP.md`, against `docs/audit-0.6.0-AUDIT.md`
and the current code at `main` (`40cc2da…`). Read-only review.

## Verdict: GO-WITH-FIXES

No Critical/High findings; nothing blocks Fase C (0001+0003+0007
foundations). Three Medium documentation/spec ambiguities must be
resolved in ADR text **before Fase D/E implementation** of the affected
areas (CSP default value, cross-origin next-link policy, saved-URL query
policy). The architecture is feasible as audited: no storage-identifier
change, no backend, no new dependency anywhere in the set. Threat model
is substantially complete vs audit §4, with the gaps listed below.

Spot-checked load-bearing code claims — all accurate (details §6).

---

## Findings

### Critical / High

_None._

### Medium (fix in ADR text before Fase D/E)

#### M1. ADR-0002 states two different default `connect-src` values; `[::1]` carve-out missing

- Decision 1 (`ADR-0002:25`): connect-src becomes `'self' https:`.
- Decision 2 (`ADR-0002:35-38`): templated tail `${CONNECT_SRC_EXTRA}`
  with Dockerfile `ENV CONNECT_SRC_EXTRA="https:"` default.
- Decision 3 (`ADR-0002:45-49`): "the CSP `https:` widening actually
  blocks loopback-http in Docker — `connect-src` therefore becomes
  `'self' https: http://localhost:* http://127.0.0.1:*` in the default
  template value."
- These cannot all be the default: if the ENV default is `https:` only,
  loopback-http is CSP-blocked in Docker and the §3 loopback exception
  (with warning copy) is dead in production — the actual deployment
  config. The Fase B banner and ADR index repeat the `https:`-only
  phrasing. **Fix:** ratify one normative default (recommended:
  `ENV CONNECT_SRC_EXTRA="https: http://localhost:* http://127.0.0.1:*
  http://[::1]:*"` — note the third omission:) and make Decisions 1–3,
  index row, banner, and test requirements quote it verbatim.
- Related: app policy allows `http://[::1]` (ADR-0002:43-44) but the CSP
  carve-out lists only `localhost`/`127.0.0.1` — IPv6 loopback would be
  app-allowed yet CSP-blocked. Add `[::1]` literal or explicitly drop
  `[::1]` from the app exception. (CSP grammar itself is sound:
  `http://localhost:*` is a legal host-source with port wildcard.)
- Also note for the loopback UX copy: on an HTTPS-served page, loopback
  HTTP fetch is mixed-content-blocked by browsers regardless of CSP;
  the warning copy should say the exception mainly serves http-origin
  deployments (production is LAN-http, so this is the common case).

#### M2. Cross-origin next-link (pagination) policy is underspecified

ADR-0002 §4 (`:61-62`) says a changed origin ("edit URL, **next-link
hop**, redirect target") "re-prompts or aborts per §5", but §5
(`:63-68`) only governs fetch-level **redirects**. A `Link:`/body
next-URL pointing cross-origin is an application-level follow governed
by ADR-0003's pure pagination parsers, which never state an origin
policy. The Fase A audit §4 expected "same-origin default for next-link
with per-origin confirmation on change" and §8 Fase E acceptance
includes "cross-origin next-link refusal" — neither is ratified.
**Fix:** ADR-0002 §5 should state the next-link rule explicitly
(recommended: abort pagination on origin change vs the confirmed
origin, with a clear error — no mid-import re-prompt; user re-runs with
the new URL confirmed) and ADR-0003's lifecycle should name the check
point (in `parseNextPage` consumption, before the next request).
Severity is Medium because pagination-follow is a first-class egress
path for credentials to an unconfirmed origin — the exact thing §4
exists to prevent — and two implementers could reasonably build
different behaviors from the current text.

#### M3. Saved-connection URL query policy has no mechanism

ADR-0004 §3 (`:35-36`) stores the URL "validated, no userinfo, **no
secret query params — query-param keys unsupported**", and ADR-0005
step 1 includes a query field. But nothing defines how a saved URL's
query string is treated: rejected if it contains credential-shaped
parameter names? Stripped on save (with warning)? Persisted verbatim
(which would let `?api_key=…` ride into localStorage — the leak ADR-0004
§3 exists to prevent, and the reason provenance is origin-only in
ADR-0001)? **Fix:** ratify one rule (recommended: session query params
allowed in-memory; on save, reject credential-shaped parameter names
via the ADR-0006-style denylist `api_key/token/secret/password/key…`
and persist the rest; name the validator + test). This is the flagship
secret-model ADR; its central persistence promise needs a mechanism.

### Low

- **L1 — Redirect-origin check timing unspecified.** ADR-0002 §5 aborts
  on cross-origin final URL, but fetch exposes `response.url` only
  after headers arrive; the ADR never states the check must happen
  *before body consumption* (stream-counted abort via reader). A
  post-download check would honor the letter while downloading a
  hostile body (caps bound the damage; `Authorization` is already
  stripped cross-origin by fetch). One sentence in ADR-0002/0003:
  compare `response.url` origin immediately on headers, abort reader
  on mismatch.
- **L2 — apiGridHash domain undefined.** ADR-0001:37 / ADR-0005:54-56
  define purpose but not inputs (labels? column ids? row order? cell
  strings only?). A hash over cells alone misses label renames;
  ids changing between versions creates false "edited" warnings.
  Define the canonical domain (suggest: labels in order + all cell
  strings) in ADR-0001 or Fase F design; ADR-0005's
  stability/sensitivity tests then pin it.
- **L3 — Records-vs-cells unit conflation in ADR-0007 rationale.**
  The 250k *records* cap is justified as aligning with
  `PERSIST_CELL_CAP=250_000` (`storage.ts:54`) — but that constant is
  250k **cells**. 250k records × 10 columns = 2.5M cells: session-only,
  history budget (64M chars, `workbook.ts:286`) under pressure.
  The number itself is defensible via the join bound
  (`merge.ts` JOIN_WARNING_ROWS=250_000, verified) + layered caps,
  but the stated rationale points Fase C implementers at the wrong
  constant. Correct the rationale text; consider a cells-based
  secondary guard or explicit "session-only beyond persist cap"
  acceptance in ADR-0007 (behavior already exists via storage toast).
- **L4 — envsubst override: sound, with one untested edge.**
  The official nginx image entrypoint envsubst-substitutes template
  variables **present in the container environment** (the mechanism
  already used for `${PORT}`, template `:2`). With the ADR-mandated
  Dockerfile `ENV CONNECT_SRC_EXTRA=…` default the variable is always
  present (set-but-empty operator override also substitutes cleanly).
  If that ENV default were ever removed and the var unset, the literal
  `${CONNECT_SRC_EXTRA}` would survive into the served header (invalid
  CSP source token — browsers drop it, failing closed, but silently).
  ADR-0002's tests pin templating + ENV presence; add one Docker-smoke
  variant asserting the header with `CONNECT_SRC_EXTRA=""` (strict
  `'self'` only) to prove the override path end-to-end. Values are
  operator-trusted (header injection via env = self-harm, same trust
  class as `PORT`).
- **L5 — No-`{@html}` invariant missing from the ADR set.** Audit §4
  ("No `innerHTML` sinks allowed in new UI") was not carried into
  ADR-0003/0005 or the README invariant list. Svelte escapes text by
  default, so exploitability is low, but ApiWizard preview tables are
  precisely where a future `{@html}` would land. Add one invariant
  line + a distribution grep for `{@html` in `src/lib/api` consumers.
- **L6 — POST sequencing in wizard copy.** ADR-0005 step 1 includes
  "method" in Fase D (GET-only per ADR-0003 §4); ensure the Fase D UI
  hides/disables POST until Fase E rather than offering a dead option.
  (POST *timing* itself is consistent: README mapping, ADR-0003 §4,
  and audit §8 all place POST in Fase E. ✓)
- **L7 — Refresh choice set vs audit wording.** Audit §8 Fase F says
  refresh choices are "replace/new-sheet/append"; ADR-0005 ratifies
  Replace / Add-as-new-sheet / Discard and explicitly excludes
  row-append (§2). Consistent once "append" is read as ADR-0005's
  append-as-new-sheets (audit §2's own definition), but Fase F
  implementers reading only the audit could build row-append. The ADR
  wins per README precedence — no action beyond awareness.
- **L8 — Total import wall-clock unbounded.** Per-request 30s × ≤500
  pages × ≤3 retries can run for hours (user-cancel exists; caps bound
  bytes/records). Acceptable for explicit user-driven fetches;
  informational only.

### Informational (verified sound)

- **Secret model uniformity:** memory-only secrets (0004), origin-only
  provenance (0001), id-only recipe references (0006), connection-id
  provenance (0001), runtime prompt for refresh/recipes (0005/0006) —
  one coherent model, no ADR punches a hole in another. Denylist in
  0006 is honestly labeled defense-in-depth behind by-construction.
- **Feasibility:** no storage-identifier *change* anywhere — new
  localStorage key `sheetslicer-api-connections-v1` is additive (0004 §3,
  correctly avoids frozen keys), provenance fields additive with
  v1 DB / v2 record unchanged (0001), recipe formatVersion bump is
  conditional with fail-safe semantics either way (0006 §4). No backend,
  no new dependency (deps today: svelte-virtual, fast-xml-parser,
  fflate, lucide-svelte, papaparse — fetch/AbortController are platform).
- **CSP residual risk statement is honest** (0002:29-34,107-109):
  `https:` reachability accepted under trusted-local-code +
  `script-src 'self'`. Three-copy requirement correctly identified;
  manifest location correctly relies on server-level inheritance.
- **Test requirements are concrete and measurable** in 0001, 0003, 0004
  (sentinel-absence suite is exemplary), 0005, 0006, 0007 (fake
  reader/clock named). Gaps are the specific ones in M1–M3/L1/L4 plus:
  loopback-warning UX has a unit validator but no stated UI test (Low).
- **Caps numbers defensible** (modulo L3 rationale): 50 MiB/response <
  100 MiB JSON char cap (`json-adapter.ts:48`, = 100×1024×1024 chars) and
  < file gate (`App.svelte:224`, 100×1024×1024 bytes); 100 MiB total
  matches file-gate philosophy in the same units; 250k records aligns
  with join warn bound; 512 columns = existing `MAX_COLUMNS`;
  concurrency 1 + bounded 429 retry compose safely. No cap contradicts
  an existing constant numerically.
- **Minor citation drift (non-load-bearing):** ADR-0005 says
  `pushHistory()`; the function is `pushHistorySnapshot`
  (`workbook.ts:308`). ADR-0001's `storage.ts:88` allowlist is at
  line ~89. Cosmetic.

---

## §6 Spot-check evidence (code at `main` 40cc2da)

- Closed union `FormatId` — `src/lib/types.ts:11` ✓; metadata 28–58 ✓.
- `PERSIST_CELL_CAP` — `storage.ts:54` ✓; `isRows` `:84` ✓;
  allowlist drop `:99-101` ✓; `copySheetSource` `:141` ✓;
  numeric sanitizer ~`:128-134` ✓; `str()` drops empty ✓.
- JSON caps `json-adapter.ts:48-51` (100M chars / 5M nodes / 512 col /
  1000-record chunks) ✓ — ADR-0003 chunking claim verified.
- 100 MB file gate `App.svelte:224` (`100*1024*1024`) ✓.
- CSP copies at `nginx/default.conf.template:31,47,58` exactly as ADR-0002
  cites ✓; `vite.config.ts` sends no CSP ✓.
- Zero network code: `grep fetch(/XHR/WebSocket src/` = **0 hits** ✓.
- Worker precedent: `excel.ts` single-flight globals `:53` ✓;
  dynamic-import precedent `ImportWizard.svelte:241,246` ✓;
  `AdapterHooks` `formats/types.ts:91`, `throwIfAborted` `:76`,
  `ImportCancelledError` `:68`, `ImportSheetResult` `:133` ✓.
- Recipes: `serializeRecipe` `recipes.ts:453` (whole-object stringify) ✓;
  verbatim param clone `:315` inside validator `:270-342` ✓.
- History budget `workbook.ts:286` (64M chars / 30 entries) ✓;
  join warn/refuse `merge.ts:386-389` (250k / 1M) ✓.
- Deps unchanged & sufficient ✓ (no new dependency required by any ADR).

Queries the ADRs answer consistently: POST timing (E — 0003/README/audit
agree); refresh = explicit + diff-preview + never-silent (0005, audit D6);
secret model uniform across 0001/0002/0004/0005/0006. The contradictions
found are M1 (CSP default value/[::1]) and the M2 next-link gap vs audit.

## Required fixes before Fase D/E (not before Fase C)

1. M1 — ratify one normative default `connect-src` value (incl. `[::1]`
   decision) verbatim across ADR-0002, README index, banner, tests.
2. M2 — state the cross-origin next-link rule (recommend abort) in
   ADR-0002 §5 + lifecycle check point in ADR-0003.
3. M3 — define saved-URL query policy (mechanism + test) in ADR-0004 §3.

Recommended same-pass corrections: L1 (redirect check timing), L3
(cap rationale units), L4 (`CONNECT_SRC_EXTRA=""` smoke variant),
L5 (no-`{@html}` invariant).

---

## Re-verification — Fase B fixes

Scope: ADR text changes addressing M1–M3 and L1–L5 of this review.
Verified by full-text grep/read of the updated ADRs + roadmap banner.

- **M1 RESOLVED.** One verbatim default now:
  `connect-src 'self' https: http://localhost:* http://127.0.0.1:* http://[::1]:*`
  at ADR-0002 §1 (`:26`), ENV default identical (§2, `:41`), loopback
  bullet points at §1 (§3), Fase B banner identical
  (`0.6.0-API-DATA-SOURCES.md:11`), and test requirements pin the verbatim
  value in all three copies plus a `CONNECT_SRC_EXTRA=""` strict variant
  (`:133-138`). No *normative* text contradicts. Two non-normative
  residuals, informational only: the ADR index row still abbreviates
  (`'self' https:` + carve-outs, README:12), and the roadmap sketch body
  retains its historical `'self' https:` recommendation — both covered by
  the banner's "ADRs win" precedence. `[::1]` now included in both app
  policy and CSP carve-out.
- **M2 RESOLVED.** ADR-0002 §5 now covers both hops: redirects checked
  via `response.url` **on headers, before any body read**, abort on
  origin mismatch; pagination next-URLs compared to the confirmed origin
  **before following**, whole-fetch abort with localized `origin-changed`
  error, re-confirmation only by wizard restart. ADR-0003 item 5 (`:50-53`)
  names the check point consistently (pure parsers return next URL;
  executor enforces). §4's "never re-prompted mid-flight" now matches §5.
- **M3 RESOLVED.** ADR-0004 §3 defines the mechanism: fetch-time query
  params allowed ephemerally; save-time validator **rejects** (never
  silently strips) URLs whose parameter names match the secret-shaped
  pattern (`key|token|secret|auth|password|passwd|credential|signature|sig`,
  case-insensitive substring) with a localized error; fragments always
  stripped pre-save; benign params persist. Mandatory save-validation
  tests pinned in the test list (`:121-123`). Residual **Low** (new,
  non-blocking): substring matching over-rejects benign names containing
  the patterns (`assign`/`design` contain `sig`; `keyboard` contains
  `key`) — fail-closed annoyance, safe direction for 0.6.0; token-boundary
  refinement is a future nicety.
- **Lows confirmed addressed:** `apiGridHash` domain pinned in ADR-0001
  (FNV-1a 32-bit over `labels.join(US) + RS + rows…`, 8-char hex, exact
  algorithm pinned by Fase C tests — advisory-only use, collision risk
  acceptable since replace is always previewed); ADR-0007 rationale
  corrected (250k records tied to `JOIN_WARNING_ROWS`, persist cap
  explicitly noted as *cells*); POST selector hidden/disabled in Fase D
  wizard until Fase E (ADR-0003 §4); `{@html}` distribution guard added
  (ADR-0003 `:115`). Redirect check timing (this review's L1) is
  specified in the new §5.

### Updated verdict: GO for Fase C

All three Mediums resolved in normative text; remaining items are the
informational M3-substring nit and prior non-blocking Lows. No new
contradictions introduced (0002 §4/§5 and 0003 item 5 are mutually
consistent). Fase C may start; Fase D/E proceed under the corrected
texts.
