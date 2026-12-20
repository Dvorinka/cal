# Contributing

Small, calm contributions welcome.

## Product scope

Read `docs/product-direction.md` before proposing or changing a feature. Cal
is a self-hosted personal calendar for planning time. It is not an everything
app.

A feature belongs when it answers when something happens, helps plan or review
a day/week, supplies time-relevant context, or moves calendar data through an
open format. Do not add or expand mail, GitHub, shopping, time billing,
general file management, bookmark management, CRM, or project-management
surfaces.

Legacy modules may receive migration and removal work only. New effort goes to
the calendar core, Today, dated tasks, date-bound notes, people dates, sync,
interoperability, offline behavior, and platform polish.

## Ground rules

- Keep the surface minimal. The shortest coherent diff wins.
- Stdlib and existing deps before new ones.
- Frontend stays React + TypeScript, backend stays Go + Gin. API changes go in
  `openapi.yaml` and `packages/api-client` together.
- Migrations are Goose - `Up`/`Down` sections, never edit applied migrations.
- Do not silently drop legacy user data while module removal is underway.
  Hiding a write path still requires an export or migration story.

## Local setup

See README - Development. Then:

```bash
npm run typecheck && npm run test && npm run build
cd apps/api && go vet ./... && go test ./...
```

All must pass before a PR.

## Style

- Frontend: function components, Zustand for state, CSS in `styles.css` using the
  existing design tokens (`--bg-*`, `--text-*`, `--accent`).
- Backend: handlers validate input, store package owns SQL, errors map to
  typed `store.Err*` sentinels.
- No emojis in UI, docs, commits, comments, or PR text.
