import { timeToMinutes } from "./date";

export interface DateSpan {
  date: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
}

export type SpanPosition = "single" | "start" | "middle" | "end";

export function endDateOf(item: DateSpan): string {
  return item.endDate && item.endDate > item.date ? item.endDate : item.date;
}

export function isMultiDay(item: DateSpan): boolean {
  return endDateOf(item) > item.date;
}

export function spansDate(item: DateSpan, date: string): boolean {
  return item.date <= date && date <= endDateOf(item);
}

export function spanPosition(item: DateSpan, date: string): SpanPosition {
  if (!spansDate(item, date) || !isMultiDay(item)) return "single";
  if (date === item.date) return "start";
  if (date === endDateOf(item)) return "end";
  return "middle";
}

export function datesInSpan(item: DateSpan, from: string, to: string): string[] {
  const start = item.date > from ? item.date : from;
  const end = endDateOf(item) < to ? endDateOf(item) : to;
  if (start > end) return [];
  const out: string[] = [];
  for (let day = start; day <= end; day = addDaysIso(day, 1)) {
    out.push(day);
  }
  return out;
}

export function daysBetween(start: string, end: string): number {
  return Math.round((dayMs(end) - dayMs(start)) / 86_400_000);
}

export function addDaysIso(date: string, days: number): string {
  return isoDay(dayMs(date) + days * 86_400_000);
}

/** Date patch that moves a span while preserving its inclusive length. */
export function moveSpanPatch(item: DateSpan, date: string): { date: string; endDate?: string } {
  if (!isMultiDay(item)) return { date };
  return { date, endDate: addDaysIso(date, daysBetween(item.date, endDateOf(item))) };
}

/** The visible timed portion of an event on one day, in minutes after midnight. */
export function timedSegmentForDate(item: DateSpan, date: string): { start: number; end: number } {
  const startTime = timeToMinutes(item.startTime) ?? 0;
  const endTime = timeToMinutes(item.endTime) ?? startTime + 60;
  if (!isMultiDay(item)) return { start: startTime, end: endTime };
  return {
    start: date === item.date ? startTime : 0,
    end: date === endDateOf(item) ? endTime : 1440,
  };
}

function dayMs(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
