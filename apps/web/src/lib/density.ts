import type { CalendarDensity } from "@cal/api-client";

export function hourHeightForDensity(density: CalendarDensity | undefined): number {
  if (density === "comfortable") return 60;
  if (density === "compact") return 42;
  return 52;
}

export function monthVisibleCount(density: CalendarDensity | undefined, compactWidth: boolean): number {
  if (compactWidth) return 2;
  if (density === "comfortable") return 3;
  if (density === "compact") return 5;
  return 4;
}
