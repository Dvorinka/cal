import type { Entry } from "@cal/api-client";
import { timeToMinutes } from "./date";
import { addDaysIso, endDateOf, timedSegmentForDate, type DateSpan } from "./multiday";

export interface TimePatch {
  date?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
}

/** Apply a calendar time patch locally, normalizing empty strings as clears. */
export function applyTimePatch(entry: Entry, patch: TimePatch): Entry {
  const merged = { ...entry, ...patch };
  if (patch.endDate === "") merged.endDate = undefined;
  if (patch.startTime === "") merged.startTime = undefined;
  if (patch.endTime === "") merged.endTime = undefined;
  return merged;
}

/** Timed calendar items that would overlap after applying patch to entry. */
export function overlappingTimedEntries<T extends DateSpan & { id: string }>(entries: T[], entry: Entry, patch: TimePatch = {}): T[] {
  const probe = applyTimePatch(entry, patch);
  if (timeToMinutes(probe.startTime) === undefined) return [];
  return entries.filter((other) => {
    if (other.id === entry.id || timeToMinutes(other.startTime) === undefined) return false;
    return timedSpansOverlap(probe, other);
  });
}

function timedSpansOverlap(a: DateSpan, b: DateSpan): boolean {
  const first = a.date > b.date ? a.date : b.date;
  const last = endDateOf(a) < endDateOf(b) ? endDateOf(a) : endDateOf(b);
  for (let day = first, guard = 0; day <= last && guard < 4000; day = addDaysIso(day, 1), guard++) {
    const left = timedSegmentForDate(a, day);
    const right = timedSegmentForDate(b, day);
    if (left.start < right.end && right.start < left.end) return true;
  }
  return false;
}
