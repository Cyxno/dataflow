# ADR-0002 — CSP policy for browser-to-API connections

- **Status:** Accepted (Fase B, 2026-12-13)
- **Date:** 2026-12-13
- **Deciders:** Lead Architect + Security review (Fase A audit §3/§7, A4-AUDIT)

## Context

The Docker nginx template sends
`Content-Security-Policy: …; connect-src 'self'` in three places
(server `default.conf.template:31`, `/assets/` `:47`, `/index.html` `:58`;
repetition is required by nginx `add_header` inheritance). Dev/preview
(`vite.config.ts`) sends **no CSP**, so cross-origin fetch works in
development and fails silently in production. The template is already
envsubst-processed by the nginx Docker entrypoint (only `${PORT}` today).

Browser-enforced restrictions DataFlow cannot change: CORS (target
server opt-in), mixed-content blocking, Private Network Access
preflights, redirect limits, forbidden headers, cookie rules.
App-enforced restrictions DataFlow must add itself: URL scheme policy,
size/time limits, origin confirmation, credential hygiene (ADR-0004).

## Decision

1. **`connect-src` becomes, verbatim in all three header copies:**
   `connect-src 'self' https: http://localhost:* http://127.0.0.1:* http://[::1]:*`
   This exact string is the single canonical default (also quoted in
   the roadmap banner and pinned by distribution tests). Scheme-scoped
   (`https:`), not `*`/wildcard-host, no `ws:`/`wss:`/`data:`/`blob:`.
   The three loopback literals exist solely for the §3 exception.
   Rationale: user-configured APIs cannot be enumerated statically;
   scheme-scoping keeps the policy to encrypted endpoints while
   remaining origin-agnostic. The residual exposure (page scripts may
   call any HTTPS host) is accepted because the page's own scripts are
   already trusted with full data access — CSP here protects against
   *injected* third-party code, of which the self-contained SPA has
   none by construction (no third-party scripts, strict
   `script-src 'self'` unchanged).
2. **Env override for self-hosters:** the header templates the tail as
   `${CONNECT_SRC_EXTRA}` with Dockerfile
   `ENV CONNECT_SRC_EXTRA="https: http://localhost:* http://127.0.0.1:* http://[::1]:*"`
   (the §1 default, mirroring `${PORT}`). Operators may set it to `""`
   (strict `'self'` only), a single `https://api.example.com`, or keep
   the default. Documented in the deployment docs; distribution tests
   pin both the template and the ENV default string verbatim.
3. **HTTPS-only at the application layer** (defense in depth beyond CSP):
   - `https://` required for all API endpoints.
   - Loopback exception: `http://localhost`, `http://127.0.0.1`,
     `http://[::1]` (any port) allowed **with a visible warning**
     (development APIs) — encoded in the §1 CSP default verbatim.
     The carve-out is explicit and narrow (host literals only, no
     ranges, no private-network ranges).
   - **Private/LAN IPs over HTTPS** (e.g. `https://192.168.1.50:8443`)
     are allowed after origin confirmation (homelab APIs are a primary
     use case). **LAN-over-HTTP is rejected in 0.6.0** (documented
     limitation; revisit only with explicit per-connection opt-in).
   - Non-http(s) schemes rejected; URL credentials (`user:pass@host`)
     rejected at validation (Basic auth is a header preset, ADR-0004).
4. **Origin confirmation:** before the first request to an origin not
   yet confirmed *for this connection*, the wizard shows
   scheme+host+port, method, and header **names**, and states that
   requests (including any secrets) go directly from the browser to
   that server. Confirmation is remembered per saved connection
   (origin string in non-secret config). Origin changes are handled
   fail-closed, never re-prompted mid-flight: edited URL ⇒ new
   confirmation before fetch; redirect/next-link origin change ⇒
   abort per §5.
5. **Redirects & pagination hops (abort on origin change):**
   - *HTTP redirects:* follow fetch defaults (≤20), but check
     `response.url`'s origin **immediately on headers, before reading
     any body bytes**; if it differs from the confirmed origin, abort
     (body unread, nothing imported). (Fetch already strips
     `Authorization` on cross-origin redirects; our check is the
     second line and the reason mismatches never reach provenance.)
   - *Pagination next-link hops* (Link header / body next URL,
     ADR-0003): the executor compares the next URL's origin against
     the confirmed origin **before following it**; any change aborts
     the whole fetch with the localized `origin-changed` error.
     Re-confirmation happens only by restarting the fetch from the
     wizard with the new origin shown — never silently mid-pagination.
   - The requested (not final) origin is what provenance records.
6. **Privacy communication (required copy changes, 4 locales):**
   `app.filesStay`, `home.privacy`, `home.heroSub` are reconciled to:
   DataFlow itself never sends data anywhere; requests go directly
   from the user's browser to APIs the user configures. The wizard
   repeats this at confirmation time. No feature may silently widen
   this (no telemetry, no update checks, no external fonts).
7. **Scope guardrails:** no `ws:`/`wss:` (no WebSocket API in 0.6.0),
   no `data:`/`blob:` additions, `script-src`/`style-src`/`img-src`/
   `font-src`/`default-src` unchanged. Worker scripts (if ever added)
   need `worker-src 'self'` — not in 0.6.0 (ADR-0003).

## Alternatives considered

- **Keep `'self'` + same-origin proxy path:** rejected for 0.6.0 — a
  proxy is a backend (trust-model change, separate decision, Fase A §4).
- **Static per-deployment allowlist only (no `https:`):** rejected as
  the *default* — the hosted/Docker image cannot know users' APIs;
  kept available via `CONNECT_SRC_EXTRA` for operators who want it.
- **Wildcard `*` / `http:` inclusion:** rejected — unencrypted or
  any-scheme exfiltration surface with no functional need.
- **Meta-tag CSP:** impossible — meta policies only intersect with
  header policies; `'self'` header would still win.

## Consequences

- Docker production gains working cross-origin HTTPS fetch; dev and
  Docker behavior converge (both governed by CORS/mixed-content/PNA
  from the target side). E2E remains CSP-free — deployment behavior is
  pinned by distribution tests + Docker smoke header asserts instead.
- Self-hosters who want the old strictness set
  `CONNECT_SRC_EXTRA=""` (or their origins) — documented.
- The loopback carve-outs are literal hosts; no LAN range is opened.

## Security impact

Browser-enforced: CSP scheme restriction, CORS, mixed-content, PNA,
redirect caps, forbidden headers. App-enforced: scheme/host policy,
confirmations, caps (ADR-0007), secret handling (ADR-0004).
Residual: any HTTPS host is *reachable* by page scripts — accepted
under the trusted-local-code assumption above; revisit if third-party
scripts are ever introduced (they must not be).

## Privacy impact

The "files never leave your device" promise is narrowed honestly:
DataFlow-the-product still sends nothing anywhere; user-configured
API requests leave the device by the user's explicit action, to the
confirmed origin only. Copy updates are part of Fase D acceptance.

## Test requirements

- Distribution tests: all three CSP copies identical `connect-src`
  value; `${CONNECT_SRC_EXTRA}` present in template + Dockerfile ENV
  default pinned.
- Docker smoke: `curl -I` asserts the verbatim §1 `connect-src` value
  on `/`, `/assets/*`, `/index.html` responses; plus an
  `CONNECT_SRC_EXTRA=""` variant asserting strict `'self'`-only.
- Unit: URL policy validator (scheme/host classes incl. loopback,
  userinfo rejection, private-IP-over-http rejection).
- E2E (dev): origin-confirmation flow; redirect-to-other-origin abort.
