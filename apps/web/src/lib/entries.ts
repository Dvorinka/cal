import type { Entry, EntryPatch } from "@cal/api-client";
import { minutesToTime, timeToMinutes } from "./date";

export interface TaskGroups {
  overdue: Entry[];
  today: Entry[];
  upcoming: Entry[];
  done: Entry[];
}

/** Buckets tasks into overdue / today / upcoming / done, each sorted for scanning. */
export function groupTasks(entries: Entry[], today: string): TaskGroups {
  const groups: TaskGroups = { overdue: [], today: [], upcoming: [], done: [] };
  for (const entry of entries) {
    if (entry.type !== "task") continue;
    if (entry.completed) groups.done.push(entry);
    else if (entry.date < today) groups.overdue.push(entry);
    else if (entry.date === today) groups.today.push(entry);
    else groups.upcoming.push(entry);
  }
  const byStart = (a: Entry, b: Entry) =>
    (timeToMinutes(a.startTime) ?? 9999) - (timeToMinutes(b.startTime) ?? 9999) || a.createdAt.localeCompare(b.createdAt);
  groups.overdue.sort((a, b) => a.date.localeCompare(b.date) || byStart(a, b));
  groups.today.sort(byStart);
  groups.upcoming.sort((a, b) => a.date.localeCompare(b.date) || byStart(a, b));
  groups.done.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  return groups;
}


/** Patch for moving an entry onto the next half-hour slot today. */
export function laterTodayPatch(entry: Entry, now: Date, today: string): EntryPatch | undefined {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const start = Math.floor((nowMinutes + 30) / 30) * 30;
  if (start >= 24 * 60) return undefined;
  const oldStart = timeToMinutes(entry.startTime);
  const oldEnd = timeToMinutes(entry.endTime);
  const duration = oldStart !== undefined && oldEnd !== undefined && oldEnd > oldStart ? oldEnd - oldStart : 60;
  const end = Math.min(1439, start + duration);
  if (end <= start) return undefined;
  return { date: today, startTime: minutesToTime(start), endTime: minutesToTime(end) };
}

/** All tags across entries, ordered by frequency then name. */
export function allTags(entries: Entry[]): string[] {
  const counts = new Map<string, number>();
  for (const entry of entries) for (const tag of entry.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}

/** Host part of a link entry, e.g. "linear.app". */
export function linkDomain(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
