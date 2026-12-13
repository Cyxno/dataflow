# Security

DataFlow runs entirely in your browser: there is no backend, no account
system, and your files are never uploaded anywhere. Data you open stays in
your browser's local storage (IndexedDB / localStorage) on your device.

## API connections (0.6.0)

When you explicitly fetch from an API in the API wizard, requests go
directly from your browser to that origin — there is no proxy, so that
server sees your IP address and request metadata, and may refuse browser
requests (CORS). Credentials (tokens, API keys, passwords, secret
headers) are held **only in tab memory**: they are never written to
localStorage, IndexedDB, saved connections, recipes, exports or logs,
and must be re-entered after reload. Saved connection configurations
contain no secrets by construction (validated projections; secret-shaped
query parameters are rejected at save time). Downloads are bounded
(50 MiB per response / 100 MiB total / 250k records), HTTPS-only
(loopback HTTP excepted), origin-confirmed, and POST requests are never
retried automatically. The Docker CSP allows `connect-src 'self' https:`
plus loopback literals; self-hosters can restrict this with the
`CONNECT_SRC_EXTRA` environment variable.

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub's
**Report a vulnerability** feature (the repository's *Security* tab)
instead of opening a public issue. If private reporting is unavailable,
open a public issue that describes the problem in general terms — without
exploit details or anyone's personal data — and ask for a private channel.

Please remove personal data from any sample files you share when reporting.

## What to expect

Reports are reviewed on a best-effort basis by the maintainer. Confirmed
issues are fixed in a release and credited (by handle, if you wish) in the
changelog. Because DataFlow has no server component, fixes ship as static
app updates; self-hosted instances pick them up by rebuilding or pulling
the updated container image.
