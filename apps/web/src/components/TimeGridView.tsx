import type { CalendarDensity, Entry, FeedEvent, Holiday } from "@cal/api-client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { hourHeightForDensity } from "../lib/density";
import { draggedEntryId, dropTargetProps, startEntryDrag } from "../lib/dnd";
import { layoutLanes } from "../lib/lanes";
import { addDaysIso, daysBetween, endDateOf, isMultiDay, moveSpanPatch, spanPosition, spansDate, timedSegmentForDate } from "../lib/multiday";
import {
  formatTime,
  iso,
  minutesToTime,
  timeToMinutes,
  todayIso,
  weekDays,
  type CalendarView,
  type WeekStartPref,
} from "../lib/date";
import type { PersonOccurrence } from "../lib/people";
import { useUi } from "../stores/ui";
import { EntryChip } from "./EntryChip";
import { PersonChip } from "./PersonChip";

const HOURS = Array.from({ length: 24 }, (_, i) => i);

interface Props {
  view: CalendarView;
  anchor: Date;
  entries: Entry[];
  feedEvents: FeedEvent[];
  holidays: Holiday[];
  personDates?: PersonOccurrence[];
  weekStart: WeekStartPref;
  density?: CalendarDensity;
  onMoveEntry: (id: string, patch: { date?: string; endDate?: string; startTime?: string; endTime?: string }, action?: "moved" | "resized") => void;
}

const RESIZE_STEP = 15;

type ResizeEdge = "start" | "end";

interface ResizePreview {
  id: string;
  edge: ResizeEdge;
  minutes: number;
}

interface ResizeDrag extends ResizePreview {
  pointerY: number;
  originMinutes: number;
}

function resizeBounds(entry: Entry, edge: ResizeEdge): { min: number; max: number } {
  const start = timeToMinutes(entry.startTime) ?? 0;
  const end = timeToMinutes(entry.endTime) ?? start + 60;
  if (edge === "start") {
    return { min: 0, max: isMultiDay(entry) ? 1439 : Math.max(0, end - 1) };
  }
  return { min: Math.min(1439, (isMultiDay(entry) ? 0 : start) + 1), max: 1439 };
}

function clampResize(entry: Entry, edge: ResizeEdge, minutes: number): number {
  const bounds = resizeBounds(entry, edge);
  const snapped = Math.round(minutes / RESIZE_STEP) * RESIZE_STEP;
  return Math.max(bounds.min, Math.min(bounds.max, snapped));
}

export function TimeGridView({ view, anchor, entries, feedEvents, holidays, personDates = [], weekStart, density, onMoveEntry }: Props) {
  const selectDate = useUi((state) => state.selectDate);
  const selectedDate = useUi((state) => state.selectedDate);
  const openCreate = useUi((state) => state.openCreate);
  const openEdit = useUi((state) => state.openEdit);
  const setContextMenu = useUi((state) => state.setContextMenu);
  const headerRef = useRef<HTMLDivElement>(null);
  const allDayRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const resizeDrag = useRef<ResizeDrag | null>(null);
  const [resizePreview, setResizePreview] = useState<ResizePreview | null>(null);
  const [now, setNow] = useState(() => new Date());
  const today = todayIso();
  const hourH = hourHeightForDensity(density);

  const days = useMemo(() => (view === "day" ? [anchor] : weekDays(anchor, weekStart)), [view, anchor, weekStart]);
  const cols = days.length;
  const dates = useMemo(() => days.map(iso), [days]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const syncHorizontalScroll = (left: number) => {
    if (headerRef.current) headerRef.current.scrollLeft = left;
    if (allDayRef.current) allDayRef.current.scrollLeft = left;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, (now.getHours() - 2) * hourH);
    const todayIndex = dates.indexOf(today);
    const gutterWidth = 42;
    const columnWidth = 88;
    const gridWidth = gutterWidth + cols * columnWidth;
    if (gridWidth > el.clientWidth) {
      const target = todayIndex >= 0
        ? gutterWidth + todayIndex * columnWidth - (el.clientWidth - columnWidth) / 2
        : 0;
      el.scrollLeft = Math.max(0, Math.min(gridWidth - el.clientWidth, target));
      syncHorizontalScroll(el.scrollLeft);
    }
  }, [view, anchor, hourH, cols, today, dates]);

  const timed = useMemo(() => entries.filter((entry) => timeToMinutes(entry.startTime) !== undefined), [entries]);
  const untimed = useMemo(() => entries.filter((entry) => timeToMinutes(entry.startTime) === undefined), [entries]);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  function beginResize(event: React.PointerEvent<HTMLDivElement>, entry: Entry, edge: ResizeEdge, minutes: number) {
    event.preventDefault();
    event.stopPropagation();
    resizeDrag.current = { id: entry.id, edge, minutes, pointerY: event.clientY, originMinutes: minutes };
    setResizePreview({ id: entry.id, edge, minutes });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveResize(event: React.PointerEvent<HTMLDivElement>, entry: Entry, edge: ResizeEdge) {
    const drag = resizeDrag.current;
    if (!drag || drag.id !== entry.id || drag.edge !== edge) return;
    event.preventDefault();
    const deltaMinutes = ((event.clientY - drag.pointerY) / hourH) * 60;
    const minutes = clampResize(entry, edge, drag.originMinutes + deltaMinutes);
    if (minutes === drag.minutes) return;
    drag.minutes = minutes;
    setResizePreview({ id: entry.id, edge, minutes });
  }

  function finishResize(event: React.PointerEvent<HTMLDivElement>, entry: Entry, edge: ResizeEdge) {
    const drag = resizeDrag.current;
    if (!drag || drag.id !== entry.id || drag.edge !== edge) return;
    event.preventDefault();
    event.stopPropagation();
    resizeDrag.current = null;
    setResizePreview(null);
    if (drag.minutes !== drag.originMinutes) {
      onMoveEntry(entry.id, edge === "start" ? { startTime: minutesToTime(drag.minutes) } : { endTime: minutesToTime(drag.minutes) }, "resized");
    }
  }

  function cancelResize(entry: Entry, edge: ResizeEdge) {
    if (resizeDrag.current?.id !== entry.id || resizeDrag.current.edge !== edge) return;
    resizeDrag.current = null;
    setResizePreview(null);
  }

  function keyResize(event: React.KeyboardEvent<HTMLDivElement>, entry: Entry, edge: ResizeEdge, minutes: number) {
    const bounds = resizeBounds(entry, edge);
    let next = minutes;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = minutes + RESIZE_STEP;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = minutes - RESIZE_STEP;
    else if (event.key === "Home") next = bounds.min;
    else if (event.key === "End") next = bounds.max;
    else return;
    event.preventDefault();
    event.stopPropagation();
    next = clampResize(entry, edge, next);
    if (next !== minutes) {
      onMoveEntry(entry.id, edge === "start" ? { startTime: minutesToTime(next) } : { endTime: minutesToTime(next) }, "resized");
    }
  }

  function resizeHandle(entry: Entry, edge: ResizeEdge, minutes: number, style: React.CSSProperties) {
    const bounds = resizeBounds(entry, edge);
    const labelEdge = edge === "start" ? "start" : "end";
    return (
      <div
        key={`${entry.id}-${edge}-resize`}
        className={`tg-resize-handle color-${entry.color}`}
        style={style}
        role="slider"
        tabIndex={0}
        aria-label={`Resize ${labelEdge} of ${entry.title}`}
        aria-orientation="vertical"
        aria-valuemin={bounds.min}
        aria-valuemax={bounds.max}
        aria-valuenow={minutes}
        aria-valuetext={formatTime(minutesToTime(minutes))}
        onPointerDown={(event) => beginResize(event, entry, edge, minutes)}
        onPointerMove={(event) => moveResize(event, entry, edge)}
        onPointerUp={(event) => finishResize(event, entry, edge)}
        onPointerCancel={() => cancelResize(entry, edge)}
        onKeyDown={(event) => keyResize(event, entry, edge, minutes)}
        onClick={(event) => event.stopPropagation()}
      />
    );
  }

  return (
    <div className="timegrid" style={{ "--cols": cols, "--hour-h": `${hourH}px` } as React.CSSProperties}>
      <div className="tg-header" ref={headerRef}>
        <div className="tg-corner" />
        {days.map((day, i) => (
          <div
            key={dates[i]}
            className={`tg-day-head ${dates[i] === today ? "today" : ""} ${dates[i] === selectedDate ? "selected" : ""}`}
            onClick={() => selectDate(dates[i])}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                selectDate(dates[i]);
              }
            }}
            role="button"
            tabIndex={0}
            aria-label={`Select ${dates[i]}`}
            aria-pressed={dates[i] === selectedDate}
          >
            <span className="dow">{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
            <span className="num">{day.getDate()}</span>
          </div>
        ))}
      </div>

      <div className="tg-allday" ref={allDayRef}>
        <div className="tg-allday-label">All day</div>
        {days.map((day, i) => {
          const date = dates[i];
          const dayHolidays = holidays.filter((h) => h.date === date);
          return (
            <div
              key={date}
              className="tg-allday-cell"
              {...dropTargetProps((event) => {
                const id = draggedEntryId(event);
                if (id) {
                  const moved = entries.find((entry) => entry.id === id);
                  onMoveEntry(id, { ...(moved ? moveSpanPatch(moved, date) : { date }), startTime: "", endTime: "" });
                }
              })}
            >
              {dayHolidays.map((h) => (
                <div key={h.id} className="tg-holiday">
                  {h.name}
                </div>
              ))}
              {untimed
                .filter((entry) => spansDate(entry, date))
                .map((entry) => (
                  <EntryChip key={entry.id} entry={entry} showTime={false} spanPosition={spanPosition(entry, date)} />
                ))}
              {feedEvents
                .filter((e) => spansDate(e, date) && timeToMinutes(e.startTime) === undefined)
                .map((e) => (
                  <div key={e.id} className={`feed-chip color-${e.color} span-${spanPosition(e, date)}`} title={`${e.title} — ${e.feedName}`}>
                    <span className="title">{e.title}</span>
                  </div>
                ))}
              {personDates
                .filter((p) => p.date === date)
                .map((p) => (
                  <PersonChip key={p.id} occasion={p} />
                ))}
            </div>
          );
        })}
      </div>

      <div className="tg-scroll" ref={scrollRef} role="region" aria-label="Timed schedule" tabIndex={0} onScroll={(event) => syncHorizontalScroll(event.currentTarget.scrollLeft)}>
        <div className="tg-body">
          <div className="tg-gutter">
            {HOURS.map((hour) => (
              <span key={hour} className="tg-hour-label" style={{ top: hour * hourH }}>
                {hour === 0 ? "" : minutesToTime(hour * 60)}
              </span>
            ))}
          </div>
          {days.map((day, i) => {
            const date = dates[i];
            const dayItems = layoutLanes([
              ...timed
                .filter((entry) => spansDate(entry, date))
                .map((entry) => {
                  const segment = timedSegmentForDate(entry, date);
                  let start = segment.start;
                  let end = segment.end;
                  if (resizePreview?.id === entry.id) {
                    if (resizePreview.edge === "start" && date === entry.date) start = resizePreview.minutes;
                    if (resizePreview.edge === "end" && date === endDateOf(entry)) end = resizePreview.minutes;
                  }
                  return { kind: "entry" as const, entry, start, end: Math.max(end, start + 25), actualStart: start, actualEnd: end };
                }),
              ...feedEvents
                .filter((event) => spansDate(event, date) && timeToMinutes(event.startTime) !== undefined)
                .map((event) => {
                  const segment = timedSegmentForDate(event, date);
                  return {
                    kind: "feed" as const,
                    event,
                    start: segment.start,
                    end: Math.max(segment.end, segment.start + 25),
                    actualStart: segment.start,
                    actualEnd: segment.end,
                  };
                }),
            ]);
            return (
              <div
                key={date}
                className={`tg-col ${date === today ? "today" : ""}`}
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const minutes = Math.round(((event.clientY - rect.top) / hourH) * 60 / 30) * 30;
                  selectDate(date);
                  openCreate(date, minutesToTime(Math.max(0, Math.min(1410, minutes))));
                }}
                {...dropTargetProps((event) => {
                  const id = draggedEntryId(event);
                  if (!id) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const minutes = Math.round(((event.clientY - rect.top) / hourH) * 60 / 30) * 30;
                  const start = minutesToTime(Math.max(0, Math.min(1410, minutes)));
                  const moved = entries.find((e) => e.id === id);
                  const duration =
                    moved && moved.startTime && moved.endTime
                      ? (timeToMinutes(moved.endTime) ?? 60) - (timeToMinutes(moved.startTime) ?? 0)
                      : 60;
                  const end = minutesToTime(Math.min(1439, Math.max(0, Math.min(1410, minutes)) + duration));
                  const patch: { date: string; startTime: string; endTime: string; endDate?: string } = { date, startTime: start, endTime: end };
                  if (moved && isMultiDay(moved)) {
                    patch.endTime = moved.endTime ?? end;
                    patch.endDate = addDaysIso(date, daysBetween(moved.date, moved.endDate ?? moved.date));
                  }
                  onMoveEntry(id, patch);
                })}
              >
                {HOURS.map((hour) => (
                  <div key={hour} className="tg-hour-line" style={{ top: hour * hourH }} />
                ))}
                {dayItems.map((item) => {
                  const { start, end, actualStart, actualEnd, lane, lanes: laneCount } = item;
                  const laneStyle = {
                    top: (start / 60) * hourH,
                    height: Math.max(20, ((end - start) / 60) * hourH - 2),
                    left: `calc(${(lane / laneCount) * 100}% + 3px)`,
                    right: `calc(${((laneCount - lane - 1) / laneCount) * 100}% + 3px)`,
                  };
                  if (item.kind === "feed") {
                    const event = item.event;
                    const position = spanPosition(event, date);
                    const timeLabel = position === "start"
                      ? `${formatTime(event.startTime!)} -`
                      : position === "middle"
                        ? "Continues"
                        : position === "end"
                          ? `- ${formatTime(event.endTime ?? minutesToTime(end))}`
                          : `${formatTime(event.startTime!)} - ${formatTime(event.endTime ?? minutesToTime(start + 60))}`;
                    return (
                      <div
                        key={event.id}
                        className={`tg-event feed-event color-${event.color} span-${position}`}
                        style={laneStyle}
                        title={`${event.title} — ${event.feedName}${event.location ? ` · ${event.location}` : ""}`}
                      >
                        <div className="t">{event.title}</div>
                        {(end - start) * (hourH / 60) > 34 && <div className="time">{timeLabel}</div>}
                      </div>
                    );
                  }
                  const entry = item.entry;
                  const position = spanPosition(entry, date);
                  const displayStartTime = resizePreview?.id === entry.id && resizePreview.edge === "start" && date === entry.date
                    ? minutesToTime(actualStart)
                    : entry.startTime!;
                  const displayEndTime = resizePreview?.id === entry.id && resizePreview.edge === "end" && date === endDateOf(entry)
                    ? minutesToTime(actualEnd)
                    : entry.endTime ?? minutesToTime(end);
                  const timeLabel = position === "start"
                    ? `${formatTime(displayStartTime)} -`
                    : position === "middle"
                      ? "Continues"
                      : position === "end"
                        ? `- ${formatTime(displayEndTime)}`
                        : `${formatTime(displayStartTime)} - ${formatTime(displayEndTime)}`;
                  const laneHorizontal = { left: laneStyle.left, right: laneStyle.right };
                  const handleTop = (minutes: number) => Math.max(0, Math.min(24 * hourH - 10, (minutes / 60) * hourH - 5));
                  return (
                    <Fragment key={entry.id}>
                      <div
                        className={`tg-event color-${entry.color} ${entry.completed ? "done" : ""} span-${position}`}
                        style={laneStyle}
                        draggable
                        role="button"
                        tabIndex={0}
                        aria-label={`${entry.title}, ${entry.startTime ?? "all day"}${position === "single" ? "" : `, multi-day event ${position} day`}`}
                        onDragStart={(event) => {
                          event.stopPropagation();
                          startEntryDrag(event, entry.id);
                          event.currentTarget.classList.add("dragging");
                        }}
                        onDragEnd={(event) => event.currentTarget.classList.remove("dragging")}
                        onClick={(event) => {
                          event.stopPropagation();
                          openEdit(entry);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            event.stopPropagation();
                            openEdit(entry);
                          }
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setContextMenu({ x: event.clientX, y: event.clientY, entry });
                        }}
                        title={entry.title}
                      >
                        <div className="t">{entry.title}</div>
                        {(end - start) * (hourH / 60) > 34 && <div className="time">{timeLabel}</div>}
                      </div>
                      {(position === "single" || position === "start") && resizeHandle(entry, "start", actualStart, {
                        ...laneHorizontal,
                        top: handleTop(start),
                        height: 10,
                      })}
                      {(position === "single" || position === "end") && resizeHandle(entry, "end", actualEnd, {
                        ...laneHorizontal,
                        top: handleTop(end),
                        height: 10,
                      })}
                    </Fragment>
                  );
                })}
                {date === today && <div className="tg-now" style={{ top: (nowMinutes / 60) * hourH }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
