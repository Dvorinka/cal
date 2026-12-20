import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

function localIsoDate(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return isoDate(date);
}

function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function addIsoDays(date: string, days: number): string {
  const next = new Date(`${date}T12:00:00`);
  next.setDate(next.getDate() + days);
  return isoDate(next);
}

function currentMondayIso(): string {
  const date = new Date();
  const mondayIndex = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - mondayIndex);
  return isoDate(date);
}

test.describe("core flows", () => {
  test("sign up → create task → complete → persists on reload", async ({ page }) => {
    await signUp(page);

    // Create via the editor
    await page.getByRole("button", { name: "New entry" }).click();
    await page.getByLabel("Title").fill("E2E task");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByText("E2E task").first()).toBeVisible();

    // Today page shows it
    await page.getByRole("link", { name: "Today" }).click();
    await expect(page.getByText("E2E task").first()).toBeVisible();

    // Complete it
    await page.getByRole("button", { name: "Complete" }).first().click();
    await expect(page.locator(".check-list li.done").first()).toBeVisible();

    // Persists across reload
    await page.reload();
    await expect(page.getByText("E2E task").first()).toBeVisible();

    // Overdue work surfaces in Needs attention and can be rescheduled without the editor.
    const overdue = await page.request.post("/api/entries", {
      data: { title: "Overdue E2E", type: "task", date: localIsoDate(-1) },
    });
    expect(overdue.ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByText("Needs attention")).toBeVisible();
    await page.getByText("Overdue E2E").hover();
    await page.getByRole("button", { name: "Reschedule Overdue E2E" }).click();
    await page.getByRole("menuitem", { name: "Tomorrow" }).click();
    await expect(page.getByText("Needs attention")).toHaveCount(0);
    const entries = await page.request.get(`/api/entries?from=${localIsoDate(-1)}&to=${localIsoDate(2)}`);
    expect(entries.ok()).toBeTruthy();
    const body = await entries.json();
    expect(body.find((entry: { title: string }) => entry.title === "Overdue E2E")?.date).toBe(localIsoDate(1));
  });

  test("journal opens a dated note once and reuses it", async ({ page }) => {
    await signUp(page);
    await page.getByRole("link", { name: "Today" }).click();
    await page.locator("header").getByRole("button", { name: "Journal" }).click();
    await expect(page.getByRole("dialog", { name: "New entry" })).toBeVisible();
    await expect(page.getByLabel("Note body")).toHaveValue(/What would make today good/);
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.locator("header").getByRole("button", { name: "Journal" }).click();
    await expect(page.getByRole("dialog", { name: "Edit entry" })).toBeVisible();
    const entries = await page.request.get(`/api/entries?from=${localIsoDate()}&to=${localIsoDate()}`);
    expect(entries.ok()).toBeTruthy();
    const body = await entries.json();
    expect(body.filter((entry: { title: string; type: string }) => entry.title === "Journal" && entry.type === "note")).toHaveLength(1);
  });

  test("weekly review counts events and people dates", async ({ page }) => {
    await signUp(page);
    const yesterday = localIsoDate(-1);
    const [, month, day] = yesterday.split("-").map(Number);
    const birthdayYear = month === 2 && day === 29 ? 2000 : 1990;
    const birthday = `${birthdayYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const event = await page.request.post("/api/entries", {
      data: { title: "Review event", type: "event", date: yesterday, startTime: "09:00", endTime: "09:30" },
    });
    expect(event.ok()).toBeTruthy();
    const person = await page.request.post("/api/people", {
      data: { name: "Review Person", birthday },
    });
    expect(person.ok()).toBeTruthy();

    await page.goto("/review");
    await expect(page.locator(".review-stat").filter({ hasText: "events" })).toContainText("1");
    await expect(page.locator(".review-stat").filter({ hasText: "people dates" })).toContainText("1");
    await page.goto("/today");
    await expect(page.getByText("1 event · 1 people date")).toBeVisible();
  });

  test("quick add reviews recurrence and reminder before saving", async ({ page }) => {
    await signUp(page);
    await page.getByRole("link", { name: "Tasks" }).first().click();
    await page.getByLabel("Quick add task").fill("water plants fri 7am every week remind 30m #home");
    await page.getByLabel("Quick add task").press("Enter");

    await expect(page.getByTestId("quick-add-draft")).toBeVisible();
    await expect(page.getByLabel("Quick add repeat")).toHaveValue("weekly");
    await expect(page.getByLabel("Quick add reminder")).toHaveValue("30");
    await page.getByLabel("Quick add title").fill("Water the corrected plants");
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByText("Water the corrected plants").first()).toBeVisible();

    const entries = await page.request.get("/api/entries");
    expect(entries.ok()).toBeTruthy();
    const body = await entries.json();
    const created = body.find((entry: { title: string }) => entry.title === "Water the corrected plants");
    expect(created?.recur).toBe("weekly");
    expect(created?.remind).toBe(30);
    expect(created?.tags).toContain("home");
  });

  test("habit completion stays a recurring calendar commitment", async ({ page }) => {
    await signUp(page);
    const created = await page.request.post("/api/entries", {
      data: { title: "Stretch E2E", type: "task", date: localIsoDate(), recur: "daily", tags: ["habit"] },
    });
    expect(created.ok()).toBeTruthy();

    await page.goto("/habits");
    const card = page.locator(".habit-card", { hasText: "Stretch E2E" });
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Done" }).click();
    await expect(card.getByRole("button", { name: "Up to date" })).toBeVisible();

    const entries = await page.request.get(`/api/entries?from=${localIsoDate()}&to=${localIsoDate(1)}`);
    expect(entries.ok()).toBeTruthy();
    const body = await entries.json();
    const occurrences = body.filter((entry: { title: string }) => entry.title === "Stretch E2E");
    expect(occurrences).toHaveLength(2);
    expect(occurrences.find((entry: { date: string }) => entry.date === localIsoDate())?.completed).toBe(true);
    expect(occurrences.find((entry: { date: string }) => entry.date === localIsoDate(1))?.completed).toBe(false);
  });

  test("calendar keyboard navigation, selection, and creation work without the palette", async ({ page }) => {
    await signUp(page);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Month", exact: true })).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

    await page.keyboard.press("2");
    await expect(page.getByRole("button", { name: "Week", exact: true })).toHaveClass(/active/);
    await page.keyboard.press("1");
    await expect(page.getByRole("button", { name: "Month", exact: true })).toHaveClass(/active/);

    const heading = page.locator(".topbar h1");
    const initialHeading = await heading.textContent();
    await page.keyboard.press("ArrowRight");
    await expect(heading).not.toHaveText(initialHeading ?? "");
    await page.keyboard.press("t");
    await expect(heading).toHaveText(initialHeading ?? "");

    const tomorrow = page.getByRole("button", { name: `Select ${localIsoDate(1)}` }).first();
    await tomorrow.focus();
    await page.keyboard.press("Enter");
    await expect(tomorrow).toHaveAttribute("aria-pressed", "true");

    await page.keyboard.press("c");
    await expect(page.getByRole("dialog", { name: "New entry" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press("Control+c");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("entry editor uses calendar-first defaults and language", async ({ page }) => {
    await signUp(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Week", exact: true }).click();
    await expect(page.locator(".timegrid")).toBeVisible();
    await page.locator(".tg-col").first().click({ position: { x: 24, y: 220 } });

    await expect(page.getByRole("dialog", { name: "New entry" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Event", exact: true })).toHaveClass(/active/);
    await expect(page.getByText("A block of time on the calendar.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Link/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Note", exact: true }).click();
    await expect(page.getByText("Markdown context attached to this date.")).toBeVisible();
    await expect(page.getByLabel("Date", { exact: true })).toBeVisible();
    await expect(page.getByLabel("File under", { exact: true })).toHaveCount(0);

    await page.getByLabel("Note body").fill("A date-bound note");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const created = await page.request.get("/api/entries");
    const note = (await created.json()).find((entry: { type: string }) => entry.type === "note");
    expect(note).toBeTruthy();
    expect(note.startTime).toBeUndefined();
    expect(note.endTime).toBeUndefined();
    expect(note.remind).toBeUndefined();
  });

  test("multi-day events render, edit, and keep their length when dragged", async ({ page }) => {
    await signUp(page);
    const monday = currentMondayIso();
    const tuesday = addIsoDays(monday, 1);
    const wednesday = addIsoDays(monday, 2);
    const thursday = addIsoDays(monday, 3);
    const friday = addIsoDays(monday, 4);
    const saturday = addIsoDays(monday, 5);

    const retreat = await page.request.post("/api/entries", {
      data: { title: "Retreat E2E", type: "event", date: monday, endDate: wednesday },
    });
    expect(retreat.ok()).toBeTruthy();
    const overnight = await page.request.post("/api/entries", {
      data: { title: "Overnight E2E", type: "event", date: friday, endDate: saturday, startTime: "22:00", endTime: "02:00" },
    });
    expect(overnight.ok()).toBeTruthy();

    await page.goto("/");
    const monthRetreat = page.locator(".entry-chip", { hasText: "Retreat E2E" });
    await expect(monthRetreat).toHaveCount(3);
    await expect(monthRetreat.nth(0)).toHaveClass(/span-start/);
    await expect(monthRetreat.nth(1)).toHaveClass(/span-middle/);
    await expect(monthRetreat.nth(2)).toHaveClass(/span-end/);
    await expect(page.locator(".entry-chip", { hasText: "Overnight E2E" })).toHaveCount(2);

    await page.getByRole("button", { name: "Week", exact: true }).click();
    await expect(page.locator(".tg-allday .entry-chip", { hasText: "Retreat E2E" })).toHaveCount(3);
    const overnightParts = page.locator(".tg-event", { hasText: "Overnight E2E" });
    await expect(overnightParts).toHaveCount(2);
    await expect(overnightParts.nth(0)).toContainText(/10:00 PM -|22:00 -/);
    await expect(overnightParts.nth(1)).toContainText(/- 2:00 AM|- 02:00/);
    await expect(page.getByRole("slider", { name: "Resize start of Overnight E2E" })).toHaveCount(1);
    await expect(page.getByRole("slider", { name: "Resize end of Overnight E2E" })).toHaveCount(1);
    await expect(page.getByRole("slider", { name: /Resize .*Retreat E2E/ })).toHaveCount(0);

    await page.getByRole("button", { name: `Select ${tuesday}` }).click();
    await page.getByRole("button", { name: "Day", exact: true }).click();
    const dayRetreat = page.locator(".tg-allday .entry-chip", { hasText: "Retreat E2E" });
    await expect(dayRetreat).toHaveCount(1);
    await expect(dayRetreat).toHaveClass(/span-middle/);

    await dayRetreat.click();
    await expect(page.getByRole("dialog", { name: "Edit entry" })).toBeVisible();
    await expect(page.getByLabel("End date")).toHaveValue(wednesday);
    await page.getByLabel("End date").fill(thursday);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => {
      const entries = await page.request.get("/api/entries");
      const body = await entries.json();
      return body.find((entry: { title: string }) => entry.title === "Retreat E2E")?.endDate;
    }).toBe(thursday);

    await page.getByRole("button", { name: "Month", exact: true }).click();
    const startChip = page.locator(".entry-chip.span-start", { hasText: "Retreat E2E" });
    await expect(startChip).toBeVisible();
    const fridayCell = page.locator(`.day-cell:has(button[aria-label="Select ${friday}"])`);
    await startChip.dragTo(fridayCell);
    await expect.poll(async () => {
      const entries = await page.request.get("/api/entries");
      const body = await entries.json();
      const moved = body.find((entry: { title: string }) => entry.title === "Retreat E2E");
      return moved ? `${moved.date}/${moved.endDate}` : "missing";
    }).toBe(`${friday}/${addIsoDays(friday, 3)}`);
    await expect(page.getByText("Entry moved", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => {
      const entries = await page.request.get("/api/entries");
      const body = await entries.json();
      const moved = body.find((entry: { title: string }) => entry.title === "Retreat E2E");
      return moved ? `${moved.date}/${moved.endDate}` : "missing";
    }).toBe(`${monday}/${thursday}`);
  });

  test("recurring occurrence edits detach and skip continues the series", async ({ page }) => {
    await signUp(page);
    const monday = currentMondayIso();
    const created = await page.request.post("/api/entries", {
      data: { title: "Series E2E", type: "task", date: monday, startTime: "09:00", recur: "daily", remind: 15, tags: ["series"] },
    });
    expect(created.ok()).toBeTruthy();

    await page.goto("/");
    await page.locator(".entry-chip", { hasText: "Series E2E" }).first().click();
    await expect(page.getByRole("dialog", { name: "Edit entry" })).toBeVisible();
    await expect(page.getByTestId("series-scope")).toBeVisible();
    await page.getByRole("button", { name: "Only this occurrence" }).click();
    await expect(page.getByLabel("Repeat")).toBeDisabled();
    await page.getByLabel("Title").fill("Series exception E2E");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await expect.poll(async () => {
      const entries = await page.request.get(`/api/entries?from=${monday}&to=${addIsoDays(monday, 4)}`);
      const body = await entries.json();
      const detached = body.find((entry: { title: string }) => entry.title === "Series exception E2E");
      const continuation = body.find((entry: { title: string; seriesRole: string }) => entry.title === "Series E2E" && entry.seriesRole === "head");
      return {
        detached: detached ? `${detached.recur}/${detached.seriesRole}/${detached.date}` : "missing",
        continuation: continuation ? `${continuation.recur}/${continuation.date}/${continuation.startTime}/${continuation.remind}` : "missing",
      };
    }).toEqual({
      detached: `none/detached/${monday}`,
      continuation: `daily/${addIsoDays(monday, 1)}/09:00/15`,
    });

    const continuationChip = page.locator(".entry-chip", { hasText: "Series E2E" }).first();
    await expect(continuationChip).toBeVisible();
    await continuationChip.click({ button: "right" });
    await page.getByRole("button", { name: "Skip occurrence" }).click();
    await expect(page.getByText("Occurrence skipped - series continues")).toBeVisible();

    await expect.poll(async () => {
      const entries = await page.request.get(`/api/entries?from=${monday}&to=${addIsoDays(monday, 4)}`);
      const body = await entries.json();
      const activeSeries = body.filter((entry: { title: string }) => entry.title === "Series E2E");
      return activeSeries.map((entry: { date: string; recur: string; seriesRole: string }) => `${entry.date}/${entry.recur}/${entry.seriesRole}`);
    }).toEqual([`${addIsoDays(monday, 2)}/daily/head`]);
  });

  test("timed events resize with conflict feedback and undo", async ({ page }) => {
    await signUp(page);
    const day = localIsoDate();
    for (const entry of [
      { title: "Resize focus", startTime: "09:00", endTime: "10:00" },
      { title: "Resize conflict", startTime: "10:15", endTime: "11:00" },
    ]) {
      const response = await page.request.post("/api/entries", {
        data: { ...entry, type: "event", date: day },
      });
      expect(response.ok()).toBeTruthy();
    }

    await page.goto("/");
    await page.getByRole("button", { name: "Day", exact: true }).click();
    await page.locator(".tg-scroll").evaluate((element) => {
      const hourHeight = parseFloat(getComputedStyle(element.closest(".timegrid")!).getPropertyValue("--hour-h"));
      element.scrollTop = 8 * hourHeight;
    });
    const handle = page.getByRole("slider", { name: "Resize end of Resize focus" });
    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();
    const hourHeight = await page.locator(".timegrid").evaluate((element) => parseFloat(getComputedStyle(element).getPropertyValue("--hour-h")));

    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2 + hourHeight / 2, { steps: 5 });
    await page.mouse.up();

    await expect(page.getByText("Entry resized - overlaps 1 timed entry")).toBeVisible();
    await expect.poll(async () => {
      const entries = await page.request.get("/api/entries");
      const body = await entries.json();
      return body.find((entry: { title: string }) => entry.title === "Resize focus")?.endTime;
    }).toBe("10:30");

    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => {
      const entries = await page.request.get("/api/entries");
      const body = await entries.json();
      return body.find((entry: { title: string }) => entry.title === "Resize focus")?.endTime;
    }).toBe("10:00");

    const startHandle = page.getByRole("slider", { name: "Resize start of Resize focus" });
    await startHandle.focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => {
      const entries = await page.request.get("/api/entries");
      const body = await entries.json();
      return body.find((entry: { title: string }) => entry.title === "Resize focus")?.startTime;
    }).toBe("09:15");
  });

  test("overlapping timed events render side by side", async ({ page }) => {
    await signUp(page);
    for (const entry of [
      { title: "Overlap planning", startTime: "09:00", endTime: "10:00" },
      { title: "Overlap review", startTime: "09:30", endTime: "10:30" },
    ]) {
      const response = await page.request.post("/api/entries", {
        data: { ...entry, type: "event", date: localIsoDate() },
      });
      expect(response.ok()).toBeTruthy();
    }

    await page.goto("/");
    await expect(page.getByRole("button", { name: "Month", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Week", exact: true }).click();
    const first = page.locator(".tg-event", { hasText: "Overlap planning" });
    const second = page.locator(".tg-event", { hasText: "Overlap review" });
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    const firstBox = await first.boundingBox();
    const secondBox = await second.boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    const horizontalOverlap = Math.max(
      0,
      Math.min(firstBox!.x + firstBox!.width, secondBox!.x + secondBox!.width) - Math.max(firstBox!.x, secondBox!.x),
    );
    expect(horizontalOverlap).toBeLessThanOrEqual(1);
  });

  test("mobile week keeps the time gutter and day columns aligned while scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await signUp(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Week", exact: true }).click();
    await expect(page.locator(".timegrid")).toBeVisible();

    const scrolled = await page.locator(".tg-scroll").evaluate((element) => {
      element.scrollLeft = element.scrollWidth - element.clientWidth;
      return { max: element.scrollWidth - element.clientWidth, width: element.clientWidth, scrollWidth: element.scrollWidth };
    });
    expect(scrolled.scrollWidth).toBeGreaterThan(scrolled.width);
    await expect.poll(async () => page.locator(".tg-header").evaluate((element) => element.scrollLeft)).toBe(scrolled.max);

    const positions = await page.evaluate(() => {
      const scroll = document.querySelector(".tg-scroll")!.getBoundingClientRect();
      const gutter = document.querySelector(".tg-gutter")!.getBoundingClientRect();
      const head = document.querySelector(".tg-day-head.today")!.getBoundingClientRect();
      const column = document.querySelector(".tg-col.today")!.getBoundingClientRect();
      return {
        documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        gutterOffset: gutter.left - scroll.left,
        columnDelta: Math.abs((head.left + head.right) / 2 - (column.left + column.right) / 2),
      };
    });
    expect(positions.documentOverflow).toBe(0);
    expect(positions.gutterOffset).toBe(0);
    expect(positions.columnDelta).toBeLessThanOrEqual(1);

    await page.getByRole("button", { name: "Day", exact: true }).click();
    await expect(page.locator(".timegrid")).toBeVisible();
    const dayColumnWidth = await page.locator(".tg-col").first().evaluate((element) => element.getBoundingClientRect().width);
    expect(dayColumnWidth).toBeGreaterThan(250);
  });

  test("calendar density setting persists and changes the time grid", async ({ page }) => {
    await signUp(page);
    await page.goto("/settings");
    await page.getByLabel("Calendar density").selectOption("compact");
    await expect.poll(async () => {
      const response = await page.request.get("/api/settings");
      return (await response.json()).calendarDensity;
    }).toBe("compact");

    await page.goto("/");
    await expect(page.getByRole("button", { name: "Month", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Week", exact: true }).click();
    await expect(page.locator(".timegrid")).toBeVisible();
    const hourHeight = await page.locator(".timegrid").evaluate((element) => getComputedStyle(element).getPropertyValue("--hour-h").trim());
    expect(hourHeight).toBe("42px");
  });

  test("navigation across pages + command palette", async ({ page }) => {
    await signUp(page);
    await page.getByRole("link", { name: "Tasks" }).first().click();
    await expect(page.getByPlaceholder(/dentist fri/i)).toBeVisible();
    await page.getByRole("link", { name: "Notes" }).first().click();
    await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Links" })).toHaveCount(0);
    await page.goto("/links");
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole("link", { name: "Settings" }).first().click();
    await expect(page.getByRole("heading", { name: "Appearance" })).toBeVisible();
    await expect(page.getByTestId("legacy-report")).toContainText("No optional board or legacy module data");

    const link = await page.request.post("/api/entries", {
      data: { title: "Legacy report link", type: "link", date: "2026-03-10", linkUrl: "https://example.com" },
    });
    expect(link.ok()).toBeTruthy();
    const time = await page.request.post("/api/time/log", {
      data: {
        note: "legacy report time",
        startAt: "2026-03-10T09:00:00Z",
        endAt: "2026-03-10T10:00:00Z",
        tags: ["legacy"],
      },
    });
    expect(time.ok()).toBeTruthy();
    await page.reload();
    const report = page.getByTestId("legacy-report");
    await expect(report).toContainText("1 saved link");
    await expect(report).toContainText("1 time entry");
    await expect(report).toContainText("1 distinct tag");
    await expect(report).toContainText("passwords are never exported");
    // Palette opens with ⌘K
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByPlaceholder(/search/i)).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("legacy links stay off by default and can be explicitly re-enabled", async ({ page }) => {
    await signUp(page);
    await page.getByRole("button", { name: "New entry" }).click();
    await expect(page.getByRole("button", { name: "Link", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("link", { name: "Settings" }).first().click();
    await page.getByRole("button", { name: /Links/ }).click();
    await page.getByRole("link", { name: "Links" }).first().click();
    await expect(page).toHaveURL(/\/links$/);
    await page.getByRole("button", { name: /Save link/ }).click();
    await expect(page.getByRole("button", { name: "Link", exact: true })).toBeVisible();
  });

  test("settings round-trips a theme change", async ({ page }) => {
    await signUp(page);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByLabel("Theme").selectOption("light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });
});
