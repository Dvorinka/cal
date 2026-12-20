import type { DashboardStats, Entry, EntryPatch, Habit, WeekReview } from "@cal/api-client";
import {
  Cake,
  Check,
  Crosshair,
  Flame,
  Heart,
  Link2,
  NotebookPen,
  Pencil,
  Plus,
  Sparkles,
  StickyNote,
  type LucideIcon,
} from "lucide-react";
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSun, Snowflake, Sun } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { RescheduleMenu } from "../components/RescheduleMenu";
import { addDays, formatDayShort, formatTime, iso, minutesToTime, timeToMinutes, todayIso } from "../lib/date";
import { spanPosition, spansDate, timedSegmentForDate } from "../lib/multiday";
import { moduleForEntryType, moduleOn } from "../lib/modules";
import { daysLabel, upcomingDates } from "../lib/people";
import { fetchWeather, weatherIcon, type Weather } from "../lib/weather";
import { reportErr, usePlanner } from "../stores/planner";
import { useUi } from "../stores/ui";

const addDaysIso = (date: string, n: number) => iso(addDays(new Date(`${date}T12:00:00`), n));

// Round-number ages that get milestone treatment on the upcoming strip.
const MILESTONES = new Set([1, 16, 18, 21, 25, 30, 40, 50, 60, 70, 80, 90, 100]);

const WEATHER_ICONS: Record<string, LucideIcon> = {
  sun: Sun,
  "cloud-sun": CloudSun,
  "cloud-fog": CloudFog,
  "cloud-drizzle": CloudDrizzle,
  "cloud-rain": CloudRain,
  "cloud-lightning": CloudLightning,
  snowflake: Snowflake,
  cloud: Cloud,
};

function greeting(now: Date): string {
  const h = now.getHours();
  if (h < 5) return "Still up";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

const JOURNAL_TEMPLATE = `## Journal — {date}

**Morning.** What would make today good?


**Evening.** What happened; what did I learn?


**Grateful for.**`;

function agendaSegmentLabel(item: { date: string; endDate?: string; startTime?: string; endTime?: string }, today: string): [string, string] {
  const position = spanPosition(item, today);
  if (position === "start") return [item.startTime ? formatTime(item.startTime) : "all day", "continues"];
  if (position === "middle") return ["continues", "all day"];
  if (position === "end") return ["continues", item.endTime ? formatTime(item.endTime) : "all day"];
  return [item.startTime ? formatTime(item.startTime) : "all day", item.endTime ? formatTime(item.endTime) : ""];
}

export function TodayPage() {
  const entries = usePlanner((state) => state.entries);
  const feedEvents = usePlanner((state) => state.feedEvents);
  const people = usePlanner((state) => state.people);
  const loadPeople = usePlanner((state) => state.loadPeople);
  const loadEntries = usePlanner((state) => state.loadEntries);
  const loadFeeds = usePlanner((state) => state.loadFeeds);
  const loadFeedEvents = usePlanner((state) => state.loadFeedEvents);
  const updateEntry = usePlanner((state) => state.updateEntry);
  const api = usePlanner((state) => state.api);
  const settings = usePlanner((state) => state.settings);
  const openCreate = useUi((state) => state.openCreate);
  const openEdit = useUi((state) => state.openEdit);
  const selectDate = useUi((state) => state.selectDate);
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
  const [weather, setWeather] = useState<Weather | null>(null);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [review, setReview] = useState<WeekReview | null>(null);
  const [focus, setFocus] = useState(false);
  const [dash, setDash] = useState<DashboardStats | null>(null);
  const activeWorkspace = usePlanner((state) => state.settings.activeWorkspace);
  const today = todayIso();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => selectDate(today), [today, selectDate]);

  const peopleOn = moduleOn(settings, "people");
  const tasksOn = moduleOn(settings, "tasks");
  const notesOn = moduleOn(settings, "notes");

  // Deep-link landing: ensure entries exist even if the calendar never mounted.
  useEffect(() => {
    void loadEntries({ from: addDaysIso(today, -14), to: addDaysIso(today, 14) });
    void loadFeeds();
    if (peopleOn) void loadPeople();
    if (tasksOn) void api.habits().then(setHabits).catch(reportErr("Could not load habits"));
    else setHabits([]);
    void api.weeklyReview().then(setReview).catch(reportErr("Could not load review"));
    void api.dashboard(activeWorkspace ?? "").then(setDash).catch(reportErr("Could not load dashboard"));
  }, [today, loadEntries, loadFeeds, loadPeople, api, activeWorkspace, peopleOn, tasksOn]);

  useEffect(() => {
    if (settings.city) {
      void fetchWeather(settings.city).then(setWeather).catch(() => setWeather(null));
    } else {
      setWeather(null);
    }
  }, [settings.city]);

  const feeds = usePlanner((state) => state.feeds);
  useEffect(() => {
    if (feeds.length) void loadFeedEvents({ from: today, to: today });
  }, [feeds.length, today, loadFeedEvents]);

  const dayEntries = useMemo(
    () =>
      entries
        .filter((e) => {
          if (!spansDate(e, today)) return false;
          const module = moduleForEntryType(e.type);
          return !module || moduleOn(settings, module);
        })
        .sort((a, b) => (timeToMinutes(a.startTime) ?? 9999) - (timeToMinutes(b.startTime) ?? 9999)),
    [entries, today, settings],
  );
  const timed = dayEntries.filter((e) => timeToMinutes(e.startTime) !== undefined);
  const untimedTasks = dayEntries.filter((e) => e.type === "task" && timeToMinutes(e.startTime) === undefined);
  const notes = dayEntries.filter((e) => e.type === "note");
  const links = dayEntries.filter((e) => e.type === "link");
  const showContextPanel = tasksOn || (notesOn && notes.length > 0) || links.length > 0;
  const tasksTotal = dayEntries.filter((e) => e.type === "task").length;
  const tasksDone = dayEntries.filter((e) => e.type === "task" && e.completed).length;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todaysFeeds = feedEvents.filter((e) => spansDate(e, today));
  const segmentOf = (entry: Entry) => timedSegmentForDate(entry, today);
  const nextUp = timed.find((e) => {
    const segment = segmentOf(e);
    return segment.start >= nowMinutes || segment.end > nowMinutes;
  });

  const current = timed.find((e) => {
    const segment = segmentOf(e);
    return segment.start <= nowMinutes && nowMinutes < segment.end;
  });
  const openTasks = untimedTasks.filter((e) => !e.completed);
  const attentionTasks = useMemo(() => {
    if (!tasksOn) return [];
    const map = new Map<string, Entry>();
    for (const entry of entries) {
      if (entry.type === "task" && !entry.completed && entry.date < today) map.set(entry.id, entry);
    }
    for (const entry of dash?.deadlines ?? []) {
      if (!entry.completed && entry.date < today) map.set(entry.id, entry);
    }
    return [...map.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || (timeToMinutes(a.startTime) ?? 9999) - (timeToMinutes(b.startTime) ?? 9999),
    );
  }, [entries, dash, tasksOn, today]);

  function rescheduleEntry(entry: Entry, patch: EntryPatch) {
    void updateEntry(entry.id, patch).then((saved) => {
      if (!saved) return;
      void api.dashboard(activeWorkspace ?? "").then(setDash).catch(() => undefined);
    });
  }

  // Birthdays/anniversaries coming up — workspace-scoped like the entries.
  const upcomingPeople = useMemo(() => {
    if (!peopleOn) return [];
    const ws = activeWorkspace ?? "";
    const scoped =
      ws === "none" ? people.filter((p) => !p.workspaceId) : ws ? people.filter((p) => p.workspaceId === ws) : people;
    return upcomingDates(scoped, 14);
  }, [people, peopleOn, activeWorkspace]);

  const WeatherIcon = weather ? WEATHER_ICONS[weatherIcon(weather.code).icon] : null;

  function openJournal() {
    const existing = entries.find((e) => e.type === "note" && e.date === today && e.title === "Journal");
    if (existing) {
      openEdit(existing);
      return;
    }
    openCreate(today, undefined, {
      title: "Journal",
      type: "note",
      content: JOURNAL_TEMPLATE.replace("{date}", today),
    });
  }

  return (
    <>
      <PageHeader
        title={now.toLocaleDateString(undefined, { weekday: "long" })}
        sub={now.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}
      >
        {weather && WeatherIcon && (
          <span className="weather-pill" title={`${settings.city}: ${weatherIcon(weather.code).label}, high ${weather.high}° low ${weather.low}°`}>
            <WeatherIcon size={13} /> {weather.temp}° · {weather.low}–{weather.high}°
          </span>
        )}
        {notesOn && (
          <button type="button" className="btn btn-secondary hide-sm" onClick={() => void openJournal()}>
            <NotebookPen size={14} /> Journal
          </button>
        )}
        <button
          type="button"
          className={`btn hide-sm ${focus ? "btn-primary" : "btn-secondary"}`}
          aria-pressed={focus}
          onClick={() => setFocus((v) => !v)}
        >
          <Crosshair size={14} /> Focus
        </button>
        <button type="button" className="btn btn-primary" onClick={() => openCreate(today)}>
          <Plus size={14} strokeWidth={2.5} /> Add
        </button>
      </PageHeader>

      <div className="page-scroll">
        {!focus && (
          <div className="today-hero">
            <p className="greeting">{greeting(now)}.</p>
            <p className="today-line">
              {tasksTotal === 0 && timed.length === 0
                ? "Nothing planned. A quiet page is also a plan."
                : `${tasksDone} of ${tasksTotal} task${tasksTotal === 1 ? "" : "s"} done`}
              {nextUp ? ` — next up at ${formatTime(minutesToTime(segmentOf(nextUp).start))}` : ""}
            </p>
            {tasksTotal > 0 && (
              <div className="meter" aria-hidden>
                <i style={{ width: `${(tasksDone / tasksTotal) * 100}%` }} />
              </div>
            )}
            {tasksOn && habits.length > 0 && (
              <div className="habit-row today-recent">
                <span className="today-recent-label">Habits</span>
                {habits.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className={`habit-chip ${h.streak > 0 ? "on" : ""}`}
                    title={`${h.title} — ${h.recur}, streak ${h.streak}`}
                    onClick={() => navigate("/habits")}
                  >
                    <Flame size={12} /> {h.title} <b>{h.streak}</b>
                  </button>
                ))}
              </div>
            )}
            {upcomingPeople.length > 0 && (
              <div className="habit-row today-recent">
                <span className="today-recent-label">Soon</span>
                {upcomingPeople.map((o) => {
                  const milestone = o.label === "birthday" && o.turning !== undefined && MILESTONES.has(o.turning);
                  return (
                    <button
                      key={o.id}
                      type="button"
                      className={`habit-chip ${o.daysUntil <= 1 || milestone ? "on" : ""}`}
                      title={`${o.name} · ${o.label}${o.turning ? ` — turns ${o.turning}` : ""}`}
                      onClick={() => navigate(`/people/${o.personId}`)}
                    >
                      {milestone ? <Sparkles size={12} /> : o.label === "birthday" ? <Cake size={12} /> : <Heart size={12} />}
                      {o.name} <b>{milestone ? `turns ${o.turning} ${daysLabel(o.daysUntil)}` : daysLabel(o.daysUntil)}</b>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {focus ? (
          <div className="focus-pane">
            {current ? (
              <div className="focus-now">
                <span className="focus-label">Now</span>
                <h2 className="focus-title">{current.title}</h2>
                <p className="focus-when">
                  {formatTime(minutesToTime(segmentOf(current).start))} – {formatTime(minutesToTime(segmentOf(current).end))}
                  {" · "}
                  {Math.max(0, segmentOf(current).end - nowMinutes)} min left
                </p>
              </div>
            ) : nextUp ? (
              <div className="focus-now">
                <span className="focus-label">Next</span>
                <h2 className="focus-title">{nextUp.title}</h2>
                <p className="focus-when">starts {formatTime(minutesToTime(segmentOf(nextUp).start))}</p>
              </div>
            ) : (
              <div className="focus-now">
                <span className="focus-label">Clear</span>
                <h2 className="focus-title">Nothing scheduled</h2>
                <p className="focus-when">{openTasks.length} task{openTasks.length === 1 ? "" : "s"} left today</p>
              </div>
            )}
            {openTasks.length > 0 && (
              <ul className="check-list focus-tasks">
                {openTasks.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      className="tickbox"
                      aria-label="Complete"
                      onClick={() => void updateEntry(e.id, { completed: true })}
                    />
                    <button type="button" className="row-title" onClick={() => openEdit(e)}>
                      {e.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="today-cols">
            {tasksOn && attentionTasks.length > 0 && (
              <section className="panel span-2 attention-panel">
                <h3 className="overdue">
                  Needs attention <span className="meta-chip overdue">{dash?.overdueTasks ?? attentionTasks.length} overdue</span>
                </h3>
                {(dash?.overdueTasks ?? 0) > attentionTasks.length && (
                  <p className="panel-note">Showing the oldest {attentionTasks.length}. <Link to="/tasks">Open Tasks</Link> for the full overdue list.</p>
                )}
                <ul className="check-list">
                  {attentionTasks.map((e) => {
                    const daysLate = Math.round((new Date(`${today}T12:00:00`).getTime() - new Date(`${e.date}T12:00:00`).getTime()) / 86400000);
                    return (
                      <li key={e.id}>
                        <button
                          type="button"
                          className="tickbox"
                          aria-label="Complete"
                          onClick={() => void updateEntry(e.id, { completed: true })}
                        />
                        <button type="button" className="row-title" onClick={() => openEdit(e)}>
                          {e.title}
                        </button>
                        <span className="meta-chip overdue">{daysLate === 1 ? "1 day late" : `${daysLate} days late`}</span>
                        <RescheduleMenu entry={e} today={today} now={now} onReschedule={rescheduleEntry} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            <section className="panel">
              <h3>Schedule</h3>
              {timed.length === 0 && todaysFeeds.length === 0 && <p className="panel-empty">No timed entries today.</p>}
              <ol className="agenda">
                {todaysFeeds.map((e) => {
                  const segment = timedSegmentForDate(e, today);
                  const hasTime = timeToMinutes(e.startTime) !== undefined;
                  const start = hasTime ? segment.start : undefined;
                  const end = hasTime ? segment.end : undefined;
                  const live = start !== undefined && end !== undefined && start <= nowMinutes && nowMinutes < end;
                  const [startLabel, endLabel] = agendaSegmentLabel(e, today);
                  return (
                    <li
                      key={e.id}
                      className={`agenda-item feed-item color-${e.color} ${live ? "live" : ""}`}
                      title={`${e.title} — ${e.feedName}${e.location ? ` · ${e.location}` : ""}`}
                    >
                      <span className="agenda-time">
                        {startLabel}
                        <i>{endLabel || e.feedName}</i>
                      </span>
                      {e.image && <img className="agenda-thumb" src={e.image} alt="" loading="lazy" onError={(ev) => { ev.currentTarget.style.display = "none"; }} />}
                      <span className="agenda-title">{e.title}</span>
                      {live && <span className="live-pill">Now</span>}
                    </li>
                  );
                })}
                {timed.map((e) => {
                  const segment = segmentOf(e);
                  const live = segment.start <= nowMinutes && nowMinutes < segment.end;
                  const past = segment.end <= nowMinutes;
                  const [startLabel, endLabel] = agendaSegmentLabel(e, today);
                  return (
                    <li
                      key={e.id}
                      className={`agenda-item color-${e.color} ${live ? "live" : ""} ${past ? "past" : ""} ${e.completed ? "done" : ""}`}
                      onClick={() => openEdit(e)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(ev) => ev.key === "Enter" && openEdit(e)}
                    >
                      <span className="agenda-time">
                        {startLabel}
                        <i>{endLabel}</i>
                      </span>
                      <span className="agenda-title">{e.title}</span>
                      <RescheduleMenu entry={e} today={today} now={now} onReschedule={rescheduleEntry} />
                      {live && <span className="live-pill">Now</span>}
                    </li>
                  );
                })}
              </ol>
            </section>

            {showContextPanel && (
              <section className="panel">
                {tasksOn && (
                  <>
                    <h3>Tasks</h3>
                    {untimedTasks.length === 0 && <p className="panel-empty">No untimed tasks today.</p>}
                    <ul className="check-list">
                      {untimedTasks.map((e) => (
                        <li key={e.id} className={e.completed ? "done" : ""}>
                          <button
                            type="button"
                            className="tickbox"
                            aria-label={e.completed ? "Reopen" : "Complete"}
                            onClick={() => void updateEntry(e.id, { completed: !e.completed })}
                          >
                            {e.completed && <Check size={12} strokeWidth={3} />}
                          </button>
                          <button type="button" className="row-title" onClick={() => openEdit(e)}>
                            {e.title}
                          </button>
                          {e.tags.includes("habit") && <Flame size={12} className="row-ic" style={{ color: "var(--accent)" }} />}
                          {e.recur !== "none" && <span className="meta-chip">{e.recur}</span>}
                          <RescheduleMenu entry={e} today={today} now={now} onReschedule={rescheduleEntry} />
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {((notesOn && notes.length > 0) || links.length > 0) && (
                  <h3 style={{ marginTop: tasksOn ? 18 : 0 }}>
                    {notesOn && notes.length > 0 ? (links.length > 0 ? "Notes & links" : "Notes") : "Links"}
                  </h3>
                )}
                <ul className="check-list">
                  {notesOn && notes.map((e) => (
                    <li key={e.id}>
                      <StickyNote size={13} className="row-ic" />
                      <button type="button" className="row-title" onClick={() => openEdit(e)}>
                        {e.title}
                      </button>
                    </li>
                  ))}
                  {links.map((e) => (
                    <li key={e.id}>
                      <Link2 size={13} className="row-ic" />
                      <button
                        type="button"
                        className="row-title"
                        title={e.linkUrl}
                        onClick={() => (e.linkUrl ? window.open(e.linkUrl, "_blank", "noopener") : openEdit(e))}
                      >
                        {e.title}
                      </button>
                      <button type="button" className="icon-btn row-edit" aria-label={`Edit ${e.title}`} onClick={() => openEdit(e)}>
                        <Pencil size={11} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {tasksOn && dash && dash.deadlines.filter((d) => d.date >= today && !dayEntries.some((e) => e.id === d.id)).length > 0 && (
              <section className="panel">
                <h3>Upcoming deadlines</h3>
                <ul className="check-list">
                  {dash.deadlines
                    .filter((d) => d.date >= today && !dayEntries.some((e) => e.id === d.id))
                    .map((e) => {
                      const daysLeft = Math.round((new Date(`${e.date}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime()) / 86400000);
                      return (
                        <li key={e.id}>
                          <button
                            type="button"
                            className="tickbox"
                            aria-label="Complete"
                            onClick={() => void updateEntry(e.id, { completed: true })}
                          />
                          <button type="button" className="row-title" onClick={() => openEdit(e)}>
                            {e.title}
                          </button>
                          <span className={`meta-chip ${daysLeft <= 0 ? "overdue" : daysLeft <= 2 ? "soon" : ""}`}>
                            {daysLeft < 0 ? "overdue" : daysLeft === 0 ? "today" : daysLeft === 1 ? "tomorrow" : `${daysLeft}d`}
                          </span>
                          <RescheduleMenu entry={e} today={today} now={now} onReschedule={rescheduleEntry} />
                        </li>
                      );
                    })}
                </ul>
              </section>
            )}

            <section className="panel">
              <h3>
                This week
                <Link to="/review" className="btn btn-secondary btn-xs">
                  Review
                </Link>
              </h3>
              {!review && <p className="panel-empty">Loading the last 7 days…</p>}
              {review && (
                <div className="review-body">
                  <div className="review-grid">
                    <div className="review-stat"><b>{review.tasksDone}</b><span>done</span></div>
                    <div className="review-stat"><b>{review.tasksSlipped}</b><span>slipped</span></div>
                    <div className="review-stat"><b>{review.notesWritten}</b><span>notes</span></div>
                    <div className="review-stat"><b>{review.streak}</b><span>day streak</span></div>
                  </div>
                  {(review.events > 0 || review.peopleDates > 0) && (
                    <p className="panel-note">
                      {[
                        review.events > 0 ? `${review.events} event${review.events === 1 ? "" : "s"}` : "",
                        review.peopleDates > 0 ? `${review.peopleDates} people date${review.peopleDates === 1 ? "" : "s"}` : "",
                      ].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {review.busiestDay && (
                    <p className="panel-note">Busiest: {formatDayShort(review.busiestDay)} ({review.busiestCount} completed).</p>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </>
  );
}
