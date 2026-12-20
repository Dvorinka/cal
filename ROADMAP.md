# Cal roadmap

This roadmap replaces the pre-reset roadmap. The old plan rewarded breadth:
mail, GitHub, shopping, timesheets, files, links, and project-management
features were added faster than the calendar core could absorb them. That
direction is closed.

**Direction:** Cal is a self-hosted personal calendar for planning time.
The product wins when the calendar is fast, calm, trustworthy, and useful
every day - not when it contains the largest number of modules.

Status legend: `[x]` done, `[/]` in progress, `[ ]` planned. No dates are
promised; ordering communicates priority.

## Scope boundary

### Core investment

- Month, week, and day calendar views
- Today agenda and daily planning loop
- Events, dated tasks, recurrence, reminders, and overdue triage
- Date-bound markdown notes and journaling
- People dates: birthdays, anniversaries, namedays, and reminders
- ICS, CalDAV, Google Calendar, CardDAV, import, export, backup, and offline
- Notifications, widgets, mobile capture, accessibility, and performance

### Optional supporting surface

- Kanban boards only as an opt-in planning lens over dated tasks
- Habits and weekly review as calendar/task planning aids
- Agents/MCP only for calendar-scoped objects and actions
- Webhooks/intake only as narrow calendar automation

### Leaving the product

- GitHub inbox
- Mail client and serverless mail-only mode
- Time tracking, timers, timesheets, billing, and hourly rates
- Shopping lists
- Standalone Files file bin
- Standalone Links bookmark library, YouTube/Invidious search, and channel-to-links feeds
- Standalone Tags browser
- CRM/family-tree expansion beyond people dates
- Generic project-management depth on boards

The full reasoning lives in [`docs/product-direction.md`](docs/product-direction.md).

## Milestone 0 - Scope reset

Goal: stop the product drift without deleting user data.

- [x] Write the product scope contract in `docs/product-direction.md`.
- [x] Rewrite the README around the calendar-first identity.
- [x] Make non-calendar modules legacy-disabled by default in the web app.
- [x] Hide legacy integration status unless the user explicitly re-enables a
      legacy module during the migration window.
- [x] Remove agent/MCP access from primary navigation while keeping the
      advanced integration reachable through Connections.
- [x] Stop presenting link entries as a first-class creation type; shared
      text/URLs are captured as date-bound notes instead.
- [x] Remove non-planning dashboard noise from Today: storage quota, generic
      activity feed/heatmap, and recently-added-people CRM chrome.
- [x] Keep existing legacy data readable/exportable while it remains in the
      database. Entries, people, files, shopping, board definitions, time
      entries, and mail account metadata are covered by manual export and
      nightly backups. Mail passwords are never exported; credential re-entry
      is the documented migration path.
- [x] Add an explicit legacy-data export report: counts by module, export
      coverage, and the migration action required.
- [x] Add a migration note in Settings when legacy data exists.

Exit criteria: a fresh user sees a calendar product, not a productivity suite;
existing users can still recover or export legacy data.

## Milestone 1 - Calendar core excellence

Goal: make the primary calendar surface strong enough that nothing else is
needed to justify the product.

- [x] Unify the event/task/note editing model around calendar-first language.
      Existing legacy link entries remain readable, but no new link type is
      presented as a first-class citizen.
- [x] Multi-day events: correct rendering, editing, drag behavior, and ICS
      round-trip.
- [x] Recurrence depth: exceptions, edited occurrences, detached occurrences,
      and clear behavior when a series changes.
- [ ] Time-zone correctness: per-event zones where needed, correct DST
      behavior, and clearer UTC/local export rules.
- [x] Drag and resize in week/day views, with conflict feedback and undo.
- [x] Better overlapping-event layout and density controls.
- [x] Keyboard-first calendar navigation and creation without relying on the
      command palette.
- [ ] Calendar performance budget: large months and busy weeks stay smooth;
      measure before and after.
- [x] Accessibility pass on the three main views: focus order, labels,
      keyboard operation, contrast, and reduced motion.

Exit criteria: create, edit, reschedule, repeat, delete, undo, import, export,
and sync are predictable across web, desktop, and mobile widths.

## Milestone 2 - Today and the planning loop

Goal: make Today the best place to decide what happens next.

- [x] Rebuild Today around three questions: what is happening now, what is
      next, and what needs attention.
- [x] Separate timed schedule, untimed tasks, overdue work, notes, and people
      dates without visual noise.
- [x] One-click reschedule from Today to later today, tomorrow, next week, or
      a picked date.
- [x] Quick add optimized for commitments: title, date, time, recurrence,
      reminder, and tag parsing with visible correction before save.
- [x] Daily note/journal is one tap away and visibly linked to the day.
- [x] Weekly review uses completed/slipped tasks, events, notes, and people
      dates to plan the next week.
- [x] Habits remain recurrence-aware commitments, not a separate habit app.
- [x] Remove focus timers and time totals from Today; Focus mode stays as a
      calendar view mode, not time accounting.

Exit criteria: planning a realistic day takes minutes and does not require
opening a separate task or note page first.

## Milestone 3 - People dates, narrowed

Goal: keep the good part of People - the dates - without becoming a CRM.

- [ ] Make birthdays, anniversaries, namedays, and custom yearly dates first-
      class calendar occurrences with reminders.
- [ ] Person profiles prioritize dates and calendar-relevant notes.
- [ ] CardDAV import/sync maps contacts into people dates reliably.
- [ ] Birthday/anniversary ICS export remains available for interoperability.
- [ ] Freeze CRM expansion: no sales pipeline, outreach tracking, or generic
      contact-management features.
- [ ] Decide the future of the family tree after the core calendar work is
      stable. It is preserved for now, not a growth surface.

Exit criteria: People earns its place because important dates appear where
they should: on the calendar, in Today, and in reminders.

## Milestone 4 - Interoperability and trust

Goal: behave like a real calendar in a wider calendar ecosystem.

- [ ] Harden CalDAV two-way sync: discovery, conflict surface, retries,
      tombstones, and clear account health.
- [ ] Google Calendar: finish a maintainable sync story and document whether
      it is read-only or two-way. Do not silently mix semantics.
- [ ] ICS subscriptions: refresh health, failure visibility, per-feed colors,
      and easy pause/delete.
- [ ] Narrow RSS/Atom subscriptions to dated event sources; generic content
      consumption and channel-to-links behavior leave with Links.
- [ ] ICS import/export: better RRULE, EXDATE, VALARM, timezone, and multi-day
      fidelity.
- [ ] Local calendar collections: names, colors, visibility, and possibly a
      replacement for the current workspace mental model.
- [ ] Backup/restore remains exact and boring: preview, additive restore,
      nightly snapshots, and documented file layout.
- [ ] Decide the remaining portability contract deliberately: workspaces,
      feed definitions, calendar-account metadata, settings, trash, and
      revision history need either export coverage or explicit re-setup copy.
- [ ] Define secret handling for exports. Share/API tokens make exports
      sensitive bearer data; either redact them with re-setup guidance or
      document encrypted-export handling before calling migration complete.
- [ ] Prune MCP/tools, OpenAPI, and export docs so agents integrate with the
      calendar domain only.

Exit criteria: a user can move between Cal and mainstream calendar tools
without losing meaning or wondering which copy is authoritative.

## Milestone 5 - Platform polish

Goal: the focused product feels finished everywhere it runs.

- [ ] Offline mode: clearer pending state, conflict handling, and reliable
      replay of calendar edits.
- [ ] Mobile: fast capture, agenda-first layout, share-to-note/task capture,
      and a dependable home-screen widget.
- [ ] Desktop: quiet startup, reliable embedded database lifecycle, and clear
      server/external-database modes.
- [ ] Notifications: dependable reminders, digest behavior, permission copy,
      and per-device management.
- [ ] Print/export agenda views that people can actually share.
- [ ] Visual simplification: fewer sidebars, fewer badges, less decoration,
      more calendar.
- [ ] Performance and bundle budget after legacy surfaces are removed.

Exit criteria: the app feels like one coherent calendar product on every
supported platform.

## Milestone 6 - Legacy removal

Goal: delete scope, not just hide it.

Ordering matters. Do not remove storage or API paths before users have a
clear export/migration path.

- [x] Close export gaps for board definitions, mail account metadata, and
      time entries. Never export mail passwords; document credential re-entry
      instead.
- [ ] Remove time tracking, timesheets, billing, timers, and hourly-rate
      settings from the web UI.
- [ ] Remove Shopping UI and MCP tools.
- [ ] Remove Mail UI, local mail-only mode, account import, and mail-backed
      password reset dependency. Replace password reset with a clearly scoped
      mailer or document it as external infrastructure.
- [ ] Remove GitHub UI, sync loop, token setting, and board import path.
- [ ] Remove standalone Files UI while preserving attachment storage needed
      by notes/people during migration.
- [ ] Remove standalone Links UI, Invidious, YouTube search, channel-to-links
      feeds, and new link-entry creation.
- [ ] Remove standalone Tags UI while keeping tag metadata and inline filters.
- [ ] Publish a final legacy export before destructive schema cleanup.
- [ ] Prune backend endpoints, OpenAPI schemas, MCP tools, tests, settings,
      export format docs, and migrations in the same order.

Exit criteria: the repository, API, settings, navigation, tests, and docs all
describe the same calendar product.

## Explicit non-goals

- A general task manager with undated backlogs, projects, sprints, or team
  workflows
- A note-taking/PKM replacement
- A CRM
- A mail client
- A file manager
- A bookmark/read-later service
- A shopping or household inventory app
- A timekeeping, billing, or invoicing app
- A GitHub or developer-work inbox
- Real-time collaboration or shared multi-user calendars

## Working principles

1. Calendar value beats feature count.
2. Dated tasks and notes are calendar objects first, not seeds of separate
   apps.
3. Small surface, deep reliability.
4. Open formats are part of the product, not an export afterthought.
5. Legacy scope leaves through a documented migration, never through silent
   data loss.
