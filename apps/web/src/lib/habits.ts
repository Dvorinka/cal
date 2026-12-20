import type { Entry, Habit } from "@cal/api-client";

/** Open occurrence a habit can be checked off. Series identity wins so a series-scoped rename does not strand the habit; legacy rows fall back to the title. */
export function openHabitOccurrence(entries: Entry[], habit: Pick<Habit, "title" | "seriesId">, today: string): Entry | undefined {
  let best: Entry | undefined;
  for (const entry of entries) {
    if (entry.type !== "task" || entry.completed) continue;
    if (habit.seriesId ? entry.seriesId !== habit.seriesId : entry.title !== habit.title) continue;
    if (!entry.tags.includes("habit")) continue;
    if (entry.date > today) continue;
    if (!best || entry.date > best.date) best = entry;
  }
  return best;
}
