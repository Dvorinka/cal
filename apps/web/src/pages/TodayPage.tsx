import type { DashboardStats, Habit, TimeSummary, WeekReview } from "@cal/api-client";
import { Check, Crosshair, File, Flame, NotebookPen, Play, Plus, StickyNote, Timer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { addDays, formatDayShort, formatTime, iso, timeToMinutes, todayIso } from "../lib/date";
import { reportErr, usePlanner } from "../stores/planner";
import { useUi } from "../stores/ui";

const addDaysIso = (date: string, n: number) => iso(addDays(new Date(`${date}T12:00:00`), n));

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

export function TodayPage() {
  const entries = usePlanner((state) => state.entries);
  const loadEntries = usePlanner((state) => state.loadEntries);
  const updateEntry = usePlanner((state) => state.updateEntry);
  const createEntry = usePlanner((state) => state.createEntry);
  const api = usePlanner((state) => state.api);
  const toast = usePlanner((state) => state.toast);
  const settings = usePlanner((state) => state.settings);
  const openCreate = useUi((state) => state.openCreate);
  const openEdit = useUi((state) => state.openEdit);
  const selectDate = useUi((state) => state.selectDate);
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
  const [habits, setHabits] = useState<Habit[]>([]);
  const [review, setReview] = useState<WeekReview | null>(null);
  const [focus, setFocus] = useState(false);
  const [activity, setActivity] = useState<Record<string, number>>({});
  const [time, setTime] = useState<TimeSummary | null>(null);
  const [dash, setDash] = useState<DashboardStats | null>(null);
  const activeWorkspace = usePlanner((state) => state.settings.activeWorkspace);
  const today = todayIso();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => selectDate(today), [today, selectDate]);

  // Deep-link landing: ensure entries exist even if the calendar never mounted.
  useEffect(() => {
    void loadEntries({ from: addDaysIso(today, -14), to: addDaysIso(today, 14) });
    void api.habits().then(setHabits).catch(reportErr("Could not load habits"));
    void api.weeklyReview().then(setReview).catch(reportErr("Could not load review"));
    void api.activity().then(setActivity).catch(reportErr("Could not load activity"));
    void api.timeSummary().then(setTime).catch(reportErr("Could not load time totals"));
    void api.dashboard(activeWorkspace ?? "").then(setDash).catch(reportErr("Could not load dashboard"));
  }, [today, loadEntries, api, activeWorkspace]);

  const dayEntries = useMemo(
    () => entries.filter((e) => e.date === today).sort((a, b) => (timeToMinutes(a.startTime) ?? 9999) - (timeToMinutes(b.startTime) ?? 9999)),
    [entries, today],
  );
  const timed = dayEntries.filter((e) => timeToMinutes(e.startTime) !== undefined);
  const untimedTasks = dayEntries.filter((e) => e.type === "task" && timeToMinutes(e.startTime) === undefined);
  const notes = dayEntries.filter((e) => e.type === "note");
  const tasksTotal = dayEntries.filter((e) => e.type === "task").length;
  const tasksDone = dayEntries.filter((e) => e.type === "task" && e.completed).length;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nextUp = timed.find((e) => (timeToMinutes(e.startTime) ?? 0) >= nowMinutes || (timeToMinutes(e.endTime) ?? 0) > nowMinutes);

  const current = timed.find((e) => {
    const s = timeToMinutes(e.startTime) ?? 0;
    const en = timeToMinutes(e.endTime) ?? s + 60;
    return s <= nowMinutes && nowMinutes < en;
  });
  const openTasks = untimedTasks.filter((e) => !e.completed);

  // Track — start a timer linked to a scheduled entry, from the focus pane.
  function track(entryId: string) {
    void api
      .startTimer({ entryId })
      .then(() => {
        toast("Timer started");
        void api.timeSummary().then(setTime).catch(reportErr("Could not load time totals"));
      })
      .catch((e) => toast(e instanceof Error ? e.message : "Could not start timer"));
  }

  async function openJournal() {
    const entry = await createEntry({
      title: "Journal",
      type: "note",
      date: today,
      content: JOURNAL_TEMPLATE.replace("{date}", today),
    });
    if (entry) openEdit(entry);
  }

  return (
    <>
      <PageHeader
        title={now.toLocaleDateString(undefined, { weekday: "long" })}
        sub={now.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}
      >
        <button type="button" className="btn btn-secondary hide-sm" onClick={() => void openJournal()}>
          <NotebookPen size={14} /> Journal
        </button>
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
              {nextUp ? ` — next up at ${formatTime(nextUp.startTime!)}` : ""}
            </p>
            {tasksTotal > 0 && (
              <div className="meter" aria-hidden>
                <i style={{ width: `${(tasksDone / tasksTotal) * 100}%` }} />
              </div>
            )}
            <div className="habit-row">
              <button
                type="button"
                className="habit-chip"
                title="Start a focus timer"
                onClick={() => void api.startTimer({}).then(() => api.timeSummary().then(setTime)).catch((e) => toast(e instanceof Error ? e.message : "Could not start timer"))}
              >
                <Timer size={12} /> Focus timer
              </button>
            </div>
            {time && time.todayMinutes > 0 && (
              <div className="habit-row">
                <span className="habit-chip on" title="Focused today">
                  <Timer size={12} /> {time.todayMinutes}m today · {time.weekMinutes}m this week
                </span>
                {time.perEntry.slice(0, 3).map((p) => (
                  <span key={p.entryId} className="habit-chip" title={p.title}>
                    {p.title} <b>{p.minutes}m</b>
                  </span>
                ))}
              </div>
            )}
            {habits.length > 0 && (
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
          </div>
        )}

        {focus ? (
          <div className="focus-pane">
            {current ? (
              <div className="focus-now">
                <span className="focus-label">Now</span>
                <h2 className="focus-title">{current.title}</h2>
                <p className="focus-when">
                  {formatTime(current.startTime!)} – {formatTime(current.endTime ?? "")}
                  {" · "}
                  {Math.max(0, (timeToMinutes(current.endTime) ?? 0) - nowMinutes)} min left
                </p>
                <p className="focus-when">
                  <button type="button" className="btn btn-secondary btn-xs" onClick={() => track(current.id)}>
                    <Play size={11} /> Track this
                  </button>
                </p>
              </div>
            ) : nextUp ? (
              <div className="focus-now">
                <span className="focus-label">Next</span>
                <h2 className="focus-title">{nextUp.title}</h2>
                <p className="focus-when">starts {formatTime(nextUp.startTime!)}</p>
                <p className="focus-when">
                  <button type="button" className="btn btn-secondary btn-xs" onClick={() => track(nextUp.id)}>
                    <Play size={11} /> Track this
                  </button>
                </p>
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
            <section className="panel">
              <h3>Schedule</h3>
              {timed.length === 0 && <p className="panel-empty">No timed entries today.</p>}
              <ol className="agenda">
                {timed.map((e) => {
                  const start = timeToMinutes(e.startTime)!;
                  const end = timeToMinutes(e.endTime) ?? start + 60;
                  const live = start <= nowMinutes && nowMinutes < end;
                  const past = end <= nowMinutes;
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
                        {formatTime(e.startTime!)}
                        <i>{formatTime(e.endTime ?? "")}</i>
                      </span>
                      <span className="agenda-title">{e.title}</span>
                      {live && <span className="live-pill">Now</span>}
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className="panel">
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
                  </li>
                ))}
              </ul>

              {notes.length > 0 && <h3 style={{ marginTop: 18 }}>Notes</h3>}
              <ul className="check-list">
                {notes.map((e) => (
                  <li key={e.id}>
                    <StickyNote size={13} className="row-ic" />
                    <button type="button" className="row-title" onClick={() => openEdit(e)}>
                      {e.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {dash && dash.deadlines.filter((d) => !dayEntries.some((e) => e.id === d.id)).length > 0 && (
              <section className="panel">
                <h3>Upcoming deadlines</h3>
                <ul className="check-list">
                  {dash.deadlines
                    .filter((d) => !dayEntries.some((e) => e.id === d.id))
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
                  {review.busiestDay && (
                    <p className="panel-note">Busiest: {formatDayShort(review.busiestDay)} ({review.busiestCount} completed).</p>
                  )}
                </div>
              )}
            </section>

            {dash && dash.feed.length > 0 && (
              <section className="panel">
                <h3>Recent activity</h3>
                <ul className="feed-list">
                  {dash.feed.slice(0, 10).map((f, i) => (
                    <li key={i} className="feed-row">
                      <span className={`feed-ic kind-${f.kind}`}>
                        {f.kind === "file" ? <File size={11} /> : f.kind === "card" ? <Check size={11} /> : <StickyNote size={11} />}
                      </span>
                      <span className="feed-title" title={f.title}>
                        <b>{f.action}</b> {f.title || "untitled"}
                      </span>
                      <time>{relTime(f.at)}</time>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="panel span-2">
              <h3>Activity</h3>
              <ActivityGrid counts={activity} today={today} />
            </section>
          </div>
        )}
      </div>
    </>
  );
}

function relTime(isoStr: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(isoStr).getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

// ActivityGrid — contributions-style grid, last ~17 weeks, oldest → newest.
function ActivityGrid({ counts, today }: { counts: Record<string, number>; today: string }) {
  const cells = useMemo(() => {
    const end = new Date(today + "T00:00:00");
    // Align to the week's start so columns are full weeks.
    const start = new Date(end);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - 16 * 7); // Monday-aligned, 17 weeks back
    const out: { date: string; n: number }[] = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const date = iso(d);
      out.push({ date, n: counts[date] ?? 0 });
    }
    return out;
  }, [counts, today]);

  const max = Math.max(1, ...cells.map((c) => c.n));
  const level = (n: number) => (n === 0 ? 0 : n <= max * 0.25 ? 1 : n <= max * 0.5 ? 2 : n <= max * 0.8 ? 3 : 4);

  return (
    <div className="activity-grid" role="img" aria-label="Entry activity for the last 17 weeks">
      {cells.map((c) => (
        <span
          key={c.date}
          className={`activity-cell lv${level(c.n)}${c.date === today ? " is-today" : ""}`}
          title={`${c.date} — ${c.n} entr${c.n === 1 ? "y" : "ies"}`}
        />
      ))}
    </div>
  );
}
