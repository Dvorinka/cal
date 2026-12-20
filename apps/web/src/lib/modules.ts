import type { EntryType, Settings } from "@cal/api-client";

export type ModuleTier = "core" | "optional" | "legacy";

// Feature modules - each maps a settings.modules key to the routes and nav
// entries it gates. Calendar and Today are always on. Core modules default
// on, optional modules default off, and legacy modules default off because
// they are leaving the product. Explicit user settings always win during
// the migration window.
export const MODULES = [
  { key: "tasks", label: "Tasks", hint: "Dated commitments, overdue work, habits", tier: "core", defaultOn: true },
  { key: "notes", label: "Notes", hint: "Markdown context tied to days", tier: "core", defaultOn: true },
  { key: "people", label: "People", hint: "Birthdays, anniversaries, important dates", tier: "core", defaultOn: true },
  { key: "boards", label: "Boards", hint: "Optional planning lens over dated tasks", tier: "optional", defaultOn: false },
  { key: "links", label: "Links", hint: "Legacy bookmark library", tier: "legacy", defaultOn: false },
  { key: "files", label: "Files", hint: "Legacy file bin; attachments remain in notes/people", tier: "legacy", defaultOn: false },
  { key: "time", label: "Time tracking", hint: "Legacy timers, timesheet, billing", tier: "legacy", defaultOn: false },
  { key: "github", label: "GitHub", hint: "Legacy issue/PR inbox", tier: "legacy", defaultOn: false },
  { key: "mail", label: "Mail", hint: "Legacy IMAP/SMTP inbox", tier: "legacy", defaultOn: false },
  { key: "tags", label: "Tags", hint: "Legacy standalone tag browser", tier: "legacy", defaultOn: false },
  { key: "shopping", label: "Shopping", hint: "Legacy shopping lists", tier: "legacy", defaultOn: false },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];

const DEFAULT_ON: Record<ModuleKey, boolean> = Object.fromEntries(
  MODULES.map((m) => [m.key, m.defaultOn]),
) as Record<ModuleKey, boolean>;

/** Module state: explicit settings win; otherwise the product-scope default applies. */
export function moduleOn(settings: Settings | undefined, key: ModuleKey): boolean {
  const explicit = settings?.modules?.[key];
  return typeof explicit === "boolean" ? explicit : DEFAULT_ON[key];
}

/** Entry type -> feature module. Events are part of the always-on calendar core. */
export function moduleForEntryType(type: EntryType): ModuleKey | null {
  if (type === "task") return "tasks";
  if (type === "note") return "notes";
  if (type === "link") return "links";
  return null;
}

/** Type used for a new entry after module policy is applied. */
export function creationEntryType(settings: Settings | undefined, requested: EntryType = "task"): EntryType {
  const module = moduleForEntryType(requested);
  if (!module || moduleOn(settings, module)) return requested;
  if (requested === "link") return moduleOn(settings, "notes") ? "note" : "event";
  return "event";
}

/** Route → module key. Used for access gating and nav filtering. */
export function moduleForPath(path: string): ModuleKey | null {
  if (path.startsWith("/tasks") || path.startsWith("/habits")) return "tasks";
  if (path.startsWith("/boards")) return "boards";
  if (path.startsWith("/notes")) return "notes";
  if (path.startsWith("/links")) return "links";
  if (path.startsWith("/files")) return "files";
  if (path.startsWith("/time")) return "time";
  if (path.startsWith("/github")) return "github";
  if (path.startsWith("/mail")) return "mail";
  if (path.startsWith("/tags")) return "tags";
  if (path.startsWith("/people")) return "people";
  if (path.startsWith("/shopping")) return "shopping";
  return null;
}
