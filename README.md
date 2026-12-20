<p align="center">
  <img src="./logo.svg" alt="Cal" width="120">
</p>

<h1 align="center">Cal</h1>

<p align="center">
  A self-hosted personal calendar for planning time.<br>
  Events, dated tasks, day notes, people dates, reminders, and open calendar sync - on your own hardware.
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> •
  <a href="#screenshots">Screenshots</a> •
  <a href="#what-cal-is">What Cal is</a> •
  <a href="ROADMAP.md">Roadmap</a> •
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <a href="https://github.com/Dvorinka/cal/actions/workflows/ci.yml"><img src="https://github.com/Dvorinka/cal/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Dvorinka/cal/releases"><img src="https://img.shields.io/github/v/release/Dvorinka/cal" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="License: MIT"></a>
</p>

<p align="center">
  <a href="https://calhq.vercel.app">calhq.vercel.app</a> - landing page
</p>

Cal is being narrowed back into a calendar. Older releases grew into a broad
personal toolkit with mail, GitHub, shopping, time tracking, files, links, and
project-management features. That direction is closed. The product contract is
now simple: if a feature does not help plan, understand, or interoperate with
time, it does not belong in Cal.

## What Cal is

- **A calendar first** - month, week, and day views with drag-and-drop,
  direct resizing, overlap feedback, move undo, recurring tasks with
  occurrence exceptions, reminders, holidays, external feeds, and open ICS
  export
- **A daily planning surface** - Today brings timed events, dated tasks,
  overdue work, notes, and important people dates into one agenda
- **A place for dated commitments** - tasks belong here when they have a date;
  this is not a general project manager
- **A place for day context** - markdown notes and journals attach to days and
  sit beside the schedule instead of becoming a separate note-taking app
- **A private people-date memory** - birthdays, anniversaries, namedays, and
  reminders from a lightweight People module
- **Open and portable** - ICS, CalDAV, Google Calendar, CardDAV, JSON export,
  nightly backups, offline PWA behavior, desktop and Android apps

## What Cal is not

Cal is not a mail client, GitHub inbox, timekeeping/billing tool, shopping
list, file manager, bookmark archive, CRM, or generic project-management
suite. Those surfaces are legacy scope and are leaving the product.

Kanban boards are the one exception during the transition: they remain an
optional, off-by-default planning lens over dated tasks. They are not a
primary surface and will be removed if they keep pulling the product away
from the calendar.

Existing legacy data is not silently deleted. Legacy modules are disabled by
default in the new product direction and can be temporarily re-enabled in
Settings. Manual exports and nightly backups now carry board definitions,
time entries, shopping data, and mail account metadata; mail passwords are
never exported and must be re-entered in a replacement app. A count-only
legacy data report in Settings shows what still exists before removal. See
[`docs/product-direction.md`](docs/product-direction.md) for the full audit and
[`ROADMAP.md`](ROADMAP.md) for the removal sequence.

## Screenshots

| Today - agenda and deadlines | Month view |
| --- | --- |
| ![Today view with schedule, upcoming dates and deadlines](docs/screenshots/today.png) | ![Month view with events, tasks and birthdays](docs/screenshots/month.png) |

| Week view - timed blocks | Week view, dark theme |
| --- | --- |
| ![Week view with timed event blocks](docs/screenshots/week.png) | ![Week view in dark theme](docs/screenshots/week-dark.png) |

| Notes - dated markdown context | People - birthdays and anniversaries |
| --- | --- |
| ![Notes page with dated markdown notes](docs/screenshots/notes.png) | ![People page with birthdays and relations](docs/screenshots/people.png) |

## Quick Start

Requires Docker:

```bash
curl -fsSL https://raw.githubusercontent.com/Dvorinka/cal/main/install.sh | sh
```

Downloads `docker-compose.yml` into `./cal`, generates a `.env` with a
random Postgres password, pulls the published images, and starts the app
plus its database - UI and API at `http://localhost:8080`. Re-running pulls
new images and restarts; `.env` and the named volumes are never touched.

Override with env vars:

```bash
curl -fsSL https://raw.githubusercontent.com/Dvorinka/cal/main/install.sh | \
  PORT=9090 CAL_DIR=/opt/cal CAL_VERSION=v1.2.3 sh
```

Or run the compose stack by hand:

```bash
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > .env
docker compose up -d
```

Open http://localhost:8080 and create your account. Back up two volumes:
`cal-pg` (the database) and `cal-data` (uploads, exports). Rather run a
single container? A bare `docker run` without `DATABASE_URL` starts the
image's embedded Postgres instead - then `cal-data` is the only thing to
back up.

Desktop apps (Windows/Linux/macOS), headless `cal-server` binaries and an
Android APK attach to every
[release](https://github.com/Dvorinka/cal/releases). On Windows grab
`Cal-Setup-Windows.exe` - a real installer with the database engine bundled,
so first launch works offline. The desktop app bundles its own server, or
can sign in to a server URL to share data between devices.

## Architecture

```
apps/web              React PWA + Capacitor android/ios shells
apps/api              Go API (Gin) + migrations + MCP endpoint
apps/desktop          Wails app; `-tags headless` is the all-in-one server
packages/api-client   shared typed client, kept in sync with openapi.yaml
```

React 19 + Vite + TypeScript + Tailwind 4 + Zustand · Go + Gin + PostgreSQL
(pgx, Goose migrations) · Wails 2 desktop · Capacitor shells · one Docker
image for everything. The API contract lives in `openapi.yaml`; the typed TS
client in `packages/api-client` is manually kept in sync with it.

The API still contains legacy endpoints while the module migration is in
progress. New integrations should target calendar, entry, people-date, feed,
sync, backup, and settings behavior only.

## Configuration

All configuration is via environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | listen port |
| `DATA_DIR` | `/data` (container) | files, backups, embedded PG data |
| `DATABASE_URL` | unset - embedded PG | external Postgres DSN |
| `SESSION_SECURE` | `false` | set `true` behind HTTPS |
| `TRUSTED_PROXIES` | `127.0.0.1,::1` | comma-separated proxy IPs/CIDRs allowed to supply forwarded client IPs |
| `WEB_ORIGIN` | unset | extra CORS origin for the web app |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | unset | enable Google Calendar sync |
| `CAL_ALLOW_PRIVATE_FEEDS` / `CAL_ALLOW_PRIVATE_WEBHOOKS` | unset | allow private/LAN URLs (SSRF guard off) |

Never commit `.env` - if a secret was ever committed, rotate it.

## Development

```bash
npm install
cp apps/api/.env.example apps/api/.env

# Postgres (or use the db service in docker-compose.yml)
docker run -d --name cal-db -e POSTGRES_DB=cal -e POSTGRES_USER=cal \
  -e POSTGRES_PASSWORD=cal -p 5432:5432 postgres:16-alpine

npm run dev -w @cal/web              # vite on :5173, proxies /api to :8082
cd apps/api && PORT=8082 go run ./cmd/server   # api on :8082
```

Verify before opening a PR:

```bash
npm run typecheck && npm run test && npm run build
cd apps/api && go vet ./... && go test ./...
```

E2E: `cd apps/web && npx playwright test` (Playwright + axe).
Load: `k6 run perf/k6.js -e EMAIL=... -e PASS=...`.

## Documentation

- [`docs/product-direction.md`](docs/product-direction.md) - product scope contract and feature audit
- [`ROADMAP.md`](ROADMAP.md) - focused calendar roadmap and legacy removal sequence
- [`openapi.yaml`](openapi.yaml) - full API schema, including temporary legacy endpoints
- [`docs/releasing.md`](docs/releasing.md) - how releases build and sign artifacts
- [`SECURITY.md`](SECURITY.md) - security reporting and scope notes

---

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT License](LICENSE) © 2026 Tomas Dvorak
