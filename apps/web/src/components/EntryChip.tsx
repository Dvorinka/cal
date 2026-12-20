import type { Entry } from "@cal/api-client";
import { CalendarClock, Check, Link2, Repeat, StickyNote } from "lucide-react";
import { useState } from "react";
import { startEntryDrag } from "../lib/dnd";
import { formatTime } from "../lib/date";
import type { SpanPosition } from "../lib/multiday";
import { usePlanner } from "../stores/planner";
import { useUi } from "../stores/ui";

const typeIcon = { task: Check, note: StickyNote, link: Link2, event: CalendarClock } as const;

export function EntryChip({ entry, showTime = true, spanPosition = "single" }: { entry: Entry; showTime?: boolean; spanPosition?: SpanPosition }) {
  const openEdit = useUi((state) => state.openEdit);
  const setContextMenu = useUi((state) => state.setContextMenu);
  const updateEntry = usePlanner((state) => state.updateEntry);
  const [dragging, setDragging] = useState(false);
  const TypeIcon = typeIcon[entry.type] ?? Check;
  const visibleTime = spanPosition === "middle" ? undefined : spanPosition === "end" ? (entry.endTime ?? entry.startTime) : entry.startTime;

  return (
    <button
      type="button"
      className={`entry-chip color-${entry.color} ${entry.completed ? "done" : ""} ${dragging ? "dragging" : ""} span-${spanPosition}`}
      draggable
      onDragStart={(event) => {
        setDragging(true);
        startEntryDrag(event, entry.id);
      }}
      onDragEnd={() => setDragging(false)}
      onClick={(event) => {
        event.stopPropagation();
        if (entry.type === "link" && entry.linkUrl) {
          window.open(entry.linkUrl, "_blank", "noopener");
        } else {
          openEdit(entry);
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setContextMenu({ x: event.clientX, y: event.clientY, entry });
      }}
      title={spanPosition === "single" ? entry.title : `${entry.title} - ${spanPosition} day of a multi-day event`}
      aria-label={
        spanPosition === "single"
          ? undefined
          : `${entry.title}, multi-day event, ${spanPosition} day${showTime && visibleTime ? `, ${formatTime(visibleTime)}` : ""}`
      }
    >
      <span className="tick" onClick={(e) => e.stopPropagation()}>
        {entry.type === "task" && (
          <TypeIcon
            size={11}
            strokeWidth={3}
            style={{ cursor: "pointer" }}
            onClick={(e) => {
              e.stopPropagation();
              void updateEntry(entry.id, { completed: !entry.completed });
            }}
          />
        )}
      </span>
      {showTime && visibleTime && <span className="time">{formatTime(visibleTime)}</span>}
      <span className="title">{entry.title}</span>
      {entry.recur !== "none" && <Repeat size={10} className="rep" />}
      {entry.type === "link" && <Link2 size={10} className="rep" />}
    </button>
  );
}
