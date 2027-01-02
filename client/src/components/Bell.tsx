import { Bell as BellIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AppNotification } from "../../../shared/types.ts";
import { api } from "../lib/api.ts";

const ICON: Record<string, string> = {
  paste: "⏸",
  failed: "✕",
  reminder: "⏰",
  bill: "🧾",
  brand: "💼",
  trends: "📈",
  test: "🔔",
};
const ago = (utc: string) => {
  const m = (Date.now() - new Date(`${utc.replace(" ", "T")}Z`).getTime()) / 60_000;
  return m < 1
    ? "now"
    : m < 60
      ? `${Math.round(m)}m`
      : m < 1440
        ? `${Math.round(m / 60)}h`
        : `${Math.round(m / 1440)}d`;
};

/**
 * The bell in the top bar: things that need you. Checks every 30 seconds.
 * If you allowed desktop notifications (Phone page), new ones also pop
 * up on this computer while the app is open.
 */
export function Bell({ go }: { go: (hash: string) => void }) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = async () => {
    const r = await api<{ items: AppNotification[]; unread: number }>("/notifications").catch(() => null);
    if (!r) return;
    setItems(r.items);
    setUnread(r.unread);
    // Desktop pop-ups for new, unread items (once each).
    const seen = Number(localStorage.getItem("notifSeen") || 0);
    const fresh = r.items.filter((n) => !n.read && n.id > seen);
    if (fresh.length) {
      localStorage.setItem("notifSeen", String(Math.max(...fresh.map((n) => n.id))));
      if (
        seen &&
        "Notification" in window &&
        Notification.permission === "granted" &&
        document.visibilityState !== "visible"
      )
        for (const n of fresh.slice(0, 3)) {
          const pop = new Notification(n.title, { body: n.body, tag: `cs-${n.id}`, icon: "/icons/icon-192.png" });
          pop.onclick = () => {
            focus();
            if (n.link) go(n.link);
          };
        }
    }
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", close);
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("mousedown", close);
      removeEventListener("keydown", esc);
    };
  }, [open]);

  const click = async (n: AppNotification) => {
    if (!n.read) await api("/notifications/read", "POST", { id: n.id }).catch(() => {});
    setOpen(false);
    if (n.link) go(n.link);
    load();
  };

  return (
    <div className="bell" ref={box}>
      <button
        className="icon-btn"
        aria-label={unread ? `${unread} new notification(s)` : "Notifications"}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) load();
        }}
      >
        <BellIcon size={18} />
        {unread > 0 && <em className="bell-count">{unread > 9 ? "9+" : unread}</em>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <div className="section-head">
            <h3>Notifications</h3>
            {unread > 0 && (
              <button className="sm ghost" onClick={() => api("/notifications/read", "POST", {}).then(load)}>
                Mark all read
              </button>
            )}
          </div>
          {!items.length && <p className="mut">Nothing needs you right now.</p>}
          <ul>
            {items.slice(0, 30).map((n) => (
              <li key={n.id}>
                <button className={`bell-item${n.read ? "" : " unread"}`} onClick={() => click(n)}>
                  <span className="bell-ico" aria-hidden="true">
                    {ICON[n.kind] ?? "•"}
                  </span>
                  <span className="grow">
                    <b>{n.title}</b>
                    {n.body && <small className="mut clamp">{n.body}</small>}
                  </span>
                  <small className="mut">{ago(n.created)}</small>
                </button>
              </li>
            ))}
          </ul>
          {items.some((n) => n.read) && (
            <button className="sm ghost wide" onClick={() => api("/notifications/read", "DELETE").then(load)}>
              Clear read
            </button>
          )}
        </div>
      )}
    </div>
  );
}
