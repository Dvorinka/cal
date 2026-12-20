import { describe, expect, it } from "vitest";
import { hourHeightForDensity, monthVisibleCount } from "./density";

describe("calendar density", () => {
  it("maps density to time-grid hour heights", () => {
    expect(hourHeightForDensity("comfortable")).toBe(60);
    expect(hourHeightForDensity(undefined)).toBe(52);
    expect(hourHeightForDensity("standard")).toBe(52);
    expect(hourHeightForDensity("compact")).toBe(42);
  });

  it("maps density to month chip counts with a narrow-screen cap", () => {
    expect(monthVisibleCount("comfortable", false)).toBe(3);
    expect(monthVisibleCount(undefined, false)).toBe(4);
    expect(monthVisibleCount("compact", false)).toBe(5);
    expect(monthVisibleCount("compact", true)).toBe(2);
  });
});
