# Cal product direction

Status: active since 2026-12-20. This document is the scope contract for the
project. When a feature request conflicts with it, the request is rejected or
this document is deliberately revised first.

## The problem with the current shape

Cal drifted from a calendar into a general productivity suite. The repository
now contains a strong calendar core, but also a GitHub inbox, an IMAP/SMTP
mail client, billable time tracking, shopping lists, a file bin, a bookmark
library, a tag browser, and project-management depth on kanban boards.

Those additions are individually useful, but together they create three
problems:

1. **No clear identity.** A user cannot tell whether Cal is a calendar, a
   task manager, a CRM, a mail client, or a personal wiki.
2. **Competing interaction models.** Calendar entries, board cards, shopping
   items, files, links, people, timers, and mail all want different primary
   views and actions.
3. **Maintenance spread.** Every non-calendar module adds API surface,
   settings, migrations, tests, security review, mobile behavior, export
   format, and support burden. That cost is taken directly from the calendar.

The result is not a suite. It is several partial apps sharing one sidebar.

## Decision

**Cal is a self-hosted personal calendar for planning time.**

It combines the things that directly belong on a calendar:

- events
- dated tasks and reminders
- date-bound markdown notes
- important people dates such as birthdays, anniversaries, and namedays
- external calendars through ICS, CalDAV, Google Calendar, and CardDAV
- Today, month, week, and day views

Cal is not an everything app. It should feel smaller, sharper, and more
trustworthy than the current product.

## The scope test

A feature belongs in Cal only when at least one of these is true:

1. It answers **when** something happens or should happen.
2. It helps plan, understand, or review a day or week.
3. It supplies context that is useful at a specific time.
4. It moves calendar data in or out through an open format or protocol.

If the answer is only "this is useful personal software", it belongs in a
separate app.

## Feature audit

| Surface | Decision | Reason | Transition |
| --- | --- | --- | --- |
| Month, week, day calendar | Core | The product itself | Invest first |
| Today agenda | Core | Daily planning loop | Invest first |
| Events | Core | Time-bound commitments | Invest first |
| Tasks | Core, narrowed | Dated tasks are calendar commitments; a general task manager is not | Keep dated tasks, habits, overdue triage; do not expand project-management depth |
| Notes | Core, narrowed | Markdown context is useful when attached to a day, event, or task | Keep date-bound notes and journal; do not turn Cal into a PKM |
| People | Core, narrowed | Birthdays, anniversaries, and namedays are recurring calendar data | Keep date-centric profiles and reminders; freeze CRM-style expansion |
| Kanban boards | Optional, off by default | A board can be a planning lens over dated tasks, but it is not a primary calendar surface | Keep as a toggle while simplified; remove if it keeps pulling Cal toward project management |
| Habits | Supporting | Recurring behavior belongs in the planning loop | Keep as part of tasks/calendar, not a separate product |
| Weekly review | Supporting | Reviews the week that happened and shapes the next one | Keep, tied to tasks/events/notes |
| Reminders and notifications | Core | Time awareness is essential | Invest |
| ICS import/export and subscriptions | Core | Open calendar interoperability | Invest |
| RSS/Atom event feeds | Supporting, narrowed | Dated event sources can be calendar input | Keep only as event-feed input; media/content-to-links leaves with Links |
| CalDAV and Google Calendar | Core | Real calendars must sync | Invest |
| CardDAV | Supporting | Imports people dates | Keep only as people-date interoperability |
| Tags | Metadata only | Tags help filter calendar context; a standalone tag browser does not | Keep fields and inline filters; retire the Tags page |
| Files | Remove as a module | A file bin is not a calendar | Keep attachments only where they serve notes/people; no standalone Files page |
| Links | Remove as a module | A bookmark library is not a calendar | Existing link entries remain stored and exportable; they render only while the legacy module is temporarily re-enabled, and new capture becomes note content |
| Time tracking and timesheets | Remove | Billing and time accounting are a separate app | Freeze, hide by default, then remove UI/API after migration |
| Shopping | Remove | Errand lists are not calendar planning | Freeze, hide by default, then remove UI/API after migration |
| Mail | Remove | An email client is a separate app and doubles the security surface | Freeze, hide by default, then remove UI/API after migration |
| GitHub inbox | Remove | Developer work management is not personal calendar planning | Freeze, hide by default, then remove UI/API after migration |
| Invidious and channel-to-links feeds | Remove | Media consumption is not calendar planning | Remove with Links |
| Family tree and deep CRM profile growth | Freeze | Interesting, but not required to answer when something happens | Existing data remains; no new investment unless it serves dates |
| Agents/MCP | Supporting, pruned | Automation is legitimate when scoped to calendar objects | Keep calendar/task/note/people tools outside primary navigation; remove shopping/mail/GitHub/time tools |
| Webhooks and intake | Advanced supporting | External systems can create or react to calendar commitments | Keep only if narrowly scoped and low-maintenance |
| Workspaces | Freeze and reconsider | Calendar separation should be calendars/collections, not a parallel workspace hierarchy | Do not expand; decide whether to fold into calendar collections |

## Target domain model

The target model is intentionally small:

- **Event** - something with a date and usually a time.
- **Task** - a commitment attached to a date, optionally recurring or timed.
- **Note** - markdown context attached to a date, event, task, or person.
- **Person** - a person whose recurring dates and context matter.
- **Calendar source** - local entries or an external feed/sync account.
- **Reminder** - a notification rule attached to calendar data.

Recurring tasks are one series with a single active occurrence. Completing the
active occurrence archives it as immutable history and materializes the next
one. Editing a recurring task is explicit: series edits shape future
occurrences, while an occurrence edit detaches that instance as a one-off and
lets the series continue. Skipping an occurrence is therefore safe: it moves
that instance to trash as a detached exception instead of ending the series.
Removing recurrence from the active occurrence ends the series after that
one-off occurrence.

Everything else is either metadata supporting those objects or legacy scope
being retired.

## Transition principles

1. **No silent data loss.** Hiding a module is not deleting data. Export and
   backup must continue to carry legacy data while it exists in the database.
2. **Surface first, schema later.** The UI and creation paths contract first.
   Backend endpoints and migrations are removed only after export/migration
   paths are explicit. Manual exports and nightly backups carry entries,
   people, attachment metadata, shopping data, board definitions, time
   entries, and mail account metadata. Mail passwords are never exported;
   users re-enter those credentials in the replacement mail app. Settings now
   include a count-only legacy data report so removal planning is visible
   instead of implied.
3. **Legacy means legacy.** Legacy modules are disabled by default, receive no
   new feature work, and are documented as temporary.
4. **The calendar wins conflicts.** If a feature can be either calendar-native
   or general-purpose, choose the calendar-native form or do not build it.
5. **One product, not a platform.** Avoid plugin systems, app stores, and
   generic dashboards unless the calendar core is already excellent.

## What success looks like

A new user should understand Cal in one sentence: it is a private calendar
that also handles dated tasks, day notes, and birthdays. Opening the app
should answer three questions immediately:

1. What is happening today?
2. What is coming next?
3. What needs to be planned or rescheduled?

If a feature does not help answer those questions, it is probably scope creep.
