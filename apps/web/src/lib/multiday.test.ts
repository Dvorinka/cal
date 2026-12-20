import { describe, expect, it } from "vitest";
import { addDaysIso, datesInSpan, daysBetween, endDateOf, isMultiDay, moveSpanPatch, spanPosition, spansDate, timedSegmentForDate } from "./multiday";

const span = { date: "2026-11-20", endDate: "2026-11-22" };

describe("multi-day spans", () => {
  it("treats missing or same-day endDate as single-day", () => {
    expect(endDateOf({ date: "2026-11-20" })).toBe("2026-11-20");
    expect(endDateOf({ date: "2026-11-20", endDate: "2026-11-20" })).toBe("2026-11-20");
    expect(isMultiDay({ date: "2026-11-20" })).toBe(false);
  });

  it("expands only the visible part of an inclusive span", () => {
    expect(datesInSpan(span, "2026-11-19", "2026-11-21")).toEqual(["2026-11-20", "2026-11-21"]);
    expect(datesInSpan(span, "2026-11-23", "2026-11-24")).toEqual([]);
    expect(daysBetween("2026-11-20", "2026-11-22")).toBe(2);
    expect(addDaysIso("2026-11-30", 2)).toBe("2026-12-02");
    expect(moveSpanPatch(span, "2026-12-01")).toEqual({ date: "2026-12-01", endDate: "2026-12-03" });
    expect(moveSpanPatch({ date: "2026-11-20" }, "2026-12-01")).toEqual({ date: "2026-12-01" });
  });

  it("reports occurrence positions", () => {
    expect(spansDate(span, "2026-11-21")).toBe(true);
    expect(spanPosition(span, "2026-11-20")).toBe("start");
    expect(spanPosition(span, "2026-11-21")).toBe("middle");
    expect(spanPosition(span, "2026-11-22")).toBe("end");
    expect(spanPosition({ date: "2026-11-20" }, "2026-11-20")).toBe("single");
  });

  it("clips timed events at day boundaries", () => {
    const overnight = { date: "2026-11-20", endDate: "2026-11-22", startTime: "22:00", endTime: "02:00" };
    expect(timedSegmentForDate(overnight, "2026-11-20")).toEqual({ start: 1320, end: 1440 });
    expect(timedSegmentForDate(overnight, "2026-11-21")).toEqual({ start: 0, end: 1440 });
    expect(timedSegmentForDate(overnight, "2026-11-22")).toEqual({ start: 0, end: 120 });
  });
});
