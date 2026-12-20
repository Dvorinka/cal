import type { SavedFilter } from "@cal/api-client";
import { Bookmark, Check, CheckSquare, ChevronRight, Plus, Save, Square, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { allTags, groupTasks } from "../lib/entries";
import { parseQuickAdd, type QuickAdd } from "../lib/quickadd";
import { formatDayShort, todayIso } from "../lib/date";
import { reportErr, usePlanner } from "../stores/planner";
import { useUi } from "../stores/ui";
import type { Entry } from "@cal/api-client";


type QuickDraft = Omit<QuickAdd, "tags"> & { tagsText: string };

const QUICK_RECURS: { value: NonNullable<QuickAdd["recur"]>; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

const QUICK_REMINDS = [0, 5, 15, 30, 60, 1440];

function reminderLabel(minutes: number): string {
  if (minutes === 0) return "At start";
  if (minutes < 60) return `${minutes} min before`;
  if (minutes < 1440) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? "" : "s"} before`;
  }
  const days = minutes / 1440;
  return `${days} day${days === 1 ? "" : "s"} before`;
}

function quickTags(text: string): string[] {
  return [...new Set(text.split(",").map((tag) => tag.trim()).filter(Boolean))];
}

function TaskRow({
  entry,
  muted,
  selecting,
  selected,
  onSelect,
}: {
  entry: Entry;
  muted?: boolean;
  selecting?: boolean;
  selected?: boolean;
  onSelect?: (id: string) => void;
}) {
  const openEdit = useUi((state) => state.openEdit);
  const updateEntry = usePlanner((state) => state.updateEntry);
  return (
    <li className={`task-row ${entry.completed ? "done" : ""} ${muted ? "muted" : ""}`}>
      {selecting ? (
        <button
          type="button"
          className="tickbox"
          aria-label={selected ? "Deselect" : "Select"}
          onClick={() => onSelect?.(entry.id)}
        >
          {selected ? <CheckSquare size={12} strokeWidth={3} /> : <Square size={12} />}
        </button>
      ) : (
        <button
          type="button"
          className="tickbox"
          aria-label={entry.completed ? "Reopen" : "Complete"}
          onClick={() => void updateEntry(entry.id, { completed: !entry.completed })}
        >
          {entry.completed && <Check size={12} strokeWidth={3} />}
        </button>
      )}
      <button type="button" className="row-title" onClick={() => (selecting ? onSelect?.(entry.id) : openEdit(entry))}>
        {entry.title}
      </button>
      {entry.tags.map((tag) => (
        <span key={tag} className="meta-chip">
          {tag}
        </span>
      ))}
      {entry.recur !== "none" && <span className="meta-chip">{entry.recur}</span>}
      <span className="meta-chip date">{formatDayShort(entry.date)}</span>
    </li>
  );
}

export function TasksPage() {
  const entries = usePlanner((state) => state.entries);
  const loadEntries = usePlanner((state) => state.loadEntries);
  const createEntry = usePlanner((state) => state.createEntry);
  const updateEntry = usePlanner((state) => state.updateEntry);
  const deleteEntry = usePlanner((state) => state.deleteEntry);
  const toast = usePlanner((state) => state.toast);
  const [tag, setTag] = useState<string>();
  const [quick, setQuick] = useState("");
  const [quickDraft, setQuickDraft] = useState<QuickDraft | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>([]);
  const api = usePlanner((state) => state.api);
  const today = todayIso();

  // The task list needs every entry, not just the visible calendar range.
  useEffect(() => {
    void loadEntries({});
    void api.filters().then(setSavedFilters).catch(reportErr("Could not load filters"));
  }, [loadEntries, api]);

  function applyFilter(f: SavedFilter) {
    const flt = (f.filter ?? {}) as { tag?: string; done?: boolean };
    setTag(flt.tag);
    setShowDone(flt.done ?? false);
  }

  async function saveCurrent() {
    const name = window.prompt("Save this filter as", tag ?? "All tasks");
    if (!name?.trim()) return;
    const filter: Record<string, unknown> = { type: "task" };
    if (tag) filter.tag = tag;
    if (showDone) filter.done = true;
    try {
      const f = await api.createFilter(name.trim(), filter);
      setSavedFilters((l) => [...l, f]);
      toast("Filter saved");
    } catch {
      toast("Could not save filter");
    }
  }

  const tasks = useMemo(
    () => (tag ? entries.filter((e) => e.tags.includes(tag)) : entries),
    [entries, tag],
  );
  const groups = useMemo(() => groupTasks(tasks, today), [tasks, today]);
  const tags = useMemo(() => allTags(entries.filter((e) => e.type === "task")), [entries]);

  function reviewQuick() {
    const parsed = parseQuickAdd(quick);
    if (!parsed) return;
    const tags = [...new Set([...parsed.tags, ...(tag ? [tag] : [])])];
    setQuickDraft({ ...parsed, tagsText: tags.join(", ") });
  }

  async function saveQuick() {
    if (!quickDraft || !quickDraft.title.trim()) return;
    await createEntry({
      title: quickDraft.title.trim(),
      type: "task",
      date: quickDraft.date,
      startTime: quickDraft.startTime || undefined,
      tags: quickTags(quickDraft.tagsText),
      recur: quickDraft.recur ?? "none",
      ...(quickDraft.startTime && quickDraft.remind !== undefined ? { remind: quickDraft.remind } : {}),
    });
    setQuickDraft(null);
    setQuick("");
  }

  function toggleSelect(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function bulkComplete() {
    for (const id of selected) await updateEntry(id, { completed: true });
    toast(`${selected.size} completed`);
    setSelected(new Set());
    setSelecting(false);
  }

  async function bulkDelete() {
    for (const id of selected) await deleteEntry(id);
    toast(`${selected.size} moved to trash`);
    setSelected(new Set());
    setSelecting(false);
  }

  const rowProps = { selecting, onSelect: toggleSelect };

  return (
    <>
      <PageHeader title="Tasks" sub={`${groups.overdue.length + groups.today.length + groups.upcoming.length} open`}>
        <button
          type="button"
          className={`btn btn-secondary btn-xs ${selecting ? "on" : ""}`}
          onClick={() => {
            setSelecting((v) => !v);
            setSelected(new Set());
          }}
        >
          {selecting ? `Done selecting (${selected.size})` : "Select"}
        </button>
      </PageHeader>
      <div className="page-scroll">
        {selecting && selected.size > 0 && (
          <div className="bulk-bar">
            <span>{selected.size} selected</span>
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => void bulkComplete()}>
              <Check size={12} /> Complete all
            </button>
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => void bulkDelete()}>
              <Trash2 size={12} /> Delete all
            </button>
          </div>
        )}
        <div className="quick-add">
          <Plus size={15} />
          <input
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && reviewQuick()}
            placeholder='Try "dentist fri 5pm every week remind 30m #health", then Enter'
            aria-label="Quick add task"
          />
        </div>
        {quickDraft && (
          <form
            className="quick-draft"
            data-testid="quick-add-draft"
            onSubmit={(event) => {
              event.preventDefault();
              void saveQuick();
            }}
          >
            <div className="quick-draft-grid">
              <label>
                Title
                <input
                  value={quickDraft.title}
                  onChange={(event) => setQuickDraft({ ...quickDraft, title: event.target.value })}
                  aria-label="Quick add title"
                />
              </label>
              <label>
                Date
                <input
                  type="date"
                  value={quickDraft.date}
                  onChange={(event) => setQuickDraft({ ...quickDraft, date: event.target.value })}
                  aria-label="Quick add date"
                />
              </label>
              <label>
                Time
                <input
                  type="time"
                  value={quickDraft.startTime ?? ""}
                  onChange={(event) => setQuickDraft({ ...quickDraft, startTime: event.target.value })}
                  aria-label="Quick add time"
                />
              </label>
              <label>
                Repeat
                <select
                  value={quickDraft.recur ?? "none"}
                  onChange={(event) => setQuickDraft({ ...quickDraft, recur: event.target.value as NonNullable<QuickAdd["recur"]> })}
                  aria-label="Quick add repeat"
                >
                  {QUICK_RECURS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Reminder
                <select
                  value={quickDraft.remind ?? ""}
                  onChange={(event) => setQuickDraft({ ...quickDraft, remind: event.target.value === "" ? undefined : Number(event.target.value) })}
                  aria-label="Quick add reminder"
                  disabled={!quickDraft.startTime}
                  title={quickDraft.startTime ? undefined : "Add a time before setting a reminder"}
                >
                  <option value="">No reminder</option>
                  {[...new Set([...QUICK_REMINDS, ...(quickDraft.remind !== undefined ? [quickDraft.remind] : [])])].sort((a, b) => a - b).map((minutes) => (
                    <option key={minutes} value={minutes}>{reminderLabel(minutes)}</option>
                  ))}
                </select>
              </label>
              <label>
                Tags
                <input
                  value={quickDraft.tagsText}
                  onChange={(event) => setQuickDraft({ ...quickDraft, tagsText: event.target.value })}
                  aria-label="Quick add tags"
                  placeholder="comma, separated"
                />
              </label>
            </div>
            <div className="quick-draft-actions">
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setQuickDraft(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-xs" disabled={!quickDraft.title.trim() || !quickDraft.date}>
                Add task
              </button>
            </div>
          </form>
        )}

        {savedFilters.length > 0 && (
          <div className="tag-row">
            {savedFilters.map((f) => (
              <button key={f.id} type="button" className="tag-chip" onClick={() => applyFilter(f)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void api.deleteFilter(f.id).then(() => setSavedFilters((l) => l.filter((x) => x.id !== f.id))).catch((e) => toast(e instanceof Error ? e.message : "Could not delete filter"));
                }}
                title="Click to apply · right-click to delete"
              >
                <Bookmark size={10} /> {f.name}
              </button>
            ))}
          </div>
        )}
        {(tags.length > 0 || tag) && (
          <div className="tag-row">
            <button type="button" className={`tag-chip ${!tag ? "active" : ""}`} onClick={() => setTag(undefined)}>
              All
            </button>
            {tags.map((t) => (
              <button
                key={t}
                type="button"
                className={`tag-chip ${tag === t ? "active" : ""}`}
                onClick={() => setTag(tag === t ? undefined : t)}
              >
                {t}
              </button>
            ))}
            {tag && (
              <button type="button" className="tag-chip" onClick={() => void saveCurrent()} title="Save as a filter">
                <Save size={10} /> save
              </button>
            )}
          </div>
        )}

        <div className="task-groups">
          {groups.overdue.length > 0 && (
            <section className="panel">
              <h3 className="overdue">Overdue</h3>
              <ul className="task-list">
                {groups.overdue.map((e) => (
                  <TaskRow key={e.id} entry={e} selected={selected.has(e.id)} {...rowProps} />
                ))}
              </ul>
            </section>
          )}
          <section className="panel">
            <h3>Today</h3>
            {groups.today.length === 0 && <p className="panel-empty">Nothing due today.</p>}
            <ul className="task-list">
              {groups.today.map((e) => (
                <TaskRow key={e.id} entry={e} selected={selected.has(e.id)} {...rowProps} />
              ))}
            </ul>
          </section>
          {groups.upcoming.length > 0 && (
            <section className="panel">
              <h3>Upcoming</h3>
              <ul className="task-list">
                {groups.upcoming.map((e) => (
                  <TaskRow key={e.id} entry={e} selected={selected.has(e.id)} {...rowProps} />
                ))}
              </ul>
            </section>
          )}
          {groups.done.length > 0 && (
            <section className="panel">
              <button type="button" className="group-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
                <ChevronRight size={14} className={showDone ? "chev-open" : undefined} />
                Done · {groups.done.length}
              </button>
              {showDone && (
                <ul className="task-list">
                  {groups.done.map((e) => (
                    <TaskRow key={e.id} entry={e} muted selected={selected.has(e.id)} {...rowProps} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
