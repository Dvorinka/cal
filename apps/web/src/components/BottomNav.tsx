import { CalendarDays, ListChecks, Menu, StickyNote, Sun } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useUi } from "../stores/ui";

const TABS: { to: string; label: string; icon: typeof Sun; end?: boolean }[] = [
  { to: "/today", label: "Today", icon: Sun },
  { to: "/", label: "Calendar", icon: CalendarDays, end: true },
  { to: "/tasks", label: "Tasks", icon: ListChecks },
  { to: "/notes", label: "Notes", icon: StickyNote },
];

export function BottomNav() {
  const toggleSidebar = useUi((state) => state.toggleSidebar);
  return (
    <nav className="bottom-nav" aria-label="Primary">
      {TABS.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => `tab ${isActive ? "active" : ""}`}>
          <Icon size={18} />
          <span>{label}</span>
        </NavLink>
      ))}
      <button type="button" className="tab" onClick={toggleSidebar} aria-label="More">
        <Menu size={18} />
        <span>More</span>
      </button>
    </nav>
  );
}
