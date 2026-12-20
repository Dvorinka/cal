import { AnimatePresence, motion } from "framer-motion";
import { Check, Link2, Pencil, RotateCcw, SkipForward, Timer, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { moduleOn } from "../lib/modules";
import { usePlanner } from "../stores/planner";
import { useUi } from "../stores/ui";

export function ContextMenu() {
  const menu = useUi((state) => state.contextMenu);
  const setMenu = useUi((state) => state.setContextMenu);
  const openEdit = useUi((state) => state.openEdit);
  const updateEntry = usePlanner((state) => state.updateEntry);
  const skipEntry = usePlanner((state) => state.skipEntry);
  const deleteEntry = usePlanner((state) => state.deleteEntry);
  const api = usePlanner((state) => state.api);
  const toast = usePlanner((state) => state.toast);
  const settings = usePlanner((state) => state.settings);
  const ref = useRef<HTMLDivElement>(null);

  function startTimer(opts: { entryId: string; planned?: number; billable?: boolean }) {
    setMenu(undefined);
    void api
      .startTimer(opts)
      .then(() => toast("Timer started"))
      .catch((e) => toast(e instanceof Error ? e.message : "Could not start timer"));
  }

  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setMenu(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(undefined);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", () => setMenu(undefined), { once: true });
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [menu, setMenu]);

  const entry = menu?.entry;
  const isLink = entry?.type === "link" && Boolean(entry.linkUrl);
  const skippableSeries = Boolean(
    entry && entry.type === "task" && entry.recur !== "none" && entry.seriesRole !== "member" && entry.seriesRole !== "detached",
  );

  return (
    <AnimatePresence>
      {menu && entry && (
        <motion.div
          ref={ref}
          className="context-menu"
          style={{
            left: Math.min(menu.x, window.innerWidth - 200),
            top: Math.min(menu.y, window.innerHeight - 180),
          }}
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.12, ease: "easeOut" }}
        >
          <button
            type="button"
            onClick={() => {
              setMenu(undefined);
              openEdit(entry);
            }}
          >
            <Pencil size={14} /> Edit
          </button>
          {entry.type === "task" && (
            <button
              type="button"
              onClick={() => {
                void updateEntry(entry.id, { completed: !entry.completed });
                setMenu(undefined);
              }}
            >
              {entry.completed ? <RotateCcw size={14} /> : <Check size={14} />}
              {entry.completed ? "Reopen" : "Mark complete"}
            </button>
          )}
          {skippableSeries && (
            <button
              type="button"
              onClick={() => {
                void skipEntry(entry.id);
                setMenu(undefined);
              }}
            >
              <SkipForward size={14} /> Skip occurrence
            </button>
          )}
          {entry.type === "task" && moduleOn(settings, "time") && (
            <button type="button" onClick={() => startTimer({ entryId: entry.id })}>
              <Timer size={14} /> Start timer
            </button>
          )}
          {entry.type === "task" && moduleOn(settings, "time") && (
            <button type="button" onClick={() => startTimer({ entryId: entry.id, planned: 25 })}>
              <Timer size={14} /> Pomodoro (25m)
            </button>
          )}
          {entry.type === "task" && moduleOn(settings, "time") && settings.defaultRate != null && (
            <button type="button" onClick={() => startTimer({ entryId: entry.id, billable: true })}>
              <Timer size={14} /> Billable timer (${settings.defaultRate}/h)
            </button>
          )}
          {isLink && (
            <button
              type="button"
              onClick={() => {
                window.open(entry.linkUrl, "_blank", "noopener,noreferrer");
                setMenu(undefined);
              }}
            >
              <Link2 size={14} /> Open link
            </button>
          )}
          <div className="sep" />
          <button
            type="button"
            className="danger"
            onClick={() => {
              void deleteEntry(entry.id);
              setMenu(undefined);
            }}
          >
            <Trash2 size={14} /> Delete
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
