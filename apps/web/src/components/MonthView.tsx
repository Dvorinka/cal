import type { CalendarDensity, Entry, FeedEvent, Holiday } from "@cal/api-client";
import { Plus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { monthVisibleCount } from "../lib/density";
import { datesInSpan, isMultiDay, spanPosition } from "../lib/multiday";
import { draggedEntryId, dropTargetProps } from "../lib/dnd";
import { formatDayTitle, formatTime, iso, monthMatrix, timeToMinutes, todayIso, weekdayNames, type WeekStartPref } from "../lib/date";
import type { PersonOccurrence } from "../lib/people";
import { useUi } from "../stores/ui";
import { EntryChip } from "./EntryChip";
import { PersonChip } from "./PersonChip";

interface Props {
  anchor: Date;
  entries: Entry[];
  feedEvents: FeedEvent[];
  holidays: Holiday[];
  personDates?: PersonOccurrence[];
  weekStart: WeekStartPref;
  density?: CalendarDensity;
  onMoveEntry: (id: string, date: string) => void;
}

function feedTimeLabel(event: FeedEvent, date: string): string | undefined {
  const position = spanPosition(event, date);
  const time = position === "middle" ? undefined : position === "end" ? (event.endTime ?? event.startTime) : event.startTime;
  return time ? formatTime(time) : undefined;
}

export function MonthView({ anchor, entries, feedEvents, holidays, personDates = [], weekStart, density, onMoveEntry }: Props) {
  const selectDate = useUi((state) => state.selectDate);
  const selectedDate = useUi((state) => state.selectedDate);
  const openCreate = useUi((state) => state.openCreate);
  const [dayModal, setDayModal] = useState<string | null>(null);
  const [compact, setCompact] = useState(false);
  const today = todayIso();

  useEffect(() => {
    const media = window.matchMedia("(max-width: 560px)");
    const apply = () => setCompact(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  const days = useMemo(() => monthMatrix(anchor, weekStart), [anchor, weekStart]);
  const names = useMemo(() => weekdayNames(weekStart), [weekStart]);

  const byDate = useMemo(() => {
    const map = new Map<string, Entry[]>();
    const first = iso(days[0]);
    const last = iso(days[days.length - 1]);
    for (const entry of entries) {
      for (const date of datesInSpan(entry, first, last)) {
        const list = map.get(date) ?? [];
        list.push(entry);
        map.set(date, list);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        Number(isMultiDay(b)) - Number(isMultiDay(a)) ||
        (timeToMinutes(a.startTime) ?? 9999) - (timeToMinutes(b.startTime) ?? 9999) ||
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt)
      );
    }
    return map;
  }, [entries, days]);

  const holidayByDate = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of holidays) map.set(h.date, map.has(h.date) ? `${map.get(h.date)}, ${h.name}` : h.name);
    return map;
  }, [holidays]);

  const feedByDate = useMemo(() => {
    const map = new Map<string, FeedEvent[]>();
    const first = iso(days[0]);
    const last = iso(days[days.length - 1]);
    for (const event of feedEvents) {
      for (const date of datesInSpan(event, first, last)) {
        const list = map.get(date) ?? [];
        list.push(event);
        map.set(date, list);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        Number(isMultiDay(b)) - Number(isMultiDay(a)) ||
        (timeToMinutes(a.startTime) ?? 9999) - (timeToMinutes(b.startTime) ?? 9999) ||
        a.date.localeCompare(b.date)
      );
    }
    return map;
  }, [feedEvents, days]);

  const personByDate = useMemo(() => {
    const map = new Map<string, PersonOccurrence[]>();
    for (const p of personDates) {
      const list = map.get(p.date) ?? [];
      list.push(p);
      map.set(p.date, list);
    }
    return map;
  }, [personDates]);

  function chooseDay(date: string) {
    selectDate(date);
    if (window.matchMedia("(max-width: 560px)").matches) setDayModal(date);
  }

  const modalDate = dayModal;
  const modalEntries = modalDate ? byDate.get(modalDate) ?? [] : [];
  const modalFeeds = modalDate ? feedByDate.get(modalDate) ?? [] : [];
  const modalPeople = modalDate ? personByDate.get(modalDate) ?? [] : [];
  const modalHoliday = modalDate ? holidayByDate.get(modalDate) : undefined;

  return (
    <div className="month-wrap">
      <div className="dow-row">
        {names.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div className="month-grid">
        {days.map((day) => {
          const date = iso(day);
          const dayEntries = byDate.get(date) ?? [];
          const dayFeeds = feedByDate.get(date) ?? [];
          const dayPeople = personByDate.get(date) ?? [];
          const isOutside = day.getMonth() !== anchor.getMonth();
          const maxVisible = monthVisibleCount(density, compact);
          const visible = dayEntries.slice(0, maxVisible);
          const visibleFeeds = dayFeeds.slice(0, Math.max(0, maxVisible - visible.length));
          const visiblePeople = dayPeople.slice(0, Math.max(0, maxVisible - visible.length - visibleFeeds.length));
          const hidden = dayEntries.length + dayFeeds.length + dayPeople.length - visible.length - visibleFeeds.length - visiblePeople.length;
          return (
            <div
              key={date}
              className={`day-cell ${date === today ? "today" : ""} ${date === selectedDate ? "selected" : ""} ${isOutside ? "outside" : ""}`}
              onClick={() => chooseDay(date)}
              onDoubleClick={() => openCreate(date)}
              {...dropTargetProps((event) => {
                const id = draggedEntryId(event);
                if (id) onMoveEntry(id, date);
              })}
            >
              <div className="day-head">
                <button
                  type="button"
                  className="day-num day-select"
                  aria-label={`Select ${date}`}
                  aria-pressed={date === selectedDate}
                  onClick={(event) => {
                    event.stopPropagation();
                    chooseDay(date);
                  }}
                >
                  {day.getDate()}
                </button>
                {holidayByDate.has(date) && <span className="holiday-label">{holidayByDate.get(date)}</span>}
                <button
                  type="button"
                  className="icon-btn day-add"
                  aria-label={`Add entry on ${date}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    openCreate(date);
                  }}
                >
                  <Plus size={13} />
                </button>
              </div>
              {visible.map((entry) => (
                <EntryChip key={entry.id} entry={entry} spanPosition={spanPosition(entry, date)} />
              ))}
              {visibleFeeds.map((event) => (
                <div
                  key={event.id}
                  className={`feed-chip color-${event.color} span-${spanPosition(event, date)}`}
                  title={`${event.title} — ${event.feedName}${event.location ? ` · ${event.location}` : ""}`}
                >
                  {feedTimeLabel(event, date) && <span className="time">{feedTimeLabel(event, date)}</span>}
                  <span className="title">{event.title}</span>
                </div>
              ))}
              {visiblePeople.map((p) => (
                <PersonChip key={p.id} occasion={p} />
              ))}
              {hidden > 0 && (
                <button
                  type="button"
                  className="more-link"
                  aria-label={`${hidden} more entries`}
                  onClick={(event) => {
                    event.stopPropagation();
                    selectDate(date);
                    setDayModal(date);
                  }}
                >
                  <span aria-hidden="true">+{hidden}<span className="more-label"> more</span></span>
                </button>
              )}
            </div>
          );
        })}
      </div>
      {modalDate && (
        <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && setDayModal(null)}>
          <div className="palette day-modal" role="dialog" aria-label={`Entries on ${modalDate}`}>
            <div className="day-modal-head">
              <h3>{formatDayTitle(modalDate)}</h3>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => {
                  openCreate(modalDate);
                  setDayModal(null);
                }}
              >
                <Plus size={12} /> Add
              </button>
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => setDayModal(null)}>
                <X size={15} />
              </button>
            </div>
            {modalHoliday && <p className="day-modal-holiday">{modalHoliday}</p>}
            <div className="day-modal-list">
              {modalEntries.map((entry) => (
                <EntryChip key={entry.id} entry={entry} spanPosition={modalDate ? spanPosition(entry, modalDate) : "single"} />
              ))}
              {modalFeeds.map((event) => (
                <div
                  key={event.id}
                  className={`feed-chip color-${event.color} span-${modalDate ? spanPosition(event, modalDate) : "single"}`}
                  title={`${event.title} — ${event.feedName}${event.location ? ` · ${event.location}` : ""}`}
                >
                  {modalDate && feedTimeLabel(event, modalDate) && <span className="time">{feedTimeLabel(event, modalDate)}</span>}
                  <span className="title">{event.title}</span>
                </div>
              ))}
              {modalPeople.map((p) => (
                <PersonChip key={p.id} occasion={p} onOpen={() => setDayModal(null)} />
              ))}
              {modalEntries.length === 0 && modalFeeds.length === 0 && modalPeople.length === 0 && (
                <p className="panel-empty">Nothing on this day.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
