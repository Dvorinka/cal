import type { Entry } from "@cal/api-client";
import { describe, expect, it } from "vitest";
import { applyTimePatch, overlappingTimedEntries } from "./conflicts";

function entry(patch: Partial<Entry> & Pick<Entry, "id" | "title" | "date">): Entry {
  return {
    content: "",
    type: "event",
    completed: false,
    pinned: false,
    color: "slate",
    tags: [],
    recur: "none",
    createdAt: "2026-11-01T00:00:00Z",
    ...patch,
  };
}

describe("overlappingTimedEntries", () => {
  const base = entry({ id: "base", title: "Base", date: "2026-11-12", startTime: "09:00", endTime: "10:00" });

  it("counts overlapping timed entries and ignores touching endpoints", () => {
    const entries = [
      base,
      entry({ id: "overlap", title: "Overlap", date: "2026-11-12", startTime: "09:30", endTime: "10:30" }),
      entry({ id: "touching", title: "Touching", date: "2026-11-12", startTime: "10:00", endTime: "11:00" }),
      entry({ id: "all-day", title: "All day", date: "2026-11-12" }),
    ];
    expect(overlappingTimedEntries(entries, base).map((item) => item.id)).toEqual(["overlap"]);
  });

  it("evaluates the patched time rather than the stored time", () => {
    const other = entry({ id: "other", title: "Other", date: "2026-11-12", startTime: "10:15", endTime: "11:00" });
    expect(overlappingTimedEntries([base, other], base)).toEqual([]);
    expect(overlappingTimedEntries([base, other], base, { endTime: "10:30" }).map((item) => item.id)).toEqual(["other"]);
  });

  it("detects overlap on middle days of multi-day spans", () => {
    const retreat = entry({ id: "retreat", title: "Retreat", date: "2026-11-10", endDate: "2026-11-12", startTime: "18:00", endTime: "09:00" });
    const middle = entry({ id: "middle", title: "Middle", date: "2026-11-11", startTime: "12:00", endTime: "13:00" });
    expect(overlappingTimedEntries([retreat, middle], retreat).map((item) => item.id)).toEqual(["middle"]);
  });

  it("does not count the entry against itself", () => {
    expect(overlappingTimedEntries([base], base)).toEqual([]);
  });

  it("normalizes empty patch strings as cleared values", () => {
    const patched = applyTimePatch(base, { endDate: "", startTime: "", endTime: "" });
    expect(patched.endDate).toBeUndefined();
    expect(patched.startTime).toBeUndefined();
    expect(patched.endTime).toBeUndefined();
  });

  it("can compare feed-shaped calendar items", () => {
    const feed = { id: "feed:one", date: "2026-11-12", startTime: "09:30", endTime: "10:30" };
    expect(overlappingTimedEntries([base, feed], base).map((item) => item.id)).toEqual(["feed:one"]);
  });
});
