# Security Policy

## Reporting a vulnerability

Please do not open a public issue for security reports. Email
**info@tdvorak.dev** with a description and reproduction steps. You will get a
response within a few days.

## Scope notes

Cal is designed to be self-hosted behind your own reverse proxy. Notable
decisions:

- Passwords are bcrypt-hashed; sessions are HttpOnly cookies (`SESSION_SECURE`
  should be `true` when served over HTTPS).
- CalDAV credentials are encrypted at rest with AES-256-GCM.
- Uploads are private to their owner. Types a browser could run as a page are
  served as downloads.
- The calendar subscribe link (`/api/feed.ics?token=`) exposes your agenda to
  anyone holding it — rotate it in Settings if it leaks.
