<p align="center">
  <img src="./logo.svg" alt="Cal" width="120">
</p>

<h1 align="center">Cal</h1>

A small self-hosted planner, slimmed down from
[Dvorinka/cal](https://github.com/Dvorinka/cal).

## Features

- Month, week and day calendar with drag-and-drop and offline public holidays
- Tasks with recurrence, dependencies and natural-language quick add
- Markdown notes with `[[wikilinks]]`, tags and workspaces
- Kanban boards whose cards are real tasks
- Time tracking with pomodoro mode and billable sessions
- Habits, weekly review, file uploads, global `⌘K` search
- Two-way CalDAV, `.ics` import and a subscribable calendar link
- Push reminders, trash, entry history, JSON/zip backup and nightly snapshots
- Multiple users with an admin screen

## Development

With Docker, Go and Node installed:

```bash
npm install
npm start
```

`npm start` (or `pnpm start`) runs Postgres, the API on :8082 and the web app on
http://localhost:5173. `Ctrl+C` stops them. Dependencies are managed with npm.

Checks:

```bash
npm run typecheck && npm run test && npm run build
cd apps/api && go vet ./... && go test ./...
```

End-to-end, against a running stack: `cd apps/web && npx playwright test`.

## Deployment

```bash
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > .env
docker compose up -d --build
```

Open http://localhost:8080. The first account becomes the administrator; close
sign-ups in Settings if others can reach the server. Back up both volumes:
`cal-pg` (database) and `cal-data` (uploads, backups).

## Layout

```
apps/web              React PWA
apps/api              Go API (Gin) + migrations
packages/api-client   typed client for the API in openapi.yaml
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | local `cal` database | Postgres DSN |
| `PORT` | `8080` | listen port |
| `DATA_DIR` | `./data` (`/data` in Docker) | uploads and backups |
| `WEB_DIR` | unset | serve the built web app from here |
| `WEB_ORIGIN` | `http://localhost:5173` | extra allowed CORS origin |
| `SESSION_SECURE` | `false` | set `true` behind HTTPS |

[MIT License](LICENSE) © 2026 Tomas Dvorak
