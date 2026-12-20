import type { Settings } from "@cal/api-client";
import { describe, expect, it } from "vitest";
import { creationEntryType, moduleForEntryType, moduleForPath, moduleOn } from "./modules";

const settings = (modules?: Record<string, boolean>) => ({ modules }) as Settings;

describe("module defaults", () => {
  it("keeps calendar-supporting modules on when settings have no explicit value", () => {
    expect(moduleOn(settings(), "tasks")).toBe(true);
    expect(moduleOn(settings(), "notes")).toBe(true);
    expect(moduleOn(settings(), "people")).toBe(true);
  });

  it("keeps optional and legacy modules off when settings have no explicit value", () => {
    for (const key of ["boards", "links", "files", "time", "github", "mail", "tags", "shopping"] as const) {
      expect(moduleOn(settings(), key)).toBe(false);
    }
  });

  it("lets explicit settings win during the migration window", () => {
    const prefs = settings({ boards: true, tasks: false, github: true });
    expect(moduleOn(prefs, "boards")).toBe(true);
    expect(moduleOn(prefs, "tasks")).toBe(false);
    expect(moduleOn(prefs, "github")).toBe(true);
  });
});

describe("creationEntryType", () => {
  it("keeps the requested type when its module is enabled", () => {
    expect(creationEntryType(settings(), "task")).toBe("task");
    expect(creationEntryType(settings({ links: true }), "link")).toBe("link");
  });

  it("falls back to core calendar types when the requested module is disabled", () => {
    expect(creationEntryType(settings({ tasks: false }), "task")).toBe("event");
    expect(creationEntryType(settings(), "link")).toBe("note");
    expect(creationEntryType(settings({ notes: false }), "link")).toBe("event");
  });
});

describe("moduleForEntryType", () => {
  it("keeps events in the always-on calendar core", () => {
    expect(moduleForEntryType("event")).toBeNull();
    expect(moduleForEntryType("task")).toBe("tasks");
    expect(moduleForEntryType("note")).toBe("notes");
    expect(moduleForEntryType("link")).toBe("links");
  });
});

describe("moduleForPath", () => {
  it("maps legacy and core routes to their module", () => {
    expect(moduleForPath("/notes")).toBe("notes");
    expect(moduleForPath("/people/123")).toBe("people");
    expect(moduleForPath("/github")).toBe("github");
    expect(moduleForPath("/shopping")).toBe("shopping");
    expect(moduleForPath("/today")).toBeNull();
  });
});
