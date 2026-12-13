# ADR-0006 — Recipe integration: connection references by id only

- **Status:** Accepted (Fase B, 2026-12-13)
- **Date:** 2026-12-13

## Context

Recipes are versioned JSON (`formatVersion: 1`, steps with
`RecipeColumnRef {columnId?, label, labelNormalized, ordinal?}`),
validated strictly (unknown kinds/params = errors, future
formatVersions refused — `recipes.ts:270-342`), executed
all-or-nothing with id→label→normalized column resolution
(`recipe-engine.ts:68-96`), and freely exportable/importable as
`.recipe.json` files. Params are cloned verbatim by the validator
(`recipes.ts:315`) — there is **no strip/redact allowlist** to inherit.

## Decision

1. **Recipes may fetch from a saved API connection by reference only:**
   a future step kind (post-0.6.0-core, Fase F design) carries
   `{connectionId, sheetName?}` — never URL, headers, tokens, or query
   secrets. Recipes remain safe to export/share by construction.
2. **Validator hardening (Fase F, additive):** `validateStepParams`
   rejects credential-shaped keys anywhere in params when they appear
   in connection-step contexts (denylist: `url, href, endpoint,
   authorization, token, secret, password, apiKey, api_key, headers`
   with values), and unknown top-level recipe fields stay dropped as
   today. Existing recipes (formatVersion 1) validate identically —
   denylist applies only to the new step kind's params.
3. **Execution-time resolution:** at run time the engine resolves
   `connectionId` → saved connection (ADR-0004 store); secrets prompt
   in-memory via the wizard-less path designed in Fase F (never read
   from the recipe). Missing connection ⇒ fail-loud error, recipe
   applies nothing (existing all-or-nothing semantics preserved).
4. **No recipe-format version bump in 0.6.0:** the connection step is
   an additive kind within formatVersion 1 *only if* Fase F's design
   shows old builds fail safely on it (unknown kind = error today —
   safe). If richer shape is needed, bump to formatVersion 2 with the
   existing refuse-future-version behavior intact.

## Alternatives considered

- **Inline connection config in recipe params:** rejected — leaks via
  localStorage, JSON export, and sharing (the exact paths recipes use).
- **Recipes trigger fetch with wizard-stored secrets:** rejected —
  violates ADR-0004 memory-only model.
- **No recipe/API integration in 0.6.0:** kept as fallback if Fase F
  design overruns; core value (fetch→sheet→transform manually) stands
  alone. Decision point at Fase F gate.

## Consequences

- A recipe stays portable across machines **except** it requires the
  referenced connection to exist locally (documented in UI: missing
  connection = clear error listing the id/name needed).
- Security auditors can grep recipes for secrets with certainty of
  absence by construction + validator.

## Security impact

Closes the recipe serializer as a secret-egress path by design;
validator denylist is defense-in-depth, not the primary control
(id-only references are).

## Privacy impact

Shared recipes reveal only a connection *name/id* reference — no
endpoint, no credentials. Same posture as today's column references
(labels only).

## Test requirements

- Validator: credential-shaped params in connection steps rejected;
  legacy recipes still validate; unknown kinds still error.
- Round-trip: recipe with connection step exports/imports byte-clean
  (no secret material can exist to leak); execution fails loud when
  connection missing; succeeds with in-memory secret prompt (e2e).
- Secret-absence suite (ADR-0004) extended: exported recipe JSON
  scanned for sentinel secret.
