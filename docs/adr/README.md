# DataFlow Architecture Decision Records (ADR)

Ratified in Fase B (2026-12-13) from the Fase A audit
(`docs/audit-0.6.0-AUDIT.md`). Status of all records below: **Accepted**.
The earlier consolidated sketch in
`docs/roadmap/0.6.0-API-DATA-SOURCES.md` is design input; these ADRs are
the normative decisions where they differ.

| ADR | Title | Core decision |
|---|---|---|
| [0001](ADR-0001-api-provenance-json-compat.md) | API provenance & JSON compatibility | Keep `format:'json'`; flat additive provenance (`apiOrigin`, `apiFetchedAt`, `apiConnectionId`, `apiGridHash`); no schema bump |
| [0002](ADR-0002-csp-external-connections.md) | CSP policy for external connections | `connect-src 'self' https:` + literal loopback carve-outs, envsubst override hook, HTTPS-only app policy, origin confirmation |
| [0003](ADR-0003-fetch-architecture-request-lifecycle.md) | Fetch architecture & request lifecycle | New `src/lib/api/`; pure planner + injectable fetch shell; main-thread first, worker deferred with measured trigger |
| [0004](ADR-0004-authentication-credential-lifecycle.md) | Authentication & credential lifecycle | Secrets memory-only, by construction unreachable by persistence/exports/recipes; OAuth flow deferred |
| [0005](ADR-0005-api-wizard-import-integrity.md) | API wizard, import integrity & refresh | Dedicated `ApiWizard`; atomic preview-then-apply; refresh with diff preview + edited-since-import guard; never silent overwrite |
| [0006](ADR-0006-recipe-integration-safe-references.md) | Recipe integration | Recipes reference connections **by id only**; validator denylist for credential-shaped params |
| [0007](ADR-0007-resource-limits-backpressure.md) | Resource limits & backpressure | 50 MiB/response, 100 MiB total, 250k records, 100 pages (configurable ≤500), 30 s timeout, concurrency 1, bounded 429 retry |

## Dependency graph

```mermaid
flowchart TD
  A2[ADR-0002 CSP] --> A3[ADR-0003 Fetch]
  A3 --> A4[ADR-0004 Auth]
  A3 --> A7[ADR-0007 Limits]
  A1[ADR-0001 Provenance] --> A5[ADR-0005 Wizard/Refresh]
  A4 --> A5
  A7 --> A5
  A5 --> A6[ADR-0006 Recipes]
  A1 --> A6
```

Reading order for implementers: 0002 → 0003 → 0007 → 0001 → 0004 →
0005 → 0006. Fase mapping: C implements 0001+0003+0007 foundations;
D implements 0002+0003+0005 (GET path); E implements 0004 (+POST);
F implements 0005-refresh + 0006; G/H harden and release.

## Cross-cutting invariants (all ADRs)

- No backend/proxy introduced; no existing storage identifier changes.
- No secret is ever serializable into persistence, recipes, provenance,
  exports or logs (tests must prove absence, not just non-use reveals).
- No silent overwrite of user sheets; every mutation is previewed and
  one-undo-step reversible.
- Every visible string: `api.*` i18n namespace, exact EN/NL/DE/FR parity.
