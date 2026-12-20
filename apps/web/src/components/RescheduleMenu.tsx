import type { Entry, EntryPatch } from "@cal/api-client";
import { CalendarClock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { addDays, formatTime, fromIso, iso } from "../lib/date";
import { laterTodayPatch } from "../lib/entries";
import { moveSpanPatch } from "../lib/multiday";

interface Props {
  entry: Entry;
  today: string;
  now: Date;
  onReschedule: (entry: Entry, patch: EntryPatch) => void;
}

function shifted(date: string, days: number): string {
  return iso(addDays(fromIso(date), days));
}

export function RescheduleMenu({ entry, today, now, onReschedule }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const later = laterTodayPatch(entry, now, today);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  function choose(patch: EntryPatch) {
    setOpen(false);
    onReschedule(entry, patch);
  }

  return (
    <span className="reschedule" ref={ref} onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        className="meta-chip reschedule-toggle"
        aria-label={`Reschedule ${entry.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <CalendarClock size={11} /> Reschedule
      </button>
      {open && (
        <span className="reschedule-menu" role="menu" aria-label={`Reschedule ${entry.title}`}>
          {later && (
            <button type="button" role="menuitem" onClick={() => choose({ ...moveSpanPatch(entry, later.date ?? today), ...later })}>
              Later today <span>{formatTime(later.startTime ?? "")}</span>
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => choose(moveSpanPatch(entry, shifted(today, 1)))}>
            Tomorrow
          </button>
          <button type="button" role="menuitem" onClick={() => choose(moveSpanPatch(entry, shifted(today, 7)))}>
            Next week
          </button>
          <label className="reschedule-pick">
            Date
            <input
              type="date"
              onChange={(event) => {
                if (event.target.value) choose(moveSpanPatch(entry, event.target.value));
              }}
            />
          </label>
          {entry.recur !== "none" && <span className="reschedule-note">Moves the repeating series. Use the editor for one occurrence.</span>}
        </span>
      )}
    </span>
  );
}
