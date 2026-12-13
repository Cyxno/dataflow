# Security

DataFlow runs entirely in your browser: there is no backend, no account
system, and your files are never uploaded anywhere. Data you open stays in
your browser's local storage (IndexedDB / localStorage) on your device.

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
