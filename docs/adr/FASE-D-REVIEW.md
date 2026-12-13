# Fase D security review — PR #7 (`feat/dataflow-0.6-api-wizard`)

Head `2355872` vs stack base `14c71e9` (Fase C). Scope: CSP/nginx/Dockerfile/
CI, `ApiWizard.svelte`, `import-payload.ts`, App/Home/SheetTabs wiring,
`api.*` locales ×4, `tests/api.spec.ts`, distribution CSP test, detached-
fetch binding fix in `execute.ts`. Basis: ADR-0002/0003/0005 + Fase A §4.

Evidence: CI run 49171463690 attempt 2 **success** on head (attempt 1 =
known freeze-test 60s timeout on untouched `app.spec.ts:1487`, verified in
log); local re-runs: unit **622 passed** (brief said 621 — actual count
622, trivial), `pnpm check` **0 errors / 12 warnings** (baseline exact).

## Verdict: GO-WITH-FIXES

No Critical/High. One Medium (preview re-parse concurrency/memory) to fix
before Fase D sign-off. CSP weakening is exactly as ratified, origin
confirmation cannot be bypassed through any reachable UI path, no secret
can be entered or persisted by this wizard, and workbook mutation remains
confirm-only. Test evidence is materially sound.

---

## Findings

### Critical / High

_None._

### Medium

#### M1. Preview re-parses are unbounded-concurrent; options stay enabled during parse

`ApiWizard.svelte:221-225` re-runs `runPreview()` on every
`selectedRoot`/`arrayHandling` change, and the radio inputs are never
disabled while `previewLoading` (`:535-538` shows a spinner but the
fieldsets at `:507-533` stay interactive). Each run executes a full
`JsonImportAdapter.parse` over the assembled payload (up to the
100 MiB ADR-0007 envelope) with only a generation counter discarding
stale *results* (`:196,210`) — stale computations run to completion
concurrently. The abort signal handed to the parser is the *fetch*
controller (`:200`), already spent, so nothing can cancel a superseded
parse. Rapid option toggling on a large payload multiplies peak memory
(several concurrent object graphs + grids) well beyond ADR-0007's
single-assembly reasoning and can jank/OOM a low-end tab. A double-run
also occurs on first preview (direct call at `:253` plus the `$effect`
on `assembled`/`selectedRoot`).
**Fix (pre-sign-off):** disable the preview option inputs while
`previewLoading`, and/or give each preview run its own
`AbortController` aborted by the next run (adapter already honors
`hooks.signal` between chunks). Correctness is not affected (gen guard
+ confirm-only apply), hence Medium not High.

### Low

- **L1 — Origin-confirm reset is `$effect`-based.** `originConfirmed`
  resets when derived `origin` changes (`:59-66`); Fetch enablement and
  `doFetch` guard (`:228,470`) read the same reactive state in the same
  Svelte flush, and there is no `<form>` (Enter in the URL field cannot
  submit), so no realistic bypass was found — keyboard paste + instant
  click would still need to beat the flush. Defense-in-depth (cheap):
  store the confirmed origin *string* and compare inside `doFetch`
  (`confirmedOrigin === validated.origin`) instead of a boolean the
  effect must race to clear.
- **L2 — No unmount abort; Escape during preview-parse leaves wizard.**
  While fetching, every exit is blocked (back `:314`, pills `:336`
  disabled; Escape cancels fetch first, `:291-298`), so unmount
  mid-fetch is nearly unreachable; if it happened (App remount), the
  fetch would run detached and be discarded — no mutation (apply is
  confirm-only). During *preview parse*, Escape unmounts via `onCancel`
  while the parse continues detached (wasted CPU only). Add
  `onDestroy(() => abortController?.abort())` when a preview controller
  lands (M1 fix) for completeness.
- **L3 — Remove-row buttons announced as "Cancel fetch".** Both row
  delete buttons use `aria-label={t('api.cancelFetch')}` (`:394,411`) —
  wrong accessible name (copy-paste). Use a remove-row string (4 locales).
- **L4 — Progress total is the record cap.** Executor reports
  `total: maxRecords` (250k), so the wizard progressbar
  (`aria-valuemax=250000`, `:486`) sits at ~0% for typical imports.
  Known Fase C nit carried into UI; Fase G polish item.
- **L5 — Envelope-not-reconstructed caveat not surfaced in wizard.**
  API sheets are `format:'json'`, so JSON export loses the response
  envelope (pre-existing JSON-import caveat, ADR-0001 consequences).
  Subtitle says "imported like a JSON file" (`api.subtitle`) — arguably
  adequate, but the caveat itself appears nowhere user-visible in the
  wizard. One hint line in step 2/3 copy would close it.
- **L6 — Query rows accept secret-shaped params in-session.** By design
  in Fase D (nothing is persisted; the connections store is not imported
  by the wizard at all), the typed query goes only into the request URL.
  Fase E must route saves through `validateApiConnection` (Fase C M2
  fix) rather than persisting wizard state directly — noted as a Fase E
  acceptance constraint, not a Fase D defect.

### Informational (verified sound)

- **CSP (ADR-0002 as ratified):** only `connect-src` changed, in all
  three copies, to `'self' ${CONNECT_SRC_EXTRA}`; `script-src`,
  `default-src`, `img-src`, `font-src`, `style-src` byte-identical.
  Dockerfile `ENV CONNECT_SRC_EXTRA` equals the ADR §1 verbatim default
  incl. `http://[::1]:*`. envsubst behaviour verified empirically:
  CI docker job asserts the default header **and** boots a second
  container with `CONNECT_SRC_EXTRA=""` asserting strict `'self'`-only
  (green in attempt 2) — both variants proven, unset-var case covered
  by the always-present ENV default. Distribution test pins copy count
  =3, ENV string, and absence of `script-src … https:` / `connect-src *`.
  Residual (operator-trusted env, same class as `PORT`): a value
  containing `"`/newline would break the served config — self-harm only.
- **Origin confirmation (ADR-0002 §4/§5) in wiring:** checkbox disabled
  unless URL valid; Fetch disabled until confirmed; `buildConfig` passes
  the *current derived* origin as `expectedOrigin`; executor re-checks
  planned/redirect/next-link origins (Fase C). URL edit after fetch
  resets confirmation (L1 caveat aside) and refetch clears prior
  fetched/assembled state (`:232-236`). Step pills cannot jump forward
  (`def.n > step` disabled) and cannot skip preview gating.
- **Secret surface in Fase D: none.** No auth UI; headers hard-coded
  `secret: false` (`:123`), `auth: {kind:'none'}` (`:129`), header
  values are `type="text"` literal-only by design with explanatory
  copy (`api.headersNote`); no `connections.ts` import in the wizard;
  nothing written to storage. Provenance stamping uses executor
  `origin` (scheme+host+port) + `fetchedAt` only — no URL/query/headers
  reach the workbook record.
- **Workbook mutation safety:** `onDone` reachable only from
  `confirmImport` (`:276-283`) after preview; fetch/parse errors leave
  `preview=null` and Continue disabled; cancel discards pages
  (executor atomicity + wizard state reset). E2E asserts failed fetch
  from editor leaves sample workbook untouched, and append preserves
  the original sheet tab.
- **Buffering envelope (single-parse path):** executor pages (parsed)
  → assembled text (`JSON.stringify`, `import-payload.ts:36,49`) →
  adapter re-parse → grid. ~3–4× payload copies, bounded by the
  50/100 MiB + 250k-record caps and adapter char/node caps. Multi-page
  assembly shares record references (no deep copy) before stringify.
  The unbounded-concurrency aspect is M1; the single-run envelope
  matches ADR-0007 reasoning.
- **JSON compat:** API sheets keep `format:'json'` with flat provenance
  (`applyApiProvenance` per sheet, hash over final labels+rows);
  export round-trip covered by `import-payload.test.ts`. Detached-fetch
  binding fix (`execute.ts` arrow wrapper) is the correct browser fix
  with regression coverage in the suite.
- **A11y:** heading-focus `$effect` per step, `aria-current="step"`,
  `role="progressbar"` with valuemin/max/now, `role="alert"`/`status`
  for errors/warnings, native radios/inputs (keyboard-completable),
  loopback warning `role="status"`. Back-button disabled while fetching
  cannot strand the user: Cancel Fetch + Escape remain, and executor
  timeouts bound every attempt. No `{@html}` anywhere in the wizard or
  `src/lib/api/` (grep clean) — API strings render as escaped text.
- **Tests:** route regex `/api\.test\//` sound (glob failure diagnosed
  and fixed in-commit-history); cancel test genuinely aborts a pending
  3s-delayed route and asserts nothing imported; oversize test relies
  on Playwright honoring the explicit mismatched `content-length` —
  empirically true (green in CI run) and backed by the executor
  unit test for lying-CL stream counting; HTTP-error and
  failed-fetch-atomicity tests assert no `data-table`; insecure-URL
  form rejection tested. Privacy copy updated consistently
  (`home.privacy` → "DataFlow uploads nothing", `app.spec.ts` aligned).
- **Regressions:** `Home`/`SheetTabs` have exactly one caller each
  (`App.svelte:654,715`) — new required props wired; typecheck proves
  it. i18n parity: 72 `api.*` keys per locale ×4 (grep counts equal;
  type-enforced). svelte-check 0 errors / 12 warnings = baseline.
  Non-API paths untouched in behavior (additive view + buttons).

---

## Required before Fase D sign-off

1. M1 — serialize preview parses (disable options while loading and/or
   per-run abort controller) so concurrent full parses cannot occur.
2. Recommended same-pass: L3 aria-label copy; L1 confirmed-origin string
   compare in `doFetch` (one-line defense-in-depth).

Everything else is Low/Informational or Fase E/G scope (L4–L6).

---

## Re-verification — fix commit `4a98c9a`

Scope: single fix commit on reviewed head `2355872` (ApiWizard + locales).
CI run 49172381773 **success** on `4a98c9a` (verified via `gh`); local
unit suite re-run **622 passed**; locales at 74 `api.*` keys ×4.

- **M1 RESOLVED.** `runPreview` now aborts the previous
  `previewController` before starting (`ApiWizard.svelte` runPreview),
  captures the new controller's signal into `parseApiPayload` hooks, and
  both option fieldsets are `disabled={previewLoading}` — concurrent
  full-payload parses can no longer be triggered from the UI, and any
  superseded parse is aborted. Promptness: `JsonImportAdapter` checks
  `throwIfAborted(hooks.signal)` at parse/flatten/build boundaries and
  every 1000 records (`json-adapter.ts:317,429,449,677,716,735,741`),
  so an aborted parse stops at the next chunk boundary. The one
  unabortable segment is the single synchronous `JSON.parse` call
  (`:156`) — bounded by that one call (sub-second to ~1–2s at the
  100 MiB cap) and inherent to the existing file-import path; accepted.
  `previewGen` + controller interplay is correct: a superseded parse
  throws `ImportCancelledError`, the catch returns early on gen
  mismatch without touching state, and the direct-call + `$effect`
  double-start now aborts its own predecessor instead of piling up.
- **L1 (origin string) RESOLVED.** `confirmedOrigin` is set from the
  checkbox `onchange` to the then-current origin; `doFetch` additionally
  requires `origin === confirmedOrigin`. This closes the `$effect`
  flush-timing window entirely (string compare at click time, editing
  away and back still requires re-checking because the effect unchecks
  the box). Unchecking clears it to `''`.
- **L2 (unmount) RESOLVED.** `onDestroy` aborts both fetch and preview
  controllers — executor mid-fetch unmount now cancels cleanly instead
  of running detached; preview parse likewise.
- **L3/L4/L5 RESOLVED.** Remove-row buttons use `api.removeRow`
  (4 locales); progressbar is indeterminate-style with
  `aria-valuetext` = records done (no misleading max; inner bar width
  still keyed to the cap — cosmetic); `api.envelopeNote` shown in the
  preview ("Exports produce the records … not the original response
  envelope").
- **New-issue scan:** post-unmount state writes from a settling parse
  are harmless (component gone, gen guard); abort during the
  synchronous `JSON.parse` segment simply takes effect at the next
  chunk check; no other behavior changed in the diff (wizard-only +
  2 locale keys ×4).

### Updated verdict: GO for Fase D completion

M1 and the same-pass Lows are fixed with correct mechanics; remaining
items are the previously noted Fase E/G scope (L4 progress semantics
cosmetic, L6 save-policy wiring in Fase E). No blockers.
