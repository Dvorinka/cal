import type { Accent, AdminConfig, RestorePreview, SessionInfo, User } from "@cal/api-client";
import { Bell, BellOff, CalendarDays, Copy, Database, Download, FileText, LayoutGrid, LogOut, Plus, RefreshCw, SlidersHorizontal, Trash2, Upload, UserRound, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { disablePush, enablePush, pushEnabled } from "../lib/push";
import { reportErr, usePlanner } from "../stores/planner";

const timezones: string[] = (() => {
  const zones: string[] = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // The browser's list omits UTC, which is the server default.
  return [...new Set(["UTC", local, ...zones].filter(Boolean))];
})();

const TABS = [
  { id: "general", label: "General", icon: SlidersHorizontal },
  { id: "workspaces", label: "Workspaces", icon: LayoutGrid },
  { id: "calendars", label: "Calendars", icon: CalendarDays },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "data", label: "Data", icon: Database },
  { id: "account", label: "Account", icon: UserRound },
  { id: "users", label: "Users", icon: Users, admin: true },
] as const;

const ACCENTS: { value: Accent; label: string }[] = [
  { value: "green", label: "Forest" },
  { value: "blue", label: "Lake" },
  { value: "violet", label: "Iris" },
  { value: "amber", label: "Marigold" },
  { value: "rose", label: "Rose" },
];

export function SettingsPage() {
  const route = useLocation();
  const settings = usePlanner((state) => state.settings);
  const updateSettings = usePlanner((state) => state.updateSettings);
  const countries = usePlanner((state) => state.countries);
  const entries = usePlanner((state) => state.entries);
  const loadEntries = usePlanner((state) => state.loadEntries);
  const accounts = usePlanner((state) => state.accounts);
  const loadAccounts = usePlanner((state) => state.loadAccounts);
  const addAccount = usePlanner((state) => state.addAccount);
  const removeAccount = usePlanner((state) => state.removeAccount);
  const syncAccount = usePlanner((state) => state.syncAccount);
  const importIcs = usePlanner((state) => state.importIcs);
  const restore = usePlanner((state) => state.restore);
  const api = usePlanner((state) => state.api);
  const rotateCalendarToken = usePlanner((state) => state.rotateCalendarToken);
  const toast = usePlanner((state) => state.toast);
  const user = usePlanner((state) => state.user);
  const logout = usePlanner((state) => state.logout);
  const workspaces = usePlanner((state) => state.workspaces);
  const addWorkspace = usePlanner((state) => state.addWorkspace);
  const removeWorkspace = usePlanner((state) => state.removeWorkspace);
  const [wsName, setWsName] = useState("");

  const [pushOn, setPushOn] = useState<boolean>();
  const [davName, setDavName] = useState("");
  const [davUrl, setDavUrl] = useState("");
  const [davUser, setDavUser] = useState("");
  const [davPass, setDavPass] = useState("");
  const [addingAccount, setAddingAccount] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<{ href: string; name: string }[]>([]);
  const [pushDevices, setPushDevices] = useState<{ id: string; label: string; endpoint: string }[]>([]);
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNext, setPwNext] = useState("");
  const [adminUsers, setAdminUsers] = useState<User[]>([]);
  const [adminCfg, setAdminCfg] = useState<AdminConfig>();
  const [pwSaving, setPwSaving] = useState(false);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLInputElement>(null);
  const [restorePlan, setRestorePlan] = useState<{ file: File; preview: RestorePreview } | null>(null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    void pushEnabled().then(setPushOn).catch(() => setPushOn(false));
  }, []);

  useEffect(() => {
    void loadEntries({});
    void loadAccounts();
    void api.sessions().then(setSessions).catch(reportErr("Could not load sessions"));
    void api.pushSubscriptions().then(setPushDevices).catch(reportErr("Could not load push devices"));
  }, [loadEntries, loadAccounts, api]);

  useEffect(() => {
    if (!user?.isAdmin) return;
    void api.adminUsers().then(setAdminUsers).catch(reportErr("Could not load users"));
    void api.adminConfig().then(setAdminCfg).catch(reportErr("Could not load access settings"));
  }, [api, user?.isAdmin]);

  async function toggleRegistration() {
    if (!adminCfg) return;
    try {
      const next = await api.adminUpdateConfig({ allowRegistration: !adminCfg.allowRegistration });
      setAdminCfg(next);
      toast(next.allowRegistration ? "Sign-ups open" : "Sign-ups closed");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed");
    }
  }

  async function toggleUserAdmin(target: User) {
    try {
      await api.adminSetUserAdmin(target.id, !target.isAdmin);
      setAdminUsers((list) => list.map((u) => (u.id === target.id ? { ...u, isAdmin: !target.isAdmin } : u)));
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed");
    }
  }

  async function deleteUserAccount(target: User) {
    if (!window.confirm(`Delete ${target.email}? All their data is removed — this cannot be undone.`)) return;
    try {
      await api.adminDeleteUser(target.id);
      setAdminUsers((list) => list.filter((u) => u.id !== target.id));
      toast("User deleted");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed");
    }
  }

  const stats = useMemo(() => {
    const counts = { task: 0, event: 0, note: 0, done: 0 };
    for (const entry of entries) {
      if (entry.type === "task") {
        counts.task++;
        if (entry.completed) counts.done++;
      } else if (entry.type === "note") counts.note++;
      else counts.event++;
    }
    return counts;
  }, [entries]);

  const tabs = TABS.filter((t) => !("admin" in t) || user?.isAdmin);
  // The tab lives in the URL hash, so reload and back keep the place.
  const tab = tabs.find((t) => t.id === route.hash.slice(1))?.id ?? "general";

  // On narrow screens the tabs scroll sideways; keep the current one in view.
  useEffect(() => {
    document.querySelector(".set-nav a.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);

  const set = (patch: Partial<typeof settings>) => void updateSettings({ ...settings, ...patch });

  async function submitPassword() {
    setPwSaving(true);
    try {
      await api.changePassword(pwCurrent, pwNext);
      setPwCurrent("");
      setPwNext("");
      void api.sessions().then(setSessions).catch(reportErr("Could not load sessions"));
      toast("Password changed");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed");
    } finally {
      setPwSaving(false);
    }
  }

  async function revokeSession(id: string) {
    try {
      await api.revokeSession(id);
      setSessions((s) => s.filter((x) => x.id !== id));
      toast("Session signed out");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed");
    }
  }

  async function submitAccount() {
    setAddingAccount(true);
    const ok = await addAccount({
      name: davName.trim() || undefined,
      url: davUrl.trim(),
      username: davUser.trim(),
      password: davPass,
    });
    setAddingAccount(false);
    if (ok) {
      setDavName("");
      setDavUrl("");
      setDavUser("");
      setDavPass("");
    }
  }

  async function runDiscover() {
    setDiscovering(true);
    try {
      const cols = await api.discoverCaldav({ url: davUrl.trim(), username: davUser.trim(), password: davPass });
      setDiscovered(cols);
      if (cols.length === 0) toast("No calendar collections found — check the URL");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Discovery failed");
    } finally {
      setDiscovering(false);
    }
  }

  async function removePushDevice(id: string) {
    try {
      await api.deletePushSubscription(id);
      setPushDevices((d) => d.filter((x) => x.id !== id));
      toast("Device removed");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not remove device");
    }
  }

  function togglePush() {
    const { api } = usePlanner.getState();
    if (pushOn) {
      void disablePush(api)
        .then(() => setPushOn(false))
        .catch(() => toast("Could not disable push"));
      return;
    }
    void enablePush(api)
      .then((ok) => {
        setPushOn(ok);
        toast(ok ? "Push notifications enabled" : "Notifications not available here");
      })
      .catch(() => toast("Could not enable notifications"));
  }

  const icsUrl = `${location.origin}/api/feed.ics?token=${settings.widgetToken}`;

  function copy(text: string, what: string) {
    void navigator.clipboard
      .writeText(text)
      .then(() => toast(`${what} copied`))
      .catch(() => toast("Copy failed — clipboard unavailable"));
  }

  return (
    <>
      <PageHeader title="Settings" />
      <div className="page-scroll">
        <div className="set-layout">
          <nav className="set-nav" aria-label="Settings sections">
            {tabs.map(({ id, label, icon: Icon }) => (
              <Link
                key={id}
                to={{ hash: id }}
                replace
                className={tab === id ? "active" : ""}
                aria-current={tab === id ? "page" : undefined}
              >
                <Icon size={15} />
                {label}
              </Link>
            ))}
          </nav>

          <div className="set-body">
            {tab === "general" && (
              <>
                <Group title="Appearance">
                  <Row label="Theme" htmlFor="theme">
                    <select
                      id="theme"
                      className="select"
                      value={settings.theme}
                      onChange={(e) => set({ theme: e.target.value as typeof settings.theme })}
                    >
                      <option value="system">System</option>
                      <option value="dark">Dark</option>
                      <option value="light">Light</option>
                    </select>
                  </Row>
                  <Row label="Accent colour">
                    <div className="dots">
                      {ACCENTS.map(({ value, label }) => (
                        <button
                          key={value}
                          type="button"
                          className={`dot accent-${value} ${settings.accent === value ? "active" : ""}`}
                          onClick={() => set({ accent: value })}
                          aria-label={`Accent ${label}`}
                          aria-pressed={settings.accent === value}
                          title={label}
                        />
                      ))}
                    </div>
                  </Row>
                  <Row label="Default calendar view" hint="What a new device opens on." htmlFor="view">
                    <select
                      id="view"
                      className="select"
                      value={settings.defaultView ?? "month"}
                      onChange={(e) => set({ defaultView: e.target.value as typeof settings.defaultView })}
                    >
                      <option value="month">Month</option>
                      <option value="week">Week</option>
                      <option value="day">Day</option>
                    </select>
                  </Row>
                </Group>

                <Group title="Date and region">
                  <Row label="Week starts on" htmlFor="week-start">
                    <select
                      id="week-start"
                      className="select"
                      value={settings.weekStart}
                      onChange={(e) => set({ weekStart: e.target.value as typeof settings.weekStart })}
                    >
                      <option value="monday">Monday</option>
                      <option value="sunday">Sunday</option>
                    </select>
                  </Row>
                  <Row label="Timezone" hint="Used for reminders and the calendar link." htmlFor="timezone">
                    <select
                      id="timezone"
                      className="select"
                      value={settings.timezone || "UTC"}
                      onChange={(e) => set({ timezone: e.target.value })}
                    >
                      {timezones.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </Row>
                  <Row label="Show holidays" htmlFor="holidays">
                    <Switch id="holidays" checked={settings.showHolidays} onChange={(on) => set({ showHolidays: on })} />
                  </Row>
                  <Row label="Holiday region" htmlFor="region">
                    <select
                      id="region"
                      className="select"
                      value={settings.country}
                      disabled={!settings.showHolidays}
                      onChange={(e) => set({ country: e.target.value })}
                    >
                      {countries.length === 0 && <option value={settings.country}>{settings.country}</option>}
                      {countries.map((country) => (
                        <option key={country.code} value={country.code}>
                          {country.name}
                        </option>
                      ))}
                    </select>
                  </Row>
                </Group>

                <Group title="Time tracking">
                  <Row label="Default hourly rate" hint="Applied to billable timers." htmlFor="rate">
                    <input
                      id="rate"
                      type="number"
                      min="0"
                      step="0.01"
                      className="input"
                      placeholder="Not set"
                      value={settings.defaultRate ?? ""}
                      onChange={(e) => set({ defaultRate: e.target.value === "" ? undefined : Number(e.target.value) })}
                    />
                  </Row>
                </Group>
              </>
            )}

            {tab === "workspaces" && (
                <Group title="Workspaces" hint="Separate spaces for entries, files and time. Deleting one moves its contents to Personal.">
                  {workspaces.length === 0 && <p className="set-empty">No workspaces yet. Everything is in Personal.</p>}
                  {workspaces.map((w) => (
                    <div key={w.id} className="set-item">
                      <span className="swatch" style={{ "--swatch": `var(--c-${w.color})` } as React.CSSProperties} />
                      <div className="set-item-text">
                        <strong>{w.name}</strong>
                      </div>
                      <button type="button" className="icon-btn" aria-label={`Delete ${w.name}`} onClick={() => void removeWorkspace(w.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <form
                    className="set-block set-inline"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (wsName.trim()) void addWorkspace({ name: wsName.trim() }).then((w) => w && setWsName(""));
                    }}
                  >
                    <input
                      className="input"
                      aria-label="New workspace name"
                      placeholder="New workspace name"
                      value={wsName}
                      onChange={(e) => setWsName(e.target.value)}
                    />
                    <button type="submit" className="btn btn-secondary" disabled={!wsName.trim()}>
                      <Plus size={14} /> Add
                    </button>
                  </form>
                </Group>
            )}

            {tab === "calendars" && (
              <>
                <Group title="Connected calendars" hint="Two-way CalDAV sync with Nextcloud, Radicale, Baikal, Fastmail and others.">
                  {accounts.map((a) => (
                    <div key={a.id} className="set-item">
                      <span className="swatch" style={{ "--swatch": `var(--c-${a.color})` } as React.CSSProperties} />
                      <div className="set-item-text">
                        <strong>{a.name}</strong>
                        <span>
                          {a.lastSynced ? `Synced ${new Date(a.lastSynced).toLocaleTimeString()} · ` : ""}
                          {a.url}
                        </span>
                      </div>
                      <button type="button" className="icon-btn" aria-label="Sync now" onClick={() => void syncAccount(a.id)}>
                        <RefreshCw size={14} />
                      </button>
                      <button type="button" className="icon-btn" aria-label="Disconnect" onClick={() => void removeAccount(a.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <form
                    className="set-block"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (davUrl.trim()) void submitAccount();
                    }}
                  >
                    <div className="set-form">
                      <label className="field">
                        <span>Name</span>
                        <input className="input" placeholder="Optional" value={davName} onChange={(e) => setDavName(e.target.value)} />
                      </label>
                      <label className="field">
                        <span>Calendar URL</span>
                        <input className="input" placeholder="https://…" value={davUrl} onChange={(e) => setDavUrl(e.target.value)} />
                      </label>
                      <label className="field">
                        <span>Username</span>
                        <input className="input" autoComplete="off" value={davUser} onChange={(e) => setDavUser(e.target.value)} />
                      </label>
                      <label className="field">
                        <span>Password or app password</span>
                        <input
                          className="input"
                          type="password"
                          autoComplete="new-password"
                          value={davPass}
                          onChange={(e) => setDavPass(e.target.value)}
                        />
                      </label>
                    </div>
                    {discovered.length > 0 && (
                      <div className="set-discovered">
                        {discovered.map((c) => (
                          <button
                            key={c.href}
                            type="button"
                            className="set-item"
                            onClick={() => {
                              setDavUrl(c.href);
                              if (!davName) setDavName(c.name);
                            }}
                          >
                            <div className="set-item-text">
                              <strong>{c.name}</strong>
                              <span>{c.href}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="set-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={discovering || !davUrl.trim() || !davUser.trim()}
                        onClick={() => void runDiscover()}
                      >
                        {discovering ? "Looking…" : "Find calendars"}
                      </button>
                      <button type="submit" className="btn btn-primary" disabled={addingAccount || !davUrl.trim()}>
                        {addingAccount ? "Connecting…" : "Connect"}
                      </button>
                    </div>
                  </form>
                </Group>

                <Group title="Import and subscribe">
                  <Row label="Import a calendar file" hint="Adds the events from an .ics file.">
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".ics,text/calendar"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void importIcs(file).then(() => loadEntries({}));
                      }}
                    />
                    <button type="button" className="btn btn-secondary" onClick={() => fileRef.current?.click()}>
                      <Upload size={14} /> Import .ics
                    </button>
                  </Row>
                  <div className="set-block">
                    <strong className="set-label">Subscribe link</strong>
                    <p className="set-hint">A live feed for other calendar apps. Anyone who has the link can read your events.</p>
                    <div className="set-inline">
                      <input className="input set-mono" readOnly value={icsUrl} aria-label="Subscribe link" onFocus={(e) => e.target.select()} />
                      <button type="button" className="icon-btn" aria-label="Copy feed URL" onClick={() => copy(icsUrl, "URL")}>
                        <Copy size={14} />
                      </button>
                      <button type="button" className="icon-btn" aria-label="Rotate calendar link" onClick={() => void rotateCalendarToken()}>
                        <RefreshCw size={14} />
                      </button>
                    </div>
                  </div>
                </Group>
              </>
            )}

            {tab === "notifications" && (
              <Group title="Notifications">
                <Row label="Push notifications" hint="Reminders arrive on this device even when the tab is closed.">
                  <button type="button" className="btn btn-secondary" onClick={togglePush}>
                    {pushOn ? <BellOff size={14} /> : <Bell size={14} />}
                    {pushOn ? "Turn off" : "Turn on"}
                  </button>
                </Row>
                <Row label="Morning summary" hint="One push a day with what's ahead. Leave empty for none." htmlFor="digest">
                  <input
                    id="digest"
                    type="time"
                    className="input"
                    value={settings.digestTime ?? ""}
                    onChange={(e) => set({ digestTime: e.target.value })}
                  />
                </Row>
                {pushDevices.map((d) => (
                  <div key={d.id} className="set-item">
                    <div className="set-item-text">
                      <strong>{d.label || "Device"}</strong>
                      <span>{d.endpoint}</span>
                    </div>
                    <button type="button" className="icon-btn" aria-label="Revoke device" onClick={() => void removePushDevice(d.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </Group>
            )}

            {tab === "data" && (
              <Group
                title="Your data"
                hint={`${stats.task} tasks (${stats.done} done), ${stats.event} events and ${stats.note} notes. The server also keeps 14 days of nightly backups.`}
              >
                <Row label="Export" hint="The zip also contains your uploaded files.">
                  <a className="btn btn-secondary" href="/api/export" download>
                    <Download size={14} /> JSON
                  </a>
                  <a className="btn btn-secondary" href="/api/export?format=zip" download>
                    <Download size={14} /> Zip
                  </a>
                </Row>
                <Row label="Restore" hint="Merges a backup in. Nothing you have now is overwritten.">
                  <input
                    ref={restoreRef}
                    type="file"
                    accept=".json,.zip,application/json,application/zip"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      setPreviewing(true);
                      void api
                        .restorePreview(file)
                        .then((preview) => setRestorePlan({ file, preview }))
                        .catch(reportErr("Not a Cal export file"))
                        .finally(() => setPreviewing(false));
                    }}
                  />
                  <button type="button" className="btn btn-secondary" onClick={() => restoreRef.current?.click()}>
                    <Upload size={14} /> {previewing ? "Reading…" : "Choose file"}
                  </button>
                </Row>
                {restorePlan && (
                  <div className="set-block">
                    <p className="set-hint">
                      <strong>{restorePlan.file.name}</strong> will add:
                    </p>
                    <ul className="set-hint set-list">
                      {(
                        [
                          ["entries", "entries"],
                          ["boards", "boards"],
                          ["columns", "board columns"],
                          ["timeEntries", "time entries"],
                          ["workspaces", "workspaces"],
                          ["files", "files"],
                        ] as const
                      ).map(([key, label]) => {
                        const count = restorePlan.preview[key];
                        if (!count || count.total === 0) return null;
                        return (
                          <li key={key}>
                            {count.new} {label}
                            {count.existing > 0 && ` (${count.existing} already present)`}
                          </li>
                        );
                      })}
                    </ul>
                    <div className="set-actions">
                      <button type="button" className="btn btn-secondary" onClick={() => setRestorePlan(null)}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          const file = restorePlan.file;
                          setRestorePlan(null);
                          void restore(file);
                        }}
                      >
                        Restore
                      </button>
                    </div>
                  </div>
                )}
                <Row label="Week agenda" hint="The next seven days as markdown.">
                  <a className="btn btn-secondary" href="/api/agenda?days=7" target="_blank" rel="noreferrer">
                    <FileText size={14} /> Open
                  </a>
                </Row>
              </Group>
            )}

            {tab === "account" && (
              <>
                <Group title="Account">
                  <Row label="Signed in as" hint={user?.email}>
                    <button type="button" className="btn btn-secondary" onClick={() => void logout()}>
                      <LogOut size={14} /> Sign out
                    </button>
                  </Row>
                </Group>
                <Group title="Password" hint="Changing it signs out every other session.">
                  <form
                    className="set-block"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitPassword();
                    }}
                  >
                    <div className="set-form">
                      <label className="field">
                        <span>Current password</span>
                        <input
                          className="input"
                          type="password"
                          autoComplete="current-password"
                          value={pwCurrent}
                          onChange={(e) => setPwCurrent(e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span>New password (8 characters or more)</span>
                        <input
                          className="input"
                          type="password"
                          autoComplete="new-password"
                          value={pwNext}
                          onChange={(e) => setPwNext(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="set-actions">
                      <button type="submit" className="btn btn-primary" disabled={pwSaving || pwCurrent === "" || pwNext.length < 8}>
                        {pwSaving ? "Saving…" : "Change password"}
                      </button>
                    </div>
                  </form>
                </Group>
                <Group title="Active sessions">
                  {sessions.map((s) => (
                    <div key={s.id} className="set-item">
                      <div className="set-item-text">
                        <strong>{s.current ? "This device" : s.userAgent || "Unknown device"}</strong>
                        <span>
                          {s.lastSeen ? `Active ${new Date(s.lastSeen).toLocaleString()}` : `Since ${new Date(s.createdAt).toLocaleDateString()}`}
                        </span>
                      </div>
                      {!s.current && (
                        <button type="button" className="icon-btn" aria-label="Revoke session" onClick={() => void revokeSession(s.id)}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </Group>
              </>
            )}

            {tab === "users" && user?.isAdmin && (
              <Group title="Users and access">
                {adminCfg && (
                  <Row label="Allow new sign-ups" hint="Turn off once everyone has an account." htmlFor="signups">
                    <Switch id="signups" checked={adminCfg.allowRegistration} onChange={() => void toggleRegistration()} />
                  </Row>
                )}
                {adminUsers.map((u) => (
                  <div key={u.id} className="set-item">
                    <div className="set-item-text">
                      <strong>
                        {u.email}
                        {u.isAdmin && <span className="meta-chip">admin</span>}
                        {u.id === user.id && <span className="meta-chip">you</span>}
                      </strong>
                      <span>Joined {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"}</span>
                    </div>
                    <button type="button" className="btn btn-secondary" onClick={() => void toggleUserAdmin(u)}>
                      {u.isAdmin ? "Remove admin" : "Make admin"}
                    </button>
                    {u.id !== user.id && (
                      <button type="button" className="icon-btn" aria-label={`Delete ${u.email}`} onClick={() => void deleteUserAccount(u)}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </Group>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

// Group is a titled card; its children are rows separated by hairlines.
function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h2>{title}</h2>
      {hint && <p className="set-hint">{hint}</p>}
      <div className="set-card">{children}</div>
    </section>
  );
}

// Row puts what a setting is on the left and its control on the right.
function Row({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-row-text">
        {htmlFor ? (
          <label className="set-label" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="set-label">{label}</span>
        )}
        {hint && <p className="set-hint">{hint}</p>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function Switch({ id, checked, onChange }: { id: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <span className="switch">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i />
    </span>
  );
}
