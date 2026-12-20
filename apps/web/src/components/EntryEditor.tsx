import type { ActivityItem, Board, BoardColumn, EntryType, Recur, Revision } from "@cal/api-client";
import { renderMarkdown } from "../lib/markdown";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarClock, Check, History, Link2, ListOrdered, Paperclip, Pin, RefreshCw, SkipForward, StickyNote, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { creationEntryType, moduleForEntryType, moduleOn } from "../lib/modules";
import { reportErr, usePlanner } from "../stores/planner";
import { useUi } from "../stores/ui";

const COLORS = ["slate", "mint", "sky", "violet", "amber", "orange", "rose", "red"] as const;

const TYPE_META: { value: EntryType; label: string; description: string; icon: typeof Check }[] = [
  { value: "task", label: "Task", description: "A dated commitment that can be completed.", icon: Check },
  { value: "event", label: "Event", description: "A block of time on the calendar.", icon: CalendarClock },
  { value: "note", label: "Note", description: "Markdown context attached to this date.", icon: StickyNote },
  { value: "link", label: "Link", description: "A legacy bookmark preserved during migration.", icon: Link2 },
];

const REMINDS: { value: number | ""; label: string }[] = [
  { value: "", label: "No reminder" },
  { value: 0, label: "At start" },
  { value: 5, label: "5 min before" },
  { value: 15, label: "15 min before" },
  { value: 30, label: "30 min before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

const RECURS: { value: Recur; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

export function EntryEditor() {
  const editor = useUi((state) => state.editor);
  const close = useUi((state) => state.closeEditor);
  const createEntry = usePlanner((state) => state.createEntry);
  const updateEntry = usePlanner((state) => state.updateEntry);
  const skipEntry = usePlanner((state) => state.skipEntry);
  const deleteEntry = usePlanner((state) => state.deleteEntry);
  const toast = usePlanner((state) => state.toast);

  const entries = usePlanner((state) => state.entries);
  const settings = usePlanner((state) => state.settings);
  const boardsOn = moduleOn(settings, "boards");
  const workspaces = usePlanner((state) => state.workspaces);
  const accounts = usePlanner((state) => state.accounts);
  const loadAccounts = usePlanner((state) => state.loadAccounts);
  const loadEntries = usePlanner((state) => state.loadEntries);
  const open = editor.mode !== "closed";
  // Resolve against the live store so optimistic updates (e.g. Done) re-render.
  const editing =
    editor.mode === "edit" ? (entries.find((e) => e.id === editor.entry.id) ?? editor.entry) : undefined;
  // Link entries are legacy scope. They are offered only when that module is
  // explicitly enabled; shared URLs still become date-bound notes.
  const availableTypes = TYPE_META.filter((meta) => {
    if (meta.value === "link") return moduleOn(settings, "links");
    const module = moduleForEntryType(meta.value);
    return !module || moduleOn(settings, module);
  });

  // Backlinks: notes whose body links [[this title]].
  const linkedFrom = useMemo(() => {
    if (!editing?.id || !editing.title) return [];
    const needle = `[[${editing.title.toLowerCase()}]]`;
    return entries.filter(
      (e) => e.id !== editing.id && e.type === "note" && (e.content ?? "").toLowerCase().includes(needle),
    );
  }, [entries, editing?.id, editing?.title]);

  const [title, setTitle] = useState("");
  const [type, setType] = useState<EntryType>("task");
  const activeType = TYPE_META.find((meta) => meta.value === type) ?? TYPE_META[0];
  const [date, setDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [recur, setRecur] = useState<Recur>("none");
  const [recurScope, setRecurScope] = useState<"series" | "occurrence">("series");
  const [remind, setRemind] = useState<number | "">("");
  const [accountId, setAccountId] = useState("");
  const [boards, setBoards] = useState<Board[]>([]);
  const [boardId, setBoardId] = useState("");
  const [boardCols, setBoardCols] = useState<BoardColumn[]>([]);
  const [columnId, setColumnId] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [color, setColor] = useState("slate");
  const [tags, setTags] = useState("");
  const [content, setContent] = useState("");
  const [wsId, setWsId] = useState(""); // "" = Personal
  const [blockedBy, setBlockedBy] = useState("");
  const [noteMode, setNoteMode] = useState<"write" | "preview">("write");
  const [showHistory, setShowHistory] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  const api = usePlanner((state) => state.api);

  async function attach(file: File) {
    try {
      const out = await api.upload(file);
      const el = bodyRef.current;
      const pos = el ? el.selectionStart : content.length;
      const next = content.slice(0, pos) + (pos > 0 && content[pos - 1] !== "\n" ? "\n" : "") + out.markdown + "\n" + content.slice(pos);
      setContent(next);
      toast(`Attached ${out.name}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Upload failed");
    }
  }

  useEffect(() => {
    if (editor.mode === "create") {
      const p = editor.prefill ?? {};
      setTitle(p.title ?? "");
      const requestedType = (p.type as EntryType | undefined) ?? (editor.startTime ? "event" : "task");
      setType(creationEntryType(settings, requestedType));
      setDate(editor.date);
      setEndDate("");
      setStartTime(editor.startTime ?? "");
      setEndTime(editor.startTime ? addHour(editor.startTime) : "");
      setRecur(p.recur ?? "none");
      setRecurScope("series");
      setRemind("");
      setAccountId("");
      setLinkUrl(p.linkUrl ?? "");
      setColor("slate");
      setTags(p.tags ?? "");
      setContent(p.content ?? "");
      setWsId("");
      setBlockedBy("");
      setNoteMode("write");
      setShowHistory(false);
      setRevisions([]);
    } else if (editor.mode === "edit") {
      const e = editor.entry;
      setTitle(e.title);
      setType(e.type);
      setDate(e.date);
      setEndDate(e.endDate ?? "");
      setStartTime(e.startTime ?? "");
      setEndTime(e.endTime ?? "");
      setRecur(e.recur);
      setRecurScope("series");
      setRemind(e.remind ?? "");
      setAccountId(e.accountId ?? "");
      setBoardId(e.boardId ?? "");
      setColumnId(e.columnId ?? "");
      setLinkUrl(e.linkUrl ?? "");
      setColor(e.color);
      setTags(e.tags.join(", "));
      setContent(e.content ?? "");
      setWsId(e.workspaceId ?? "");
      setBlockedBy(e.blockedBy ?? "");
      setNoteMode("write");
      setShowHistory(false);
      setRevisions([]);
    }
  }, [editor]);

  useEffect(() => {
    if (showHistory && editing) {
      void api.entryRevisions(editing.id).then(setRevisions).catch((e) => {
        setRevisions([]);
        reportErr("Could not load history")(e);
      });
    }
  }, [showHistory, editing, api]);

  useEffect(() => {
    if (!open) return;
    // Notes land the caret in the body — the title can stay empty and is
    // derived from the first line on save.
    const target = type === "note" ? bodyRef : titleRef;
    window.setTimeout(() => target.current?.focus(), 30);
  }, [open, type]);

  useEffect(() => {
    if (open && accounts.length === 0) void loadAccounts();
  }, [open, accounts.length, loadAccounts]);

  useEffect(() => {
    if (!open || !editing) return;
    const module = moduleForEntryType(editing.type);
    if (module && !moduleOn(settings, module)) close();
  }, [open, editing, settings, close]);

  // Boards for the task board picker; columns load with the chosen board.
  useEffect(() => {
    if (open && boardsOn) void api.boards().then(setBoards).catch(reportErr("Could not load boards"));
    if (!boardsOn) setBoards([]);
  }, [open, api, boardsOn]);
  useEffect(() => {
    if (boardId && boardsOn) void api.boardView(boardId).then((v) => setBoardCols(v.columns)).catch(reportErr("Could not load columns"));
    else setBoardCols([]);
  }, [boardId, api, boardsOn]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const seriesEntry =
    editing && editing.type === "task" && !editing.completed && editing.recur !== "none" && editing.seriesRole !== "member" && editing.seriesRole !== "detached"
      ? editing
      : undefined;
  const editingSeries = seriesEntry !== undefined;
  const occurrenceScope = editingSeries && recurScope === "occurrence";
  const completedSeriesMember = editing?.seriesRole === "member";

  async function save() {
    let trimmed = title.trim();
    // Notes may skip the title — derive it from the first markdown line.
    if (!trimmed && type === "note") {
      trimmed = content.split("\n").find((l) => l.trim() !== "")?.replace(/^#+\s*/, "").slice(0, 80) ?? "";
    }
    if (!trimmed || !date) {
      toast(!trimmed ? (type === "note" ? "Write something first" : "A title is required") : "A date is required");
      return;
    }
    if (endTime && !startTime) {
      toast("Set a start time or clear the end time");
      return;
    }
    const multiDay = type === "event" && endDate > date;
    if (type === "event" && endDate && endDate < date) {
      toast("End date cannot be before the start date");
      return;
    }
    if (multiDay && startTime && !endTime) {
      toast("Timed multi-day events need an end time");
      return;
    }
    if (!multiDay && startTime && endTime && endTime <= startTime) {
      toast(type === "event" ? "End time must be after the start time, or set a later end date" : "End time must be after the start time");
      return;
    }
    setSaving(true);
    const effectiveStartTime = type === "note" ? "" : startTime;
    const effectiveEndTime = type === "note" ? "" : endTime;
    const effectiveEndDate = type === "event" && endDate > date ? endDate : "";
    const fields = {
      title: trimmed,
      type,
      date,
      endDate: effectiveEndDate,
      startTime: effectiveStartTime,
      endTime: effectiveEndTime,
      color,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      content: content.trim(),
      linkUrl: type === "link" ? linkUrl.trim() : "",
      recur: type === "task" ? recur : ("none" as Recur),
      ...(editingSeries ? { recurScope } : {}),
      remind: effectiveStartTime && remind !== "" ? remind : null,
      boardId: type === "task" && boardId ? boardId : undefined,
      columnId: type === "task" && boardId && columnId ? columnId : undefined,
      workspaceId: wsId, // "" clears to Personal
      blockedBy: type === "task" ? blockedBy : "",
    };
    try {
      if (editing) {
        if (await updateEntry(editing.id, fields)) close();
      } else if (await createEntry({ ...fields, type, accountId: accountId || undefined })) {
        close();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <motion.div
            className="editor"
            role="dialog"
            aria-label={editing ? "Edit entry" : "New entry"}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: "spring", duration: 0.35, bounce: 0 }}
          >
            <input
              ref={titleRef}
              className="editor-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={type === "note" ? "Note title" : type === "event" ? "What is happening?" : type === "link" ? "Legacy link title" : "What needs to happen?"}
              aria-label="Title"
            />
            <div className="seg" role="group" aria-label="Calendar entry type" aria-describedby="entry-type-help">
              {availableTypes.map(({ value, label, icon: Icon }) => (
                <button key={value} type="button" className={type === value ? "active" : ""} aria-pressed={type === value} onClick={() => setType(value)}>
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>
            <p className="type-help" id="entry-type-help">{activeType.description}</p>

            <div className={`editor-row ${type === "task" || type === "event" ? "" : "single"}`}>
              <label className="field">
                <span>Date</span>
                <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              {type === "event" && (
                <label className="field">
                  <span>End date</span>
                  <input className="input" type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
                </label>
              )}
              {type === "task" && (
                <label className="field">
                  <span>Repeat</span>
                  <select className="select" value={recur} disabled={occurrenceScope || completedSeriesMember} onChange={(e) => setRecur(e.target.value as Recur)}>
                    {RECURS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {editingSeries && type === "task" && (
              <div className="series-scope" data-testid="series-scope">
                <span className="series-scope-label">Apply changes to</span>
                <div className="seg small" role="group" aria-label="Recurring task edit scope">
                  <button type="button" className={recurScope === "series" ? "active" : ""} aria-pressed={recurScope === "series"} onClick={() => setRecurScope("series")}>
                    Series
                  </button>
                  <button type="button" className={recurScope === "occurrence" ? "active" : ""} aria-pressed={recurScope === "occurrence"} onClick={() => setRecurScope("occurrence")}>
                    Only this occurrence
                  </button>
                </div>
                <p className="series-note">
                  {recurScope === "occurrence"
                    ? "This becomes a one-off task. The series continues from the original schedule."
                    : recur === "none"
                      ? "The series ends after this occurrence. Completed occurrences stay unchanged."
                      : "Future occurrences use these details. Completed occurrences stay unchanged."}
                </p>
              </div>
            )}
            {editing?.seriesRole === "detached" && (
              <p className="series-note">One-off occurrence detached from its series.</p>
            )}
            {completedSeriesMember && (
              <p className="series-note">Completed occurrence. Changes affect only this history entry; recurrence stays fixed.</p>
            )}
            {type !== "note" && (
              <div className="editor-row">
                <label className="field">
                  <span>Start</span>
                  <input className="input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
                </label>
                <label className="field">
                  <span>End</span>
                  <input className="input" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
                </label>
                {startTime && (
                  <label className="field">
                    <span>Reminder</span>
                    <select
                      className="select"
                      value={remind}
                      onChange={(e) => setRemind(e.target.value === "" ? "" : Number(e.target.value))}
                    >
                      {REMINDS.map((r) => (
                        <option key={r.label} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            {type === "note" ? (
              <div className="note-editor">
                <div className="note-bar">
                  <div className="seg small">
                    <button type="button" className={noteMode === "write" ? "active" : ""} onClick={() => setNoteMode("write")}>
                      Write
                    </button>
                    <button type="button" className={noteMode === "preview" ? "active" : ""} onClick={() => setNoteMode("preview")}>
                      Preview
                    </button>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input
                      ref={attachRef}
                      type="file"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void attach(f);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Attach file"
                      title="Attach file"
                      onClick={() => attachRef.current?.click()}
                    >
                      <Paperclip size={14} />
                    </button>
                    <span className="note-count">
                      {content.trim() === "" ? "0 words" : `${content.trim().split(/\s+/).length} words`}
                    </span>
                  </div>
                </div>
                {noteMode === "write" ? (
                  <>
                    {content.trim() === "" && (
                      <div className="note-templates">
                        {NOTE_TEMPLATES.map((t) => (
                          <button
                            key={t.label}
                            type="button"
                            className="tag-chip"
                            onClick={() => {
                              setContent(t.body);
                              bodyRef.current?.focus();
                            }}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <textarea
                      ref={bodyRef}
                      className="note-body"
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      placeholder={"# Heading\nWrite in markdown — **bold**, `code`, - [ ] todos, [links](url), [[wiki links]]"}
                      aria-label="Note body"
                    />
                  </>
                ) : (
                  <div className="note-preview">
                    {content.trim() === "" ? (
                      <p className="note-empty">Nothing to preview.</p>
                    ) : (
                      renderMarkdown(content, (title) => {
                        const target = entries.find(
                          (e) => e.type === "note" && e.title.toLowerCase() === title.toLowerCase(),
                        );
                        if (target) {
                          close();
                          useUi.getState().openEdit(target);
                        } else {
                          toast(`No note titled “${title}”`);
                        }
                      })
                    )}
                  </div>
                )}
                {linkedFrom.length > 0 && (
                  <div className="note-backlinks">
                    <span className="note-backlinks-label">Linked from</span>
                    {linkedFrom.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        className="note-backlink"
                        onClick={() => {
                          close();
                          useUi.getState().openEdit(b);
                        }}
                      >
                        {b.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
            {accounts.length > 0 && (
              <div className="editor-row">
                <label className="field">
                  <span>Calendar</span>
                  {editing?.accountId ? (
                    <select className="select" disabled value={editing.accountId}>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} (synced)
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                      <option value="">Cal (local)</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              </div>
            )}
            {workspaces.length > 0 && (
              <div className="editor-row">
                <label className="field">
                  <span>Space</span>
                  <select className="select" value={wsId} onChange={(e) => setWsId(e.target.value)}>
                    <option value="">Personal</option>
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </label>
                {type === "task" && (
                  <label className="field">
                    <span>Blocked by</span>
                    <select className="select" value={blockedBy} onChange={(e) => setBlockedBy(e.target.value)}>
                      <option value="">—</option>
                      {entries
                        .filter((e) => e.type === "task" && !e.completed && e.id !== editing?.id)
                        .slice(0, 60)
                        .map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.title}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            {type === "task" && boardsOn && boards.length > 0 && (
              <div className="editor-row">
                <label className="field">
                  <span>Board</span>
                  <select
                    className="select"
                    value={boardId}
                    onChange={(e) => {
                      setBoardId(e.target.value);
                      setColumnId("");
                    }}
                  >
                    <option value="">No board</option>
                    {boards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                {boardId && (
                  <label className="field">
                    <span>Column</span>
                    <select className="select" value={columnId} onChange={(e) => setColumnId(e.target.value)}>
                      <option value="">Inbox (no column)</option>
                      {boardCols.map((col) => (
                        <option key={col.id} value={col.id}>
                          {col.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            {type === "link" && (
              <label className="field">
                <span>URL</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    className="input"
                    type="url"
                    style={{ flex: 1 }}
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://…"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={!/^https?:\/\/.+/i.test(linkUrl.trim())}
                    onClick={() =>
                      void api
                        .unfurl(linkUrl.trim())
                        .then((u) => {
                          if (title.trim() === "" && u.title) setTitle(u.title);
                          if (content.trim() === "" && u.description) setContent(u.description);
                          toast("Fetched page details");
                        })
                        .catch(() => toast("Could not fetch that page"))
                    }
                  >
                    Fetch title
                  </button>
                  {editing && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      title="Re-fetch the saved preview (thumbnail, description)"
                      onClick={() =>
                        void api
                          .refreshLink(editing.id)
                          .then(() => {
                            toast("Refreshing preview…");
                            // Enrichment is async on the server — reload shortly after.
                            window.setTimeout(() => void loadEntries({}), 2500);
                          })
                          .catch(() => toast("Refresh failed"))
                      }
                    >
                      <RefreshCw size={13} /> Preview
                    </button>
                  )}
                </div>
              </label>
            )}
            <div className="field">
              <span>Color</span>
              <div className="dots">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`dot ${color === c ? "active" : ""}`}
                    style={{ "--dot": `var(--c-${c})` } as React.CSSProperties}
                    onClick={() => setColor(c)}
                    aria-label={`Color ${c}`}
                  />
                ))}
              </div>
            </div>
            <label className="field">
              <span>Tags</span>
              <input
                className="input"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="work, personal"
              />
            </label>
            {type !== "note" && (
              <label className="field">
                <span>Context</span>
                <textarea
                  className="textarea"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={type === "event" ? "Location, agenda, context…" : "Notes, context, links…"}
                />
              </label>
            )}
            {editing && type === "note" && (
              <button
                type="button"
                className={`history-toggle ${editing.pinned ? "pin-on" : ""}`}
                aria-label={editing.pinned ? "Unpin note" : "Pin note"}
                onClick={() => void updateEntry(editing.id, { pinned: !editing.pinned })}
              >
                <Pin size={13} /> {editing.pinned ? "Pinned" : "Pin"}
              </button>
            )}
            {editing && editing.boardId && (
              <button
                type="button"
                className="history-toggle"
                onClick={() => {
                  const next = !showActivity;
                  setShowActivity(next);
                  if (next) void api.entryActivity(editing.id).then(setActivity).catch(reportErr("Could not load activity"));
                }}
              >
                <ListOrdered size={13} /> Activity {showActivity ? "▴" : "▾"}
              </button>
            )}
            {editing && showActivity && (
              <div className="history-list">
                {activity.length === 0 && <p className="note-empty">No activity yet.</p>}
                {activity.map((a) => (
                  <div key={a.id} className="history-row">
                    <div className="history-meta">
                      <span className="history-title">{a.action}</span>
                      <span className="history-when">
                        {new Date(a.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                        {a.detail ? ` — ${a.detail}` : ""}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {editing && (
              <div className="history-wrap">
                <button
                  type="button"
                  className="history-toggle"
                  onClick={() => setShowHistory((v) => !v)}
                >
                  <History size={13} /> History {showHistory ? "▴" : "▾"}
                </button>
                {showHistory && (
                  <div className="history-list">
                    {revisions.length === 0 && <p className="note-empty">No earlier versions yet.</p>}
                    {revisions.map((r) => (
                      <div key={r.id} className="history-row">
                        <div className="history-meta">
                          <span className="history-title">{r.title || "Untitled"}</span>
                          <span className="history-when">
                            {new Date(r.savedAt).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {r.content ? ` — ${r.content.slice(0, 60)}${r.content.length > 60 ? "…" : ""}` : ""}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          onClick={() => {
                            void api.restoreRevision(editing.id, r.id).then(async () => {
                              const fresh = await api.entryRevisions(editing.id);
                              setRevisions(fresh);
                              await loadEntries({});
                              close();
                              toast("Restored an earlier version");
                            }).catch((e) => toast(e instanceof Error ? e.message : "Restore failed"));
                          }}
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="editor-foot">
              {editing?.type === "task" && (
                <label className="switch-row" style={{ fontSize: 12.5 }}>
                  Done
                  <span className="switch">
                    <input
                      type="checkbox"
                      checked={editing.completed}
                      onChange={(e) => {
                        const completed = e.target.checked;
                        void updateEntry(editing.id, { completed }).then((ok) => {
                          // Completion rotates the series server-side. Keeping this
                          // stale head open would make later saves look like series
                          // edits while only changing immutable history.
                          if (ok && completed && seriesEntry) close();
                        });
                      }}
                    />
                    <i />
                  </span>
                </label>
              )}
              {seriesEntry && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    void skipEntry(seriesEntry.id).then((ok) => {
                      if (ok) close();
                    });
                  }}
                >
                  <SkipForward size={14} /> Skip occurrence
                </button>
              )}
              {editing && (
                <button
                  type="button"
                  className="btn btn-danger"
                  title={seriesEntry ? "Move the active occurrence to trash and stop future occurrences. Past occurrences stay in history." : undefined}
                  onClick={() => {
                    void deleteEntry(editing.id);
                    close();
                  }}
                >
                  <Trash2 size={14} /> {seriesEntry ? "Stop series" : "Delete"}
                </button>
              )}
              <span className="spacer" />
              <span className="hint">{/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘↵" : "Ctrl+Enter"} to save</span>
              <button type="button" className="btn btn-ghost" onClick={close}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
                {editing ? "Save" : "Create"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function addHour(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${String(Math.min(23, h + 1)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const NOTE_TEMPLATES: { label: string; body: string }[] = [
  { label: "Meeting notes", body: "# Meeting — \n\n**Attendees:** \n\n## Agenda\n- \n\n## Notes\n\n## Follow-up\n- [ ] \n" },
  { label: "Daily journal", body: "## Today\n\n## What mattered\n\n## Tomorrow\n" },
  { label: "Day plan", body: "## Must happen\n- [ ] \n\n## Around the calendar\n\n## If there is time\n- [ ] \n" },
  { label: "Event recap", body: "# \n\n**When:** \n\n**Who was there:** \n\n## Notes\n\n## Next time\n" },
];
