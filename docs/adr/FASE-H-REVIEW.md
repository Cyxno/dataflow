# Fase H (§5.2) — final independent release review: DataFlow 0.6.0

Whole-stack review of `main@40cc2da` (0.5.2) → PR #6 (14c71e9) → PR #7
(4a98c9a) → PR #8 (8ef5c59) → PR #9 (f691a00) → PR #10 (95eeb1a +
87604e5 + docs) → PR #11 release prep (cb31693, current head).
Per-phase reviews (FASE-C/D/E/F/G-REVIEW.md) plus fresh end-to-end
sweeps executed for this audit. Read-only; no dispatches.

Evidence: CI run 49178527391 **success** on `cb31693` (both jobs,
verified via `gh`); local unit suite **654 passed**; svelte-check
baseline (0 errors / 12 warnings, Fase G). No `v0.6.0` tag exists yet.

## Verdict: GO for tagging v0.6.0 + publishing + deploying

No Critical, High, or Medium findings remain open. Every Medium raised
in Fases C–F was fixed and re-verified in its phase (read-phase abort
wiring, persist-path projection, stored-auth allowlist, preview-parse
serialization, POST test refusal, import-option round-trip — the last
residual closed by the Fase G seed fix). Residual Lows are enumerated
below and none blocks release.

---

## Findings

### Critical / High / Medium

_None._

### Low (accepted, non-blocking)

- **L1 — RefreshDialog error taxonomy partial.** `mapError` covers 14 of
  21 `ApiErrorKind`s; `invalid-config`, `body-read-error`,
  `invalid-url`/`insecure-url`/`userinfo-not-allowed` (reachable only
  via tampered stored connections — save/load validation rejects them)
  fall through to localized generic copy. Safe direction (no raw
  message leakage), minor UX precision loss. Wizard mapping is complete.
- **L2 — Palette a11y polish (from Fase G review):** tabbable
  `<button role="option">` items vs strict combobox pattern; no focus
  return on close (consistent with existing Dialog pattern); global
  `:focus-visible` overriding `outline-none` surfaces and shifting
  `.cell-input` outline offset on keyboard focus. Cosmetic/ARIA-pattern
  items for the next a11y pass.
- **L3 — Join pre-count recomputation** on every plan change over full
  datasets (index-based counting; jank risk only on near-cap sheets).
- **L4 — Positional refresh diff semantics** (inserted rows read as
  all-changed; duplicate-label columns first-index only). Documented
  in code; preview-only consequence.
- **L5 — Perf spot-check is a loose tripwire** (15s bound on a ~1s
  typical run; measures executor only, not wizard assembly). Low flake
  risk; tighten once runner variance is characterized.
- **L6 — Non-stream body fallback remains untimed** in
  `readBodyWithCap` — unreachable with real fetch Responses (stream
  body always present except empty null-body statuses); test-double
  surface only.
- **L7 — Palette e2e gaps** (Escape/arrows/Cmd+K/editor actions
  untested end-to-end; core paths covered).

### Informational (verified)

- **Version/tag readiness:** `package.json` 0.6.0 == Dockerfile OCI
  label 0.6.0 == CHANGELOG `[0.6.0]` entry; changelog claims match the
  shipped ADR set (caps values, memory-only credentials, POST
  confirmation/no-retry, provenance field list, CSP env override).
  No `v0.6.0` tag exists yet — tag can point at the PR #11 merge
  commit cleanly; nothing in the diff pre-empts or moves the tag.
- **Unreviewed tail commits checked:** `87604e5` gates the palette
  refresh action to sheets with `apiConnectionId` (closes Fase G L3's
  silent no-op for non-API sheets) and stops App's Escape handler from
  double-closing shortcuts when the palette is open (palette handles
  its own Escape; verified handler order in `App.svelte`).
- **Workflows:** only `ci.yml` changed in the 0.6.0 diff (CSP header
  asserts, both default and `CONNECT_SRC_EXTRA=""` strict variants,
  green in CI). Publish workflow is the 0.5.2-hardened state from
  previous audits (env-only inputs, strict validation, overwrite
  guard, `persist-credentials: false`, least-privilege permissions) —
  untouched by 0.6.0.
- **Storage back-compat:** `DB_NAME`/`STORE` unchanged; all seven
  frozen `localStorage` keys byte-identical (recipes.ts diff is
  validator-only; its `KEY` literal unchanged); `storage.ts` diff is
  purely additive sanitizer fields with the same tolerance idiom.
  Older builds reading 0.6.0 records: unknown `api*` fields ignored,
  `format:'json'` unchanged, new connections key ignored — safe
  downgrade. New build reading old records: fields absent → no
  provenance, refresh button simply not offered.
- **Secret sweep (fresh greps):** exactly one `localStorage.setItem`
  in the new code (connections persist, projected); zero
  `sessionStorage`; zero `console.*` in new non-test code. Request
  bodies never appear in errors (static templates; excerpts are
  response-only and redacted incl. Basic encoded form). Provenance
  persists origin/timestamp/connection-id/grid-hash only.
- **Architecture conformance:** ADR-0001 (json format + flat fields),
  0002 (verbatim CSP default + loopback literals + env override +
  origin confirmation + abort-on-origin-change for redirects *and*
  next-links), 0003 (pure planner/injectable executor, lifecycle,
  GET+POST no-retry), 0004 (memory-only secrets, by-construction
  unreachable persistence, save-time query policy), 0005 (atomic
  preview-then-apply, diff-previewed refresh, id-preserving replace),
  0006 (id-only recipe references, allowlist validator, first-position
  rule, sync refusal), 0007 (50/100 MiB, 250k records, 100 pages
  default ≤500, 30s timeout, concurrency 1, bounded 429 retry; POST
  excluded from retry). No deviations requiring ADR amendment found
  in the shipped code; the one deliberate tightening (POST never
  retried, testConnection POST refusal) is stricter than the ADRs.
- **Data integrity:** import/refresh/recipe/join all confirm-before-
  mutate with one-undo replace semantics; recipe all-or-nothing
  preserved across the async fetch boundary; join opt-in semantics
  consistent between dialog checkbox, pre-count, and engine guard.

---

## Conclusion

The 0.6.0 stack implements the ratified ADR set faithfully, keeps
every frozen storage identifier and the no-backend/no-telemetry
posture, and carries no open Critical/High/Medium findings across
five phase reviews and this end-to-end re-sweep. CI green on the
release head. **GO for tagging v0.6.0, publishing the image, and
deploying** (deployment itself remains a separately approved step
per standing practice, with the A8-style browser-profile check after
switch-over).
