# Contributing to SheetSlicer

Thanks for helping make spreadsheets less painful!

## Ground rules

- **Privacy first:** SheetSlicer must never upload user files, phone home,
  or add analytics/telemetry. If a feature needs a network call, discuss it
  in an issue first — the default answer is no.
- **Keep it light:** prefer the standard library and existing dependencies.
  New runtime dependencies need a clear justification in the PR.
- **No backend.** SheetSlicer is a static client-side app (Vite + Svelte 5).
  Please don't add SvelteKit, a server, or a database.

## Getting started

```bash
pnpm install
pnpm dev          # dev server on http://localhost:5173
```

## Before opening a PR

```bash
pnpm check        # typecheck
pnpm test         # unit tests (Vitest)
pnpm test:e2e     # end-to-end tests (Playwright; needs a one-time
                  # `pnpm exec playwright install chromium`)
pnpm build        # production build must pass
```

- Domain logic belongs in `src/lib/` as pure functions with unit tests —
  components stay thin and presentational.
- Avoid `any` in TypeScript (the project is strict, including
  `noUncheckedIndexedAccess`).
- UI copy should be plain language for non-Excel users ("Remove duplicate
  rows", not "Deduplicate dataset").
- Update `CHANGELOG.md` under *Unreleased*.

## Reporting bugs

Use the issue templates. For CSV problems, a tiny sample file (with personal
data removed) helps enormously.
