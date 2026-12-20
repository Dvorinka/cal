import { describe, expect, it } from "vitest";
import { layoutLanes } from "./lanes";

describe("layoutLanes", () => {
  it("keeps non-overlapping events full width", () => {
    const lanes = layoutLanes([
      { id: "a", start: 60, end: 120 },
      { id: "b", start: 120, end: 180 },
    ]);
    expect(lanes.map((lane) => [lane.id, lane.lane, lane.lanes])).toEqual([
      ["a", 0, 1],
      ["b", 0, 1],
    ]);
  });

  it("places overlapping events in separate lanes", () => {
    const lanes = layoutLanes([
      { id: "a", start: 60, end: 180 },
      { id: "b", start: 90, end: 120 },
    ]);
    expect(lanes.find((lane) => lane.id === "a")).toMatchObject({ lane: 0, lanes: 2 });
    expect(lanes.find((lane) => lane.id === "b")).toMatchObject({ lane: 1, lanes: 2 });
  });

  it("starts a new lane group after a chain of overlaps ends", () => {
    const lanes = layoutLanes([
      { id: "a", start: 60, end: 120 },
      { id: "b", start: 110, end: 180 },
      { id: "c", start: 180, end: 240 },
    ]);
    expect(lanes.find((lane) => lane.id === "b")?.lanes).toBe(2);
    expect(lanes.find((lane) => lane.id === "c")).toMatchObject({ lane: 0, lanes: 1 });
  });
});
