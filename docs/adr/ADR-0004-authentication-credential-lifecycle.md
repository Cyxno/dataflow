# ADR-0004 — Authentication presets and memory-only credential lifecycle

- **Status:** Accepted (Fase B, 2026-12-13)
- **Date:** 2026-12-13

## Context

No secret handling exists in the codebase (no `type="password"` input,
no secure storage). All persistence is plaintext: localStorage profile
stores (`JSON.stringify`, silent quota catch) and IndexedDB workbook
records (which spread sheet `source` verbatim). Recipes are plain JSON
end-to-end: `serializeRecipe` stringifies the whole object
(`recipes.ts:453-455`), storage is plaintext (`:378`), and
`validateRecipe` clones params verbatim without stripping unknown keys
(`:315`). Audit conclusion: **there is no safe place to persist a
secret in this architecture** — any persisted secret would inherit
plaintext-at-rest plus export/share leakage paths.

## Decision — the strict secret model

1. **Secrets exist only in memory** (wizard/component `$state`):
   - Never written to IndexedDB, localStorage, or sessionStorage.
   - Never included in saved connection configs, recipes, sheet
     provenance, exports, logs, warnings, or error messages.
   - Cleared when the wizard closes, on cancel, on completion, and on
     navigation away (component unmount).
2. **Auth presets:** `none` · Bearer (`Authorization: Bearer <secret>`) ·
   API key (header name configurable, default `X-API-Key`, secret value) ·
   Basic (username savable, password secret) · custom header rows.
   Each custom header row carries `valueKind: 'literal' | 'secret'`:
   literal values (e.g. `Accept-Language`) may persist in the saved
   connection; secret values never persist (name + kind only).
3. **Saved connections** (`sheetslicer-api-connections-v1`, new key —
   never reuse a frozen one) store non-secret configuration only:
   name, URL (validated per the query policy below), method, header
   names+kinds, literal header values, pagination config,
   root/flatten options, timeout, caps overrides within ADR-0007
   ceilings, `createdAt/updatedAt`, `version: 1`. Load via sanitizers
   in the import-profiles idiom (field coercion, unknown future
   `version` refused).
   **Saved-URL query policy (mechanism):** query parameters are
   allowed at fetch time (ephemeral wizard input), but at save time
   the validator **rejects** the URL when any parameter name matches
   the secret-shaped pattern (case-insensitive substring:
   `key|token|secret|auth|password|passwd|credential|signature|sig`)
   with a clear localized error — it never silently strips, so users
   learn to use header auth instead. URL fragments are always stripped
   before save (fragments are never sent to servers). Benign params
   (e.g. `page_size`) persist as ordinary configuration. This is the
   enforcement point behind the "no secret query params" promise;
   save-validation unit tests are mandatory (ADR-0004 test list).
4. **Session-loss behavior (explicit):** browser refresh, tab close,
   or wizard close discards all secrets. Reopening a saved connection
   shows empty secret fields (password inputs with "re-enter to
   fetch" hint); refresh (ADR-0005) prompts for secrets again.
   No "remember credentials" option exists in 0.6.0 — this is a
   deliberate product limitation, communicated in UI copy.
5. **Redaction choke point:** `redactSecrets(text, secrets)` (ADR-0003
   pure layer) runs on every error/log/warning string leaving the API
   module; HTTP error bodies are excerpted (≤500 chars) **after**
   redaction. Auth values are never interpolated into i18n strings.
6. **OAuth 2.0 full flow: deferred, not attempted in 0.6.0.**
   Rationale: redirect-based flows need registered redirect URIs —
   impossible to guarantee across arbitrary self-hosted origins
   (LAN IPs, ports); token endpoints commonly reject browser CORS;
   refresh-token storage would violate this ADR's secret model.
   Supported path: user obtains a token out-of-band and pastes it as
   a Bearer/API-key secret. Documented in user docs.
7. **Cookies:** `credentials: 'omit'` always (ADR-0003). No cookie-based
   auth in 0.6.0.

## Alternatives considered

- **Persist secrets in localStorage "with warning":** rejected —
  plaintext at rest, readable by any same-origin script (XSS-adjacent
  via future bugs), copied into backups/exports by accident; the
  warning does not change the mechanics.
- **WebCrypto-encrypted-at-rest with passphrase:** rejected for 0.6.0 —
  new crypto surface + key management UX to design/review; may be
  revisited as an opt-in later (would be its own ADR).
- **SessionStorage for secrets:** rejected — survives reload (violates
  the clear-on-close model) while adding no security over memory-only;
  tab duplication also copies it.
- **Query-parameter keys (`?api_key=`):** rejected — URLs persist in
  configs/provenance/history; leaks by construction.

## Consequences

- Every fetch session starts secret-free UX: paste/select per wizard
  visit. Saved connections make this a 10-second re-entry, not a
  reconfiguration.
- Refresh (ADR-0005) always re-enters secrets — by design.
- Recipe integration (ADR-0006) may reference connections by id; the
  referenced connection's secrets still resolve only in memory at
  run/fetch time, never inside recipe JSON.

## Security impact

Smallest possible secret surface: one in-memory string per secret
field, one choke point for header assembly, redaction on all egress
strings, and absence-assertion tests (below) as permanent guards.

## Privacy impact

Users' credentials never touch DataFlow-controlled storage and never
leave the device except as headers to the user-confirmed API origin —
consistent with the reconciled privacy copy (ADR-0002 §6).

## Test requirements (mandatory acceptance criteria for Fase E)

- Secret-absence tests: after a full fetch+import+reload cycle with a
  sentinel secret, assert the sentinel appears in **no** localStorage
  key, **no** IndexedDB record (enumerate DB `sheetslicer` + keys),
  **no** saved-connection JSON, **no** exported file bytes (XLSX/JSON/
  CSV), and **no** captured error/warning strings.
- Redaction unit tests: sentinel-bearing bodies/URLs/messages are
  scrubbed; partial overlaps (secret as substring) handled.
- Lifecycle tests: wizard close/cancel clears secret state (component
  state inspection via e2e: reopen wizard → fields empty; saved
  connection reload → secret fields empty, literal headers retained).
- Validation tests: userinfo URLs rejected; save-time query policy
  (secret-shaped param names rejected with error, benign params saved,
  fragment stripped); header names validated
  (token charset, no CRLF), Basic credentials base64'd only in memory.
