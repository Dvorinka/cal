import {
  ApiError,
  CalApi,
  type CaldavAccount,
  type Country,
  type Entry,
  type EntryInput,
  type EntryPatch,
  type Holiday,
  type Settings,
  type User,
  type Workspace,
} from "@cal/api-client";
import { create } from "zustand";
import { useUi } from "./ui";

export interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}

let toastSeq = 0;

const defaultSettings: Settings = {
  country: "US",
  showHolidays: true,
  theme: "system",
  weekStart: "monday",
  accent: "green",
  timezone: "UTC",
  widgetToken: "",
};

interface PlannerState {
  api: CalApi;
  user?: User;
  booted: boolean;
  entries: Entry[];
  holidays: Holiday[];
  countries: Country[];
  settings: Settings;
  loading: boolean;
  error?: string;
  toasts: Toast[];
  bootstrap: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  loadEntries: (params: { from?: string; to?: string; q?: string; workspace?: string }) => Promise<void>;
  workspaces: Workspace[];
  loadWorkspaces: () => Promise<void>;
  addWorkspace: (input: { name: string; color?: string; icon?: string }) => Promise<Workspace | undefined>;
  removeWorkspace: (id: string) => Promise<void>;
  /** undefined/"" = all spaces, "none" = Personal only, uuid = that space. */
  setWorkspace: (workspace: string) => Promise<void>;
  createEntry: (input: EntryInput) => Promise<Entry | undefined>;
  updateEntry: (id: string, patch: EntryPatch) => Promise<void>;
  deleteEntry: (id: string) => Promise<void>;
  loadHolidays: (country: string, year: number) => Promise<void>;
  loadCountries: () => Promise<void>;
  accounts: CaldavAccount[];
  loadAccounts: () => Promise<void>;
  addAccount: (input: { name?: string; url: string; username: string; password: string }) => Promise<boolean>;
  removeAccount: (id: string) => Promise<void>;
  syncAccount: (id: string) => Promise<void>;
  importIcs: (file: File) => Promise<void>;
  restore: (file: File) => Promise<void>;
  rotateCalendarToken: () => Promise<void>;
  updateSettings: (settings: Settings) => Promise<void>;
  toast: (message: string, action?: Toast["action"]) => void;
  dismissToast: (id: number) => void;
}

export const usePlanner = create<PlannerState>((set, get) => ({
  api: new CalApi(),
  entries: [],
  accounts: [],
  holidays: [],
  countries: [],
  workspaces: [],
  settings: defaultSettings,
  loading: false,
  booted: false,
  toasts: [],

  async bootstrap() {
    try {
      const user = await get().api.me();
      const settings = await get().api.settings();
      set({ user, settings, booted: true });
      useUi.getState().applyDefaultView(settings.defaultView);
      void get().loadCountries();
      void get().loadWorkspaces();
    } catch (error) {
      set({ user: undefined, booted: true });
      if (!(error instanceof ApiError && error.status === 401)) reportErr("Could not reach the server")(error);
    }
  },

  async login(email, password) {
    const { user } = await get().api.login({ email, password });
    const settings = await get().api.settings();
    set({ user, settings, error: undefined });
    useUi.getState().applyDefaultView(settings.defaultView);
    void get().loadCountries();
  },

  async register(email, password) {
    const { user } = await get().api.register({ email, password });
    const settings = await get().api.settings();
    set({ user, settings, error: undefined });
    useUi.getState().applyDefaultView(settings.defaultView);
    void get().loadCountries();
  },

  async logout() {
    try {
      await get().api.logout();
    } finally {
      set({ user: undefined, entries: [], holidays: [] });
    }
  },

  async loadEntries(params) {
    set({ loading: true });
    try {
      // Workspace scope applies globally unless a caller overrides it.
      const workspace = params.workspace ?? get().settings.activeWorkspace ?? "";
      const entries = await get().api.entries({ ...params, workspace });
      set({ entries, loading: false, error: undefined });
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : "Could not load entries" });
    }
  },

  async loadWorkspaces() {
    try {
      const workspaces = await get().api.workspaces();
      set({ workspaces });
    } catch {
      set({ workspaces: [] });
    }
  },

  async addWorkspace(input) {
    try {
      const w = await get().api.createWorkspace(input);
      set({ workspaces: [...get().workspaces, w] });
      return w;
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Failed to create space");
      return undefined;
    }
  },

  async removeWorkspace(id) {
    try {
      await get().api.deleteWorkspace(id);
      set({ workspaces: get().workspaces.filter((w) => w.id !== id) });
      // If the deleted space was active, fall back to All.
      if (get().settings.activeWorkspace === id) await get().setWorkspace("");
      await get().loadEntries({});
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Failed to delete space");
    }
  },

  async setWorkspace(workspace) {
    const settings = { ...get().settings, activeWorkspace: workspace || undefined };
    await get().updateSettings(settings);
    await get().loadEntries({});
  },

  async createEntry(input) {
    try {
      // New entries inherit the active workspace (not "none" — that's Personal).
      const ws = get().settings.activeWorkspace;
      if (!input.workspaceId && ws && ws !== "none") input = { ...input, workspaceId: ws };
      const entry = await get().api.createEntry(input);
      set({ entries: [...get().entries, entry] });
      return entry;
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Failed to create entry");
      return undefined;
    }
  },

  async updateEntry(id, patch) {
    const before = get().entries;
    set({
      entries: before.map((entry) =>
        entry.id === id ? { ...entry, ...patch, remind: patch.remind === null ? undefined : (patch.remind ?? entry.remind) } : entry,
      ),
    });
    try {
      const updated = await get().api.updateEntry(id, patch);
      // Completing a recurring task spawns the next occurrence server-side; refetch.
      if (patch.completed && updated.type === "task" && updated.recur !== "none") {
        const fresh = await get().api.entries({});
        const merged = new Map(fresh.map((entry) => [entry.id, entry]));
        for (const entry of get().entries) if (!merged.has(entry.id)) merged.set(entry.id, entry);
        set({ entries: [...merged.values()] });
      } else {
        set({ entries: get().entries.map((entry) => (entry.id === id ? updated : entry)) });
      }
    } catch (error) {
      set({ entries: before });
      get().toast(error instanceof Error ? error.message : "Failed to save entry");
    }
  },

  async deleteEntry(id) {
    const snapshot = get().entries;
    const removed = snapshot.find((entry) => entry.id === id);
    const entries = snapshot.filter((entry) => entry.id !== id);
    set({ entries });
    try {
      await get().api.deleteEntry(id);
      if (removed) {
        get().toast("Entry deleted", {
          label: "Undo",
          run: () => {
            void get().createEntry({
              title: removed.title,
              content: removed.content,
              type: removed.type,
              linkUrl: removed.linkUrl,
              date: removed.date,
              startTime: removed.startTime,
              endTime: removed.endTime,
              color: removed.color,
              tags: removed.tags,
              recur: removed.recur,
            });
          },
        });
      }
    } catch (error) {
      set({ entries: snapshot });
      get().toast(error instanceof Error ? error.message : "Failed to delete entry");
    }
  },

  async loadHolidays(country, year) {
    try {
      const holidays = await get().api.holidays(country, year);
      set({ holidays });
    } catch {
      set({ holidays: [] });
    }
  },

  async loadCountries() {
    try {
      const countries = await get().api.countries();
      set({ countries });
    } catch {
      set({ countries: [] });
    }
  },

  async loadAccounts() {
    try {
      const accounts = await get().api.caldavAccounts();
      set({ accounts });
    } catch {
      set({ accounts: [] });
    }
  },

  async addAccount(input) {
    try {
      await get().api.addCaldavAccount(input);
      await get().loadAccounts();
      get().toast("Calendar connected — syncing");
      return true;
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Failed to connect");
      return false;
    }
  },

  async removeAccount(id) {
    try {
      await get().api.deleteCaldavAccount(id);
      set({ accounts: get().accounts.filter((a) => a.id !== id), entries: get().entries.filter((e) => e.accountId !== id) });
      get().toast("Calendar removed — its events stay deleted locally");
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Failed to remove");
    }
  },

  async syncAccount(id) {
    try {
      await get().api.syncCaldav(id);
      await get().loadAccounts();
      await get().loadEntries({});
      get().toast("Synced");
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Sync failed");
    }
  },

  async restore(file) {
    try {
      const out = await get().api.restore(file);
      await get().loadEntries({});
      const parts = [`${out.entries} entr${out.entries === 1 ? "y" : "ies"}`];
      if (out.boards > 0) parts.push(`${out.boards} board${out.boards === 1 ? "" : "s"}`);
      if (out.timeEntries > 0) parts.push(`${out.timeEntries} time entr${out.timeEntries === 1 ? "y" : "ies"}`);
      if (out.files > 0) parts.push(`${out.files} file${out.files === 1 ? "" : "s"}`);
      if (out.filesSkipped > 0) parts.push(`${out.filesSkipped} file${out.filesSkipped === 1 ? "" : "s"} skipped (no binary in archive)`);
      get().toast(`Restored ${parts.join(", ")}`);
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Restore failed");
    }
  },

  async importIcs(file) {
    try {
      const out = await get().api.importIcs(file);
      get().toast(`Imported ${out.imported} event${out.imported === 1 ? "" : "s"}`);
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Import failed");
    }
  },

  async rotateCalendarToken() {
    try {
      const widgetToken = await get().api.rotateWidgetToken();
      set({ settings: { ...get().settings, widgetToken } });
      get().toast("Link rotated");
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Failed to rotate link");
    }
  },

  async updateSettings(settings) {
    try {
      const saved = await get().api.updateSettings(settings);
      set({ settings: saved });
      // Changing the default view is an explicit choice — apply it here too.
      if (saved.defaultView) useUi.getState().setView(saved.defaultView);
    } catch (error) {
      get().toast(error instanceof Error ? error.message : "Failed to save settings");
    }
  },

  toast(message, action) {
    const id = ++toastSeq;
    set({ toasts: [...get().toasts, { id, message, action }] });
    window.setTimeout(() => get().dismissToast(id), 6000);
  },

  dismissToast(id) {
    set({ toasts: get().toasts.filter((toast) => toast.id !== id) });
  },
}));

// reportErr — catch handler for background reads: surfaces the failure as a toast.
export function reportErr(fallback: string) {
  return (error: unknown) => {
    usePlanner.getState().toast(error instanceof Error ? error.message : fallback);
  };
}
