import type { Entry, Holiday } from "@cal/api-client";
import { Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { draggedEntryId, dropTargetProps } from "../lib/dnd";
import { formatDayTitle, formatTime, iso, monthMatrix, timeToMinutes, todayIso, weekdayNames, type WeekStartPref } from "../lib/date";
import { useUi } from "../stores/ui";
import { EntryChip } from "./EntryChip";

interface Props {
  anchor: Date;
  entries: Entry[];
  holidays: Holiday[];
  weekStart: WeekStartPref;
  onMoveEntry: (id: string, date: string) => void;
}

const MAX_VISIBLE = 4;

export function MonthView({ anchor, entries, holidays, weekStart, onMoveEntry }: Props) {
  const selectDate = useUi((state) => state.selectDate);
  const selectedDate = useUi((state) => state.selectedDate);
  const openCreate = useUi((state) => state.openCreate);
  const [dayModal, setDayModal] = useState<string | null>(null);
  const today = todayIso();

  const days = useMemo(() => monthMatrix(anchor, weekStart), [anchor, weekStart]);
  const names = useMemo(() => weekdayNames(weekStart), [weekStart]);

  const byDate = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const entry of entries) {
      const list = map.get(entry.date) ?? [];
      list.push(entry);
      map.set(entry.date, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (timeToMinutes(a.startTime) ?? 9999) - (timeToMinutes(b.startTime) ?? 9999) || a.createdAt.localeCompare(b.createdAt));
    }
    return map;
  }, [entries]);

  const holidayByDate = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of holidays) map.set(h.date, map.has(h.date) ? `${map.get(h.date)}, ${h.name}` : h.name);
    return map;
  }, [holidays]);

  const modalDate = dayModal;
  const modalEntries = modalDate ? byDate.get(modalDate) ?? [] : [];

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
          const isOutside = day.getMonth() !== anchor.getMonth();
          const visible = dayEntries.slice(0, MAX_VISIBLE);
          const hidden = dayEntries.length - visible.length;
          return (
            <div
              key={date}
              className={`day-cell ${date === today ? "today" : ""} ${date === selectedDate ? "selected" : ""} ${isOutside ? "outside" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={date}
              onClick={() => selectDate(date)}
              onKeyDown={(event) => {
                if (event.key === "Enter") openCreate(date);
              }}
              onDoubleClick={() => openCreate(date)}
              {...dropTargetProps((event) => {
                const id = draggedEntryId(event);
                if (id) onMoveEntry(id, date);
              })}
            >
              <div className="day-head">
                <span className="day-num">{day.getDate()}</span>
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
                <EntryChip key={entry.id} entry={entry} />
              ))}
              {hidden > 0 && (
                <button
                  type="button"
                  className="more-link"
                  onClick={(event) => {
                    event.stopPropagation();
                    selectDate(date);
                    setDayModal(date);
                  }}
                >
                  {`+${hidden} more`}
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
            <div className="day-modal-list">
              {modalEntries.map((entry) => (
                <EntryChip key={entry.id} entry={entry} />
              ))}
              {modalEntries.length === 0 && (
                <p className="panel-empty">Nothing on this day.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
