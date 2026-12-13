# ADR-0001 — API provenance on the existing JSON model

- **Status:** Accepted (Fase B, 2026-12-13)
- **Date:** 2026-12-13
- **Deciders:** Lead Architect (Fase A audit `docs/audit-0.6.0-AUDIT.md` §3/§7)
- **Supersedes:** §8 (persistence) of `docs/roadmap/0.6.0-API-DATA-SOURCES.md` where conflicting

## Context

API responses in 0.6.0 are JSON. DataFlow's JSON import already produces
`ImportSheetResult {name, labels, dataRows: string[][], columnSources?,
columnTypes?, source?}` (`src/lib/formats/types.ts:133-160`) and attaches
`SheetSourceMetadata` (`src/lib/types.ts:28-58`) whose `format` field is a
**closed union** `'csv'|'tsv'|'xlsx'|'json'|'xml'|'ods'` (`types.ts:11`).
Storage sanitization drops the *entire* metadata when `format` is not
allowlisted (`src/lib/storage.ts:88,99-101`), field-by-field tolerant
coercion otherwise (`:96-138`). Exporters branch on `source.format`
(JSON: `null` preservation + unflatten reconstruction,
`json-adapter.ts:597-714`).

Constraints from the audit: the `string[][]` grid rejects non-string cells
at storage (`isRows`, `storage.ts:84-86`); `copySheetSource` shallow-copies
source (only `namespaces` deep-copied, `storage.ts:141-147`); the numeric
sanitizer covers only three keys (`storage.ts:128-134`); `str()` drops
empty strings (`:105`).

## Decision

1. **API sheets keep `format: 'json'`.** No new `FormatId` member. The
   payload *is* JSON; JSON export round-trip (unflatten via
   `Column.sourcePath`, `kind:'json'` cell re-parse, `null` preservation)
   must work for API sheets exactly as for JSON files.
2. **API provenance is flat, additive, optional fields** on
   `SheetSourceMetadata`: `apiOrigin?: string` (scheme+host+port only —
   never path/query), `apiFetchedAt?: number` (epoch ms),
   `apiConnectionId?: string` (reference to a saved connection, never its
   config or secrets), `apiGridHash?: string` (refresh edit-detection, ADR-0005;
   domain: FNV-1a 32-bit over the canonical string
   `labels.join('\u001f') + '\u001e' + rows.map(r => r.join('\u001f')).join('\u001e')`,
   stored as 8-char lowercase hex — exact algorithm pinned by Fase C tests).
   No nested objects (shallow-copy trap), no URLs with query strings.
3. **Whitelist extension:** `sanitizeSheetSource` gains entries for the
   four fields (`apiOrigin` via `str()`; `apiFetchedAt` needs the numeric
   sanitizer extended or a dedicated branch; `apiGridHash` via `str()`).
   Unknown/absent fields degrade to "no provenance" — never fatal, never
   a schema-version bump. Stored record stays v2; DB stays v1.
4. **Reuse JSON fields as-is:** `rootPath`, `flattenSeparator`,
   `arrayHandling`, `nullsPresent`, `primitiveArray` are populated by the
   API import exactly as the JSON file importer populates them.
5. **`columnTypes` hints from JSON value types:** the API layer may add
   hints (`number`/`boolean`/`text`) when all non-null values in a column
   share a JSON type (precedent: ODS hints, `types.ts:144-150`). Mixed
   types → `undefined` (heuristic). This repairs the known JSON-path
   weakness (no hints today → `detectType` guesses).

## Alternatives considered

- **New `FormatId 'api'`:** rejected — touches the closed union, the
  storage allowlist, the `ExportOptions` union and detection semantics
  for no functional gain; detect/registry are file-shaped
  (`FormatFileInput.fileName/bytes` required).
- **Nested `api: {...}` object:** rejected — shallow copy in
  `copySheetSource` would alias mutable state into persisted records.
- **Full request URL in provenance:** rejected — query strings can carry
  secrets (even though 0.6.0 doesn't support key-in-query, URLs are
  user-typed and may contain tokens); origin-only is sufficient for
  display/refresh targeting together with the saved connection config.

## Consequences

- API sheets export to JSON with nulls and nested reconstruction for free;
  CSV/XLSX exports behave as for JSON files (envelope not reconstructed —
  pre-existing documented caveat, unchanged).
- Reload safety: new fields round-trip through the tolerant sanitizer;
  older builds reading newer records ignore unknown fields (they only
  drop metadata for unknown *formats*, and format stays `'json'`).
- Refresh (ADR-0005) can locate its connection by `apiConnectionId` and
  detect user edits via `apiGridHash` without storing any secret.

## Security impact

Provenance is persisted in IndexedDB inside the workbook record, so it
must never contain secrets, full URLs, header values or response bodies.
Origin + timestamp + connection id + hash are the complete allowance.

## Privacy impact

Provenance stays on-device (IndexedDB), same as existing source metadata.
The origin string is visible metadata about the user's own API usage —
acceptable, and required for trustworthy refresh UX.

## Test requirements (Fase C)

- Sanitizer round-trip: fields survive save/load; malformed values drop
  field-wise, sheet still loads; `format:'json'` + api fields validate.
- Storage-compat: existing frozen identifiers untouched; a workbook with
  API provenance loads in the unchanged v1/v2 schema.
- Export: API sheet → JSON export reconstructs nested records + nulls;
  → XLSX/CSV behaves like a JSON-file sheet.
