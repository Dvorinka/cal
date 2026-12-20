// Trash — soft-deleted entries. Restore returns them in place; purge is final.

import type { Entry } from "@cal/api-client";
import { RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { formatDayShort } from "../lib/date";
import { moduleForEntryType, moduleOn } from "../lib/modules";
import { reportErr, usePlanner } from "../stores/planner";

const TYPE_LABEL: Record<string, string> = { task: "Task", event: "Event", note: "Note", link: "Link" };

export function TrashPage() {
  const api = usePlanner((s) => s.api);
  const settings = usePlanner((s) => s.settings);
  const loadEntries = usePlanner((s) => s.loadEntries);
  const toast = usePlanner((s) => s.toast);
  const [items, setItems] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = () => void api.trash().then(setItems).catch(reportErr("Could not load trash")).finally(() => setLoaded(true));
  useEffect(load, [api]);

  const visibleItems = items.filter((entry) => {
    const module = moduleForEntryType(entry.type);
    return !module || moduleOn(settings, module);
  });
  const hiddenByModule = items.length - visibleItems.length;
  const sub = `${visibleItems.length} deleted item${visibleItems.length === 1 ? "" : "s"}${hiddenByModule ? ` - ${hiddenByModule} hidden by module settings` : ""}`;

  return (
    <>
      <PageHeader title="Trash" sub={sub} />
      <div className="page-scroll">
        {!loaded ? (
          <p className="panel-empty">Loading…</p>
        ) : visibleItems.length === 0 ? (
          <div className="empty-hint">
            <strong>{hiddenByModule ? "Nothing visible in trash" : "Nothing in trash"}</strong>
            <span>
              {hiddenByModule
                ? "Enable the matching module in Settings to restore or purge hidden entries."
                : "Deleted entries land here. Restore them, or purge them for good."}
            </span>
          </div>
        ) : (
          <ul className="trash-list">
            {visibleItems.map((e) => (
              <li key={e.id} className="trash-row">
                <span className="trash-type">{TYPE_LABEL[e.type] ?? e.type}</span>
                <span className="trash-title">{e.title || "Untitled"}</span>
                <span className="trash-date">{formatDayShort(e.date)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Restore ${e.title}`}
                  onClick={() =>
                    void api.restoreEntry(e.id).then(() => {
                      setItems((xs) => xs.filter((x) => x.id !== e.id));
                      void loadEntries({});
                      toast("Restored");
                    }).catch((e) => toast(e instanceof Error ? e.message : "Restore failed"))
                  }
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn danger"
                  aria-label={`Permanently delete ${e.title}`}
                  onClick={() => {
                    if (!window.confirm(`Delete "${e.title}" permanently? This can't be undone.`)) return;
                    void api.purgeEntry(e.id).then(() => setItems((xs) => xs.filter((x) => x.id !== e.id))).catch((e) => toast(e instanceof Error ? e.message : "Delete failed"));
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
