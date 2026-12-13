# A5 independent review — PR #3 `feat/dataflow-distribution-hardening`

- **PR:** Cyxno/sheetslicer#3 · **Head:** `0aa5dc3b57a75bd80c0b3936946ebaa6384f120b`
  · **Base:** `main@cade2f7`
- **Net diff:** 5 files, +369/−12 — `.github/workflows/ci.yml`,
  `.github/workflows/publish-ghcr.yml`, `nginx/default.conf.template`,
  `src/lib/distribution.test.ts` (new), `docs/rebrand/A5-MIGRATION-PLAN.md` (new).
- **Method:** full-diff review at head; behavioral claims verified from GitHub
  Actions logs via `gh` (no re-dispatch); local `pnpm test` (540 passed).
  Read-only except this file.

## Recommendation: GO-WITH-FOLLOWUPS

No Critical or High findings — no merge-blockers. This PR correctly implements
the A4 follow-ups: env-only shell inputs with strict pre-side-effect
validation, fail-closed tag-overwrite guard, `persist-credentials: false`,
exact tag comparison (L1), single-sourced OCI version, and the location-scoped
MIME fix. All three behavioral negative tests were verified in run logs (see
Verification). One medium finding (manifest-inspect error ambiguity makes the
overwrite guard fail open on transient registry errors) and several low test-
strength items should be addressed in a follow-up; none blocks merging, as
dispatch remains restricted to repo writers.

---

## Findings

### Critical

_None._

### High

_None._

### Medium

#### M1. Overwrite guard fails open on non-"not found" inspect errors

`.github/workflows/publish-ghcr.yml:114-123` treats *any* non-zero
`docker manifest inspect` exit as "No existing image … safe to push."
A transient GHCR/network/auth failure is indistinguishable from manifest-unknown
in this shape, so a routine new-tag publish could proceed to `docker push`
(`:139`) and silently overwrite the existing tag — precisely the accident the
guard exists to prevent (no malice required). The TOCTOU comment (`:108-113`)
honestly discloses the concurrent-dispatch race but not this error ambiguity.

Suggested follow-up: capture stderr and only proceed on a recognisable
not-found (`manifest unknown` / 404); fail closed on anything else:

```bash
if docker manifest inspect "$TARGET" >/dev/null 2>inspect.err; then …
elif grep -qiE 'manifest unknown|not found' inspect.err; then echo safe…
else echo "::error::cannot verify $TARGET absence: $(cat inspect.err)"; exit 1; fi
```

The guard's placement (after login `:101-102`, before build `:125`) and its
digest extraction are otherwise sound: `:115` falls back to "digest unknown"
on parse failure without affecting the decision, and in practice extracted
`sha256:5717b43f…89b1` for `dataflow:0.5.1` (run 49156255067 log), matching
the A3 manifest digest. For multi-arch manifest lists `--verbose`'s first
digest would be a child manifest rather than the list digest — log cosmetic only.

### Low

#### L1. `secrets.GITHUB_TOKEN` still interpolated into a `run:` shell (`publish-ghcr.yml:102`)

The one remaining secret interpolation:
`echo "${{ secrets.GITHUB_TOKEN }}" | docker login … --password-stdin`.
Risk is minimal (stdin pattern, GitHub log masking, token value is
GitHub-generated, not dispatcher-controlled; `github.actor` on the same line
is a charset-constrained username), but for consistency with the PR's own
env-only rule it should move to `env:` + `printf '%s'`. Note the new
distribution test only scans for `inputs.*`, so this line is outside its
scope by construction (`src/lib/distribution.test.ts:51`).

#### L2. `source_ref` charset is unvalidated before reaching checkout `ref:`

Validation (`publish-ghcr.yml:58-77`) constrains SHA, release tag, image
name/tag, but `SOURCE_REF` is only checked for non-emptiness-with-SHA
(`:65-67`) and then reaches `ref: ${{ inputs.source_ref || inputs.tag }}`
(`:82`). A leading-dash value is an option-injection-shaped input to the
checkout fetch. Exploitation requires a write-access dispatcher, and the
pinned-SHA verify (`:90`) still gates what gets built, so impact is confined
to the already-trusted principal. Harden cheaply: reject `source_ref`
matching `^-` or containing whitespace/control characters in the validate step.

#### L3. Validators are per-line `grep` — multiline inputs can pass the regex

`printf '%s' "$VAR" | grep -Eq '^…$'` (`:62`, `:71-76`) succeeds if *any
line* matches, so a value like `junk\n<40 lowercase hex>` passes SHA
validation. No security consequence: downstream equality
(`test "$(git rev-parse HEAD)" = "$SOURCE_SHA"`, `:90`) and Docker reference
parsing still fail closed on the full string. Worth a one-line hardening
(reject embedded newlines, or use a shell `case` glob / `wc -l` check) so the
validator alone is sound rather than relying on downstream checks.

#### L4. Test-guard strength gaps (mutation thinking)

`src/lib/distribution.test.ts` is a genuine improvement and its header
honestly states the textual-guard limitation (`:12-14`), but several guards
would not catch plausible regressions:

- **Env/with heuristic (`:47-59`)** — the main hole. A `${{ inputs.* }}`
  interpolation in a `run:` block is allowed if any of the preceding 4 lines
  contains the substring `env:` or `with:` — e.g. a comment `# env: example`
  above an `echo "${{ inputs.source_sha }}"` passes. It also only scans
  `inputs.*`: a future `${{ secrets.X }}` or `${{ vars.X }}` in `run:` is
  invisible (cf. L1). Stronger: YAML-parse and assert no `${{` inside any
  `run:` scalar, or at minimum anchor on indentation-tracked `env:`/`with:`
  blocks and fail any `run:` line containing `${{`. False-positive direction
  (long env block pushing `env:` out of the 4-line window) is the safe side.
- **Overwrite guard (`:70-77`)** — asserts step name, `docker manifest
  inspect`, `overwrite_tag`, and ordering, but not the `exit 1` refusal
  (`publish-ghcr.yml:118`) or the `OVERWRITE_TAG != "true"` condition
  (`:116`). Deleting the exit (guard becomes warning-only) keeps all asserted
  substrings. Add both assertions.
- **persist-credentials (`:86-94`)** — titled "in any workflow" but enumerates
  only publish + ci. The pre-existing rc validation workflows
  (`.github/workflows/rc-0.5.0-docker-validation.yml:28`,
  `.github/workflows/rc-docker-validation.yml:28`, both untouched by this PR)
  still check out without `persist-credentials: false` and would not be
  caught. Also, count-equality can be fooled by the flag appearing in a
  comment. Either extend the list (and fix those workflows) or retitle.
- **MIME guard (`:26-33`)** — asserts the location + `default_type` and the
  absence of `include /etc/nginx/mime.types;`, but a server-level `types {}`
  block *without* include (the stock-type-destroying shape) passes. The CI
  docker job's favicon content-type assert (`ci.yml:58`) catches that
  behaviorally, so residual risk is low; adding `not.toContain('types {')`
  would close it statically.
- **Permissions guard (`:96-102`)** — would not catch added scopes such as
  `actions: write`; only the two named denials are asserted. Acceptable
  minimal pin; noted for completeness.

Guards that *do* catch their mutations: OCI sync (`:20-24` — bumping either
side, or deleting the quoted literal, fails), SHA regex presence + ordering
(`:61-68` — weakening `{40}` or moving validation after checkout fails),
L1 compare (`:79-84` — the error string lives inside the compare block).

#### L5. OCI workflow `--label` flags are not test-guarded

Version precedence is correct (`publish-ghcr.yml:133-137` overrides the
Dockerfile literal; both derive from the checked-out `package.json`/HEAD, and
`:141` echoes labels for audit). But no test asserts the workflow passes
`--label …version=$PKG_VERSION` / `…revision=$HEAD_SHA`. Deleting them
silently falls back to the Dockerfile literal — still correct today because
the sync test forces literal == package.json — while the `revision` label
would simply vanish (provenance loss, no wrongness). Add a substring assert
next to the sync test.

### Informational (verified sound / intended)

- **Injection surface now clean for inputs:** all six inputs are env-mapped
  (`publish-ghcr.yml:46-52`); grep of both workflows shows remaining
  `${{ }}` only in env/with contexts plus L1's line. Behavioral proof: run
  49156207177 dispatched `source_sha=$(echo pwned)` and the log shows it
  echoed *literally* as the rejected value — treated as data, not executed.
- **Validation regexes:** SHA `^[0-9a-f]{40}$` (`:62`) strict (uppercase
  rejected — run 49156165402 verified); image_tag `^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$`
  (`:75`) is exactly Docker's tag grammar; image_name (`:73`) pins
  `ghcr.io/<owner>/<package>` lowercase two-segment (GHCR-correct shape);
  release tag (`:71`) is a sane semver-ish `v?X.Y.Z[prerelease]` allowing
  `v0.5.0-rc.1`. `overwrite_tag` is a typed boolean input (`:36-40`) compared
  strictly (`:68`, `:116`).
- **Fail-closed ordering:** validation is the first step (`:58`), before
  checkout (`:79`), login, build, push. `source_ref` without `source_sha`
  and `overwrite_tag=true` without `source_sha` are now explicit errors
  (`:65-70`) — closing the A4 L1 ambiguity by rejection rather than by
  describe-gating a branch build.
- **L1 tag compare correct:** `DESCRIBE` captured and string-compared to
  `RELEASE_TAG` with a clear error (`:93-98`). A `v`-prefix mismatch
  (input `0.5.0` vs actual `v0.5.0`) fails closed with the actual tag named
  in the log — acceptable canonicalisation pressure; default is `v0.5.0`.
  Multiple tags on HEAD may make `git describe` pick another tag and fail —
  also fail-closed.
- **Overwrite path honesty:** TOCTOU comment (`:108-113`) plainly states the
  check-then-push race, mitigations, and the GHCR immutable-tag option.
  `overwrite_tag=true` requires a pinned SHA (`:68-70`) and logs loudly with
  existing digest + SHA (`:120`). Run 49156255067 verified end-to-end:
  guard fired on `ghcr.io/cyxno/dataflow:0.5.1`, digest
  `sha256:5717b43f…89b1` logged (= A3 digest, so registry unchanged),
  Build step `skipped`.
- **Credentials:** `persist-credentials: false` in publish (`:83`) and both
  ci jobs (diff `ci.yml` +2/+2). `.dockerignore` excludes `.git` and
  `.github`, so even the Dockerfile build stage's `COPY . .` cannot ingest
  credentials, and the runtime stage copies only `dist` — credentials cannot
  reach the runtime image. Token remains `contents: read` + `packages: write`.
- **MIME fix sound:** exact-match `location = /manifest.webmanifest` with
  `default_type application/manifest+json;` (`nginx/default.conf.template:12-15`)
  overrides only the unknown extension; no `types{}` block, so stock
  `mime.types` (included by the base image's main config) is untouched — the
  failure mode of run 49155615022 is structurally avoided. The location
  defines no `add_header`, so server-level security headers inherit intact
  (same pattern as `/healthz` at `:34-38`); SPA fallback in `location /`
  (`:63-65`) is unaffected; missing manifest now 404s instead of serving
  `index.html`. CI asserts both manifest and favicon content types
  (`ci.yml:57-58`) and run 49155875303 is green.
- **OCI precedence:** workflow `--label` (buildkit) overrides Dockerfile
  `LABEL` for `version`; `revision` exists only via workflow. Local/compose
  builds without flags use the literal `0.5.1` (`Dockerfile:32`), test-pinned
  to `package.json:3`. `node -p require('./package.json')` (`:133`) reads
  JSON only — no script execution from the checked-out tree at that point.
- **Scope hygiene:** 5 files only; no product-code changes outside the new
  test file; `package.json`/`pnpm-lock.yaml`/`Dockerfile` byte-identical to
  base (verified `git diff --quiet`); secret-pattern scan over added lines
  clean. Default `image_name` change `sheetslicer-web` → `cyxno/dataflow`
  (`:25-27`) is the intended canonical-package migration documented in
  `A5-MIGRATION-PLAN.md`.

## Verification

- `gh run view 49155875303`: CI **success** on head `0aa5dc3` (jobs
  build-and-test ✓, docker ✓ incl. new MIME header asserts).
- `gh run view 49156165402 --log-failed`: `##[error]source_sha must be
  exactly 40 lowercase hex characters (got: ABCDEF…)` — uppercase rejected
  at validation, before checkout.
- `gh run view 49156207177 --log-failed`: same error with literal got-value
  `$(echo pwned)` — metachar payload inert (env passthrough proven).
- `gh run view 49156255067 --log-failed` + jobs JSON: guard error naming
  `ghcr.io/cyxno/dataflow:0.5.1` and digest `sha256:5717b43f…89b1`
  (matches A3 published digest); steps show Validate ✓ → Checkout ✓ →
  Verify ✓ → Login ✓ → guard **failure** → Build **skipped**.
- Local: `pnpm test` → 540 passed / 33 files (distribution guards included),
  tree left clean.
- Static greps: all `${{` occurrences in both workflows enumerated; rc
  workflows' checkout lines checked; diff secret-scan clean.

## Suggested follow-ups (post-merge)

1. M1: distinguish manifest-unknown from other inspect errors; fail closed.
2. L2+L3: reject dash-leading/whitespace `source_ref`; reject embedded
   newlines in validated inputs.
3. L1: move `GITHUB_TOKEN` to `env:` in the login step.
4. L4: strengthen distribution tests — YAML-aware run-block scan (incl.
   `secrets.*`), assert guard `exit 1`/condition, extend or retitle the
   persist-credentials enumeration (fix rc workflows if extended), assert no
   server-level `types {`.
5. L5: assert workflow OCI `--label` flags in the sync test.

---

## Re-verification — fix commit `254efb5` (on top of reviewed `0aa5dc3`)

Scope: the single fix commit (4 files, +34/−11). CI run 49156612452 green on
head `254efb5` (verified via `gh`); local `pnpm test` 540/540 passed.

### Medium M1 — RESOLVED

Guard restructured (`publish-ghcr.yml`, "Refuse to overwrite" step):
`INSPECT_OUT=$(docker manifest inspect "$TARGET" 2>&1) && INSPECT_CODE=0 ||
INSPECT_CODE=$?`, then exists / recognisable-404-proceeds / else
`::error::… refusing to publish (fail-closed)` + `exit 1`. Bash analysis
under `set -euo pipefail`:

- The `A && B=0 || B=$?` idiom is correct: B is a plain assignment (cannot
  fail), so `$?` in the `||` branch is docker's exit status; the whole list
  is exempt from `set -e`, and the capture no longer aborts the step.
- No remaining fail-open path for transient errors: network/auth/registry
  failures exit non-zero without matching the not-found pattern and hit the
  `exit 1` branch. The `elif` condition is `set -e`-exempt and `pipefail`
  does not distort the grep result.
- Residual **Low**: the not-found pattern `'manifest unknown|not found|404'`
  includes a bare `404`, which would also match if the error text happens to
  contain that substring for another reason — e.g. a transient error quoting
  a URL whose tag contains `404` (`image_tag=1.404.0`). Exploitation needs a
  transient failure *and* such a tag *and* a pre-existing tag. Tighten by
  dropping bare `404` (docker's canonical texts are "manifest unknown" /
  "not found") or anchoring it (e.g. `status code 404`). Related operational
  note (safe direction): if GHCR's error for a *nonexistent package* is
  `denied` rather than manifest-unknown, a first-ever publish to a new
  package name now fails closed until the package exists — `overwrite_tag=true`
  does not bypass this branch. Worth one confirming dispatch next time a new
  package is created; not a safety issue.

### Login env change — RESOLVED (was L1)

Token and actor move to step `env:` (`GHCR_TOKEN`, `GHCR_ACTOR`) with
`printf '%s' "$GHCR_TOKEN" | docker login … --password-stdin`. No `${{ }}`
remains in any `run:` of the publish workflow; printf without newline is
correct for `--password-stdin` (EOF-terminated).

### Test strengthening — substantially resolved, minor residuals

- Interpolation scan now covers `secrets.*` as well as `inputs.*`, with an
  env-mapping line pattern (`GHCR_TOKEN: ${{ … }}` passes legitimately).
  The ±4-line `env:`/`with:` context heuristic I flagged remains — a comment
  containing `env:` above a `run:` interpolation can still pass — so this is
  improved, not proof. Residual **Low**.
- Overwrite-guard test now asserts `INSPECT_CODE`, `manifest unknown`,
  `refusing to publish (fail-closed)`, `Refusing to overwrite`. Deleting the
  fail-closed branch is caught. Residual **Low**: the added `exit 1` assert
  is file-wide and pre-satisfied by other steps (`fail()` at `:61`, verify at
  `:96`), so deleting *only* the guard's `exit 1` would still pass.
- Persist-credentials test enumerates every `.yml` in
  `.github/workflows/` via `readdirSync` (dropping the >0-checkouts
  requirement correctly), and both rc-* validation workflows now carry
  `persist-credentials: false`. Their steps contain no post-checkout
  `git push/fetch/pull/ls-remote` (grep-verified), so no credential need is
  broken. Residual nit: count-equality can be spoofed by the flag in a
  comment, and a future `actions/checkout@v5` would evade the `@v4` regex.

### No new issues introduced

Diff is confined to the guard step, login step, the two rc `with:` blocks,
and the test file. The rc workflows are manual-dispatch validation workflows
not exercised by PR CI, but the change there is a single additive `with:` key.
Guard digest extraction unchanged.

### Updated verdict: GO

M1 and the login-env (L1) findings are resolved; credentials now cover all
workflows. Remaining items are Low/Informational test-strength residuals and
the loose bare-`404` pattern — appropriate as optional follow-ups, none
blocking merge. Prior follow-ups not in this commit's scope (L2 source_ref
charset, L3 multiline validators, L5 OCI-flag asserts, server-level `types {`
assert) remain open as Low items from the original list and do not affect
this verdict.

---

## Final pre-merge confirmation (A6 Fase B)

Definitive-state check at head `254efb5340137d99fa51e2182c76c1e07cb03e4e`
(re-verification state, unchanged). PR #3 OPEN, mergeable.

1. **Head & scope unchanged.** `git log cade2f7..HEAD` ends at `254efb5`
   (the re-verified fix commit); net diff is exactly the reviewed 7 files:
   workflows ×4 (`ci.yml`, `publish-ghcr.yml`, both `rc-*-validation.yml`),
   `nginx/default.conf.template`, `src/lib/distribution.test.ts` (new),
   `docs/rebrand/A5-MIGRATION-PLAN.md` (new) — 393 insertions, 13 deletions.
   No new files or commits beyond the re-verified state.
2. **Residual Lows — disposition for release:**
   - **(a) Bare `404` alternative** in the overwrite-guard grep
     (`publish-ghcr.yml:127`): **Low, acceptable follow-up, not blocking.**
     Exploiting it requires a write-access dispatcher, an `image_tag`
     containing `404`, a pre-existing tag, *and* a transient inspect error
     quoting that tag — a conjunction confined to the already-trusted
     principal; tighten post-merge by dropping bare `404`.
   - **(b) `source_ref` charset / multiline-input validation gaps**
     (`publish-ghcr.yml:65-66,82`; resolve at `:77` echo): **Low, follow-up,
     not blocking.** A dash-leading `source_ref` reaches only the checkout
     fetch of a writer who can already publish any SHA-pinned commit, and
     the `HEAD == source_sha` verify still gates built content; multiline
     values that slip the per-line regexes fail closed at that equality
     test / Docker reference parsing.
3. **No new Critical/High in final state.** Re-scanned final
   `publish-ghcr.yml` + `ci.yml`: every `${{ }}` is in `env:` (`:47-52,103-104`)
   or checkout `with:` (`:82`) — none in any `run:` shell; guard logic as
   re-verified (`INSPECT_CODE` idiom `:119`, fail-closed `:130`);
   `persist-credentials: false` present at every checkout (ci ×2, publish ×1,
   rc ×1 each).
4. **CI/behavioral evidence still valid.** Run 49156612452 (CI) concluded
   **success** on this exact head SHA (re-confirmed via `gh` at A6).
   Behavioral dispatch runs 49156165402 / 49156207177 / 49156255067 remain
   valid for the validation paths and pre-fix guard behavior (step semantics
   unchanged); the fail-closed restructure itself rests on the static bash
   review + CI textual guards above — the one open operational check remains
   GHCR's error text for a brand-new package name (fails closed if `denied`;
   safe direction, confirm on next new-package publish).

### Verdict: GO FOR MERGE (A6)

No Critical/High findings; both residual Lows are confined by the
trusted-dispatcher (write-access) boundary and are tracked-style follow-ups.
Merge PR #3 as-is.
