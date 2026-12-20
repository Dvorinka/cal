import { CalendarDays } from "lucide-react";
import { moduleForPath, moduleOn } from "./lib/modules";
import { Suspense, lazy, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AuthPanel } from "./components/AuthPanel";
import { BottomNav } from "./components/BottomNav";
import { CommandPalette } from "./components/CommandPalette";
import { ContextMenu } from "./components/ContextMenu";
import { EntryEditor } from "./components/EntryEditor";
import { LocalShell } from "./components/LocalShell";
import { Sidebar } from "./components/Sidebar";
import { Toasts } from "./components/Toasts";
import { CalendarPage } from "./pages/CalendarPage";
import { MailPage } from "./pages/MailPage"; // also loaded eagerly by LocalShell
import { TodayPage } from "./pages/TodayPage";

// Every page except the two primary routes lazy-loads on first visit.
const AgentPage = lazy(() => import("./pages/AgentPage").then((m) => ({ default: m.AgentPage })));
const BoardsPage = lazy(() => import("./pages/BoardsPage").then((m) => ({ default: m.BoardsPage })));
const ConnectionsPage = lazy(() => import("./pages/ConnectionsPage").then((m) => ({ default: m.ConnectionsPage })));
const FamilyTreePage = lazy(() => import("./pages/FamilyTreePage").then((m) => ({ default: m.FamilyTreePage })));
const FilesPage = lazy(() => import("./pages/FilesPage").then((m) => ({ default: m.FilesPage })));
const GitHubPage = lazy(() => import("./pages/GitHubPage").then((m) => ({ default: m.GitHubPage })));
const HabitsPage = lazy(() => import("./pages/HabitsPage").then((m) => ({ default: m.HabitsPage })));
const LinksPage = lazy(() => import("./pages/LinksPage").then((m) => ({ default: m.LinksPage })));
const NotesPage = lazy(() => import("./pages/NotesPage").then((m) => ({ default: m.NotesPage })));
const PeoplePage = lazy(() => import("./pages/PeoplePage").then((m) => ({ default: m.PeoplePage })));
const PersonProfilePage = lazy(() => import("./pages/PersonProfilePage").then((m) => ({ default: m.PersonProfilePage })));
const ReviewPage = lazy(() => import("./pages/ReviewPage").then((m) => ({ default: m.ReviewPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const SharedBoardPage = lazy(() => import("./pages/SharedBoardPage").then((m) => ({ default: m.SharedBoardPage })));
const SharedPeoplePage = lazy(() => import("./pages/SharedPeoplePage").then((m) => ({ default: m.SharedPeoplePage })));
const ShoppingPage = lazy(() => import("./pages/ShoppingPage").then((m) => ({ default: m.ShoppingPage })));
const TagsPage = lazy(() => import("./pages/TagsPage").then((m) => ({ default: m.TagsPage })));
const TasksPage = lazy(() => import("./pages/TasksPage").then((m) => ({ default: m.TasksPage })));
const TimePage = lazy(() => import("./pages/TimePage").then((m) => ({ default: m.TimePage })));
const TrashPage = lazy(() => import("./pages/TrashPage").then((m) => ({ default: m.TrashPage })));
const WidgetPage = lazy(() => import("./pages/WidgetPage").then((m) => ({ default: m.WidgetPage })));
import { usePlanner } from "./stores/planner";
import { useUi } from "./stores/ui";

function Shell() {
  const { user, mode } = usePlanner();
  const { paletteOpen, editor, contextMenu, selectedDate } = useUi();
  const { setView, shift, goToday, openPalette, closePalette, openCreate, setContextMenu, closeSidebar } = useUi();
  const location = useLocation();
  const navigate = useNavigate();
  const onCalendar = location.pathname === "/";

  // Global keyboard shortcuts. View-specific ones apply on the calendar only.
  useEffect(() => {
    if (!user || mode === "local") return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        paletteOpen ? closePalette() : openPalette();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (typing || paletteOpen || editor.mode !== "closed" || contextMenu) return;
      switch (event.key) {
        case "1":
        case "2":
        case "3":
          if (onCalendar) setView(event.key === "1" ? "month" : event.key === "2" ? "week" : "day");
          break;
        case "t":
          if (onCalendar) goToday();
          else navigate("/today");
          break;
        case "c":
        case "n":
          openCreate(selectedDate);
          break;
        case "/":
          event.preventDefault();
          openPalette();
          break;
        case "ArrowLeft":
        case "ArrowRight":
          if (onCalendar) {
            event.preventDefault();
            shift(event.key === "ArrowLeft" ? -1 : 1);
          }
          break;
        case "Escape":
          setContextMenu(undefined);
          closeSidebar();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [user, mode, paletteOpen, editor.mode, contextMenu, selectedDate, onCalendar, navigate, setView, shift, goToday, openPalette, closePalette, openCreate, setContextMenu, closeSidebar]);

  // Notification reminder loop — checks every 30s for entries whose
  // start time minus `remind` minutes has arrived. Fires once per entry.
  useEffect(() => {
    if (!user || mode === "local") return;
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "default") void Notification.requestPermission();
    const fired = new Set<string>();
    const check = () => {
      if (Notification.permission !== "granted") return;
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      for (const entry of usePlanner.getState().entries) {
        if (entry.remind === undefined || entry.remind === null || !entry.startTime || entry.date !== today) continue;
        if (fired.has(entry.id)) continue;
        const [h, m] = entry.startTime.split(":").map(Number);
        const at = new Date(now);
        at.setHours(h, m - entry.remind, 0, 0);
        if (now >= at) {
          fired.add(entry.id);
          new Notification(entry.title, {
            body: entry.remind === 0 ? "Starting now" : `Starts at ${entry.startTime}`,
            tag: entry.id,
            icon: "/pwa-192.png",
          });
        }
      }
    };
    check();
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
  }, [user, mode]);

  // Public shared pages render without auth.
  if (window.location.pathname.startsWith("/board/") || window.location.pathname.startsWith("/people/shared/")) {
    return (
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/board/:token" element={<SharedBoardPage />} />
          <Route path="/people/shared/:token" element={<SharedPeoplePage />} />
        </Routes>
      </Suspense>
    );
  }

  if (!user) return <AuthPanel />;
  // Local mode (Android, serverless): mail only, straight to the provider.
  if (mode === "local") return <LocalShell />;

  return (
    <main className="app-shell">
      <Sidebar />
      <section className="workspace">
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<CalendarPage />} />
            <Route path="/today" element={<TodayPage />} />
            <Route path="/tasks" element={<Gated><TasksPage /></Gated>} />
            <Route path="/habits" element={<Gated><HabitsPage /></Gated>} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/connections" element={<ConnectionsPage />} />
            <Route path="/agent" element={<AgentPage />} />
            <Route path="/notes" element={<Gated><NotesPage /></Gated>} />
            <Route path="/links" element={<Gated><LinksPage /></Gated>} />
            <Route path="/files" element={<Gated><FilesPage /></Gated>} />
            <Route path="/boards" element={<Gated><BoardsPage /></Gated>} />
            <Route path="/boards/:boardId" element={<Gated><BoardsPage /></Gated>} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/trash" element={<TrashPage />} />
            <Route path="/tags" element={<Gated><TagsPage /></Gated>} />
            <Route path="/people" element={<Gated><PeoplePage /></Gated>} />
            <Route path="/people/tree" element={<Gated><FamilyTreePage /></Gated>} />
            <Route path="/people/:id" element={<Gated><PersonProfilePage /></Gated>} />
            <Route path="/shopping" element={<Gated><ShoppingPage /></Gated>} />
            <Route path="/time" element={<Gated><TimePage /></Gated>} />
            <Route path="/mail" element={<Gated><MailPage /></Gated>} />
            <Route path="/github" element={<Gated><GitHubPage /></Gated>} />
            <Route path="/share" element={<ShareTarget />} />
            <Route path="/entry/:id" element={<EntryDeepLink />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </section>
      <BottomNav />
      <CommandPalette />
      <EntryEditor />
      <ContextMenu />
      <Toasts />
    </main>
  );
}

// Gated bounces a disabled module's route back to the calendar — the page
// isn't just hidden in nav, it's unreachable.
function Gated({ children }: { children: React.ReactNode }) {
  const settings = usePlanner((s) => s.settings);
  const location = useLocation();
  const mod = moduleForPath(location.pathname);
  if (mod && !moduleOn(settings, mod)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

// ShareTarget receives PWA share_target GETs (?title=&text=&url=) and opens
// the editor prefilled. URLs are captured inside date-bound notes; the
// standalone link entry type is legacy scope.
function ShareTarget() {
  const [params] = useSearchParams();
  const openCreate = useUi((s) => s.openCreate);
  const navigate = useNavigate();
  useEffect(() => {
    const url = params.get("url") ?? "";
    const title = params.get("title") ?? "";
    const text = params.get("text") ?? "";
    const shared = url || text;
    const isLink = /^https?:\/\//i.test(shared);
    let host = "Shared note";
    if (isLink) {
      try {
        host = new URL(shared).hostname.replace(/^www\./, "");
      } catch {
        // keep the generic title
      }
    }
    openCreate(undefined, undefined, {
      title: title || (isLink ? host : text).slice(0, 120),
      content: isLink ? `${shared}${text && text !== shared ? `\n\n${text}` : ""}` : text,
      type: "note",
    });
    navigate("/", { replace: true });
  }, [params, openCreate, navigate]);
  return null;
}

// EntryDeepLink resolves /entry/:id → opens the editor on that entry, then
// returns to the calendar. Entries may not be loaded yet on cold nav.
function EntryDeepLink() {
  const { id } = useParams();
  const entries = usePlanner((s) => s.entries);
  const openEdit = useUi((s) => s.openEdit);
  const navigate = useNavigate();
  const [attempted, setAttempted] = useState(false);
  useEffect(() => {
    if (!id) return;
    const entry = entries.find((e) => e.id === id);
    if (entry) {
      openEdit(entry);
      navigate("/", { replace: true });
    } else if (!attempted) {
      setAttempted(true);
      void usePlanner.getState().loadEntries({});
    } else {
      navigate("/", { replace: true }); // not found → calendar
    }
  }, [id, entries, attempted, openEdit, navigate]);
  return null;
}

export function App() {
  const { booted, bootstrap, settings } = usePlanner();
  const flushQueue = usePlanner((s) => s.flushQueue);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Replay offline mutations whenever connectivity returns.
  useEffect(() => {
    const on = () => void flushQueue();
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [flushQueue]);

  // Resolve theme: light | dark | system (follows prefers-color-scheme live).
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = settings.theme === "system" ? (media.matches ? "dark" : "light") : settings.theme;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.dataset.accent = settings.accent;
  }, [settings.accent]);

  if (!booted) {
    return (
      <main className="splash">
        <div className="mark">
          <CalendarDays size={24} strokeWidth={2.2} />
        </div>
      </main>
    );
  }

  return (
    <BrowserRouter>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/widget/today" element={<WidgetPage />} />
          <Route path="*" element={<Shell />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

// PageFallback is the boot splash reused while a lazy page chunk downloads.
function PageFallback() {
  return (
    <main className="splash">
      <div className="mark">
        <CalendarDays size={24} strokeWidth={2.2} />
      </div>
    </main>
  );
}
