# Security Policy

## Reporting a vulnerability

Please do not open a public issue for security reports. Email
**info@tdvorak.dev** with a description and reproduction steps. You will get a
response within a few days.

## Scope notes

Cal is designed to be self-hosted behind your own reverse proxy. The product
is being narrowed to calendar scope, but legacy modules still exist in the
backend during the migration window. Hidden UI does not mean the underlying
API surface is gone; deployments should be treated as carrying the full
current attack surface until the legacy removal milestones in `ROADMAP.md` are
complete.

Notable decisions:

- Passwords are bcrypt-hashed; sessions are HttpOnly cookies (`SESSION_SECURE`
  should be `true` when served over HTTPS).
- Auth rate limiting uses the direct client IP unless the peer is in
  `TRUSTED_PROXIES` (loopback by default). Set that variable explicitly when
  the reverse proxy runs in another container or host; do not trust broad
  network ranges.
- Mail/CalDAV credentials are encrypted at rest with AES-256-GCM while the
  legacy mail module and calendar sync credentials remain supported.
- Feed, webhook and unfurl URLs are SSRF-guarded (private ranges rejected).
- Public board, people, and file share links are unguessable tokens; treat
  them as capability URLs.
- The `/api/intake`, `/api/widget/today` and `/api/mcp` endpoints are
  token-gated. Rotate tokens in Settings.
- ICS export and the widget expose your agenda to anyone holding the token -
  rotate it if a link leaks.
- JSON/zip account exports contain private calendar content and may contain
  share/API capability tokens. Store them like database backups. Mail account
  passwords and encrypted mail password ciphertext are not exported.
- Legacy GitHub, mail, time, shopping, file, link, and board endpoints should
  be considered active until their explicit removal lands. Do not expose a
  legacy token or share link you would not expose for the core calendar.
