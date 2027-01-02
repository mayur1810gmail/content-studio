import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Star } from "lucide-react";
import type { BestTimes, DraftListItem } from "../../../shared/types.ts";
import { DraftCard } from "../components/DraftCard.tsx";
import { Icon } from "../components/Icon.tsx";
import { api, todayIso } from "../lib/api.ts";

type Props = {
  drafts: DraftListItem[];
  act: (path: string, method: string, data?: object) => void;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const iso = (d: Date) => d.toLocaleDateString("en-CA");
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
/** Monday-first week start. */
const weekStart = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const open = (d: DraftListItem) => d.status === "draft" || d.status === "approved";

/**
 * Plan view: drag a post onto a day to reschedule it (desktop), or use the
 * agenda list on a phone. The best weekday from your own numbers gets a star.
 */
export function Calendar({ drafts, act }: Props) {
  const [view, setView] = useState<"month" | "week">(() => (localStorage.getItem("calView") as "week") ?? "month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [over, setOver] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [best, setBest] = useState<BestTimes | null>(null);
  const today = todayIso();

  useEffect(() => {
    api<BestTimes>("/analytics/best-times?days=90").then(setBest, () => {});
  }, []);
  useEffect(() => {
    localStorage.setItem("calView", view);
  }, [view]);

  const days = useMemo(() => {
    if (view === "week") {
      const s = weekStart(anchor);
      return Array.from({ length: 7 }, (_, i) => addDays(s, i));
    }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const s = weekStart(first);
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const weeks = Math.ceil(((last.getTime() - s.getTime()) / 86400000 + 1) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => addDays(s, i));
  }, [view, anchor]);

  const byDay = useMemo(() => {
    const m = new Map<string, DraftListItem[]>();
    for (const d of drafts)
      if (d.date && d.status !== "rejected")
        m.set(
          d.date,
          [...(m.get(d.date) ?? []), d].sort((a, b) => (a.time ?? "09:00").localeCompare(b.time ?? "09:00")),
        );
    return m;
  }, [drafts]);
  const unscheduled = drafts.filter((d) => !d.date && open(d));
  const agenda = drafts
    .filter((d) => d.date && d.date >= today && open(d))
    .sort((a, b) => `${a.date}${a.time ?? ""}`.localeCompare(`${b.date}${b.time ?? ""}`));
  const selected = drafts.find((d) => d.id === picked);

  const move = (id: number, date: string | null) => {
    const d = drafts.find((x) => x.id === id);
    if (!d || d.date === date) return;
    act(`/drafts/${id}/plan`, "PATCH", { date, time: date ? (d.time ?? null) : null });
  };
  const shift = (n: number) =>
    setAnchor(view === "week" ? addDays(anchor, 7 * n) : new Date(anchor.getFullYear(), anchor.getMonth() + n, 1));

  const title =
    view === "week"
      ? `${days[0].toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${days[6].toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
      : anchor.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  const chip = (d: DraftListItem) => (
    <button
      key={d.id}
      className={`cal-chip s-${d.status}${picked === d.id ? " picked" : ""}`}
      draggable={d.status !== "posted"}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", String(d.id));
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={() => setPicked(picked === d.id ? null : d.id)}
      title={`${d.platform} · ${d.status}${d.time ? ` · ${d.time}` : ""}\n${d.idea}`}
    >
      <Icon name={d.platform} size={13} />
      {d.time && <time>{d.time}</time>}
      <span>{d.idea}</span>
    </button>
  );

  const drop = (date: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(date ?? "none");
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(null);
      move(Number(e.dataTransfer.getData("text/plain")), date);
    },
  });

  return (
    <>
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Calendar view">
          <button aria-pressed={view === "month"} onClick={() => setView("month")}>
            Month
          </button>
          <button aria-pressed={view === "week"} onClick={() => setView("week")}>
            Week
          </button>
        </div>
        <button className="icon-btn" aria-label="Previous" onClick={() => shift(-1)}>
          <ChevronLeft size={18} />
        </button>
        <button className="sm" onClick={() => setAnchor(new Date())}>
          Today
        </button>
        <button className="icon-btn" aria-label="Next" onClick={() => shift(1)}>
          <ChevronRight size={18} />
        </button>
        <h2 className="cal-title">{title}</h2>
        {best?.bestDay != null && (
          <span className="hint">
            <Star size={13} aria-hidden="true" /> Your posts do best on{" "}
            <b>{["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"][best.bestDay]}</b>
            {best.bestSlot?.weekday === best.bestDay && ` (around ${best.bestSlot.hour}:00)`}
          </span>
        )}
      </div>

      <div className="cal-layout">
        <div className={`cal ${view}`}>
          {[1, 2, 3, 4, 5, 6, 0].map((w) => (
            <div key={w} className="cal-dow">
              {WEEKDAYS[w]}
              {best?.bestDay === w && <Star size={11} aria-label="best day" className="star" />}
            </div>
          ))}
          {days.map((x) => {
            const day = iso(x);
            const list = byDay.get(day) ?? [];
            const other = view === "month" && x.getMonth() !== anchor.getMonth();
            const max = view === "month" ? 3 : 20;
            return (
              <div
                key={day}
                className={`cal-day${other ? " other" : ""}${day === today ? " today" : ""}${day < today ? " past" : ""}${over === day ? " over" : ""}`}
                {...drop(day)}
              >
                <span className="cal-num">{x.getDate()}</span>
                {list.slice(0, max).map(chip)}
                {list.length > max && (
                  <button
                    className="cal-more"
                    onClick={() => {
                      setAnchor(x);
                      setView("week");
                    }}
                  >
                    +{list.length - max} more
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <aside className={`tray${over === "none" ? " over" : ""}`} {...drop(null)}>
          <h3>Not scheduled · {unscheduled.length}</h3>
          <p className="mut small">Drag onto a day. Drag back here to unschedule.</p>
          <div className="tray-list">{unscheduled.map(chip)}</div>
          {!unscheduled.length && <p className="mut small">Everything open has a date.</p>}
        </aside>
      </div>

      {selected && (
        <section className="picked-panel">
          <div className="section-head">
            <h3>{selected.idea}</h3>
            <button className="sm ghost" onClick={() => setPicked(null)}>
              Close
            </button>
          </div>
          <DraftCard
            draft={selected}
            onStatus={(status) => act(`/drafts/${selected.id}`, "PATCH", { status })}
            onDate={(date) =>
              act(`/drafts/${selected.id}/plan`, "PATCH", { date, time: date ? (selected.time ?? null) : null })
            }
            onTime={(time) => act(`/drafts/${selected.id}/plan`, "PATCH", { date: selected.date, time: time || null })}
          />
        </section>
      )}

      {/* Phones: a simple list instead of the grid. */}
      <section className="agenda">
        <h3>Coming up · {agenda.length}</h3>
        {agenda.length ? (
          agenda.map((d, i) => (
            <div key={d.id}>
              {(i === 0 || agenda[i - 1].date !== d.date) && (
                <h4 className={d.date === today ? "today" : ""}>
                  {new Date(`${d.date}T12:00`).toLocaleDateString("en-IN", {
                    weekday: "long",
                    day: "numeric",
                    month: "short",
                  })}
                </h4>
              )}
              <DraftCard
                draft={d}
                onStatus={(status) => act(`/drafts/${d.id}`, "PATCH", { status })}
                onDate={(date) => act(`/drafts/${d.id}/plan`, "PATCH", { date, time: date ? (d.time ?? null) : null })}
                onTime={(time) => act(`/drafts/${d.id}/plan`, "PATCH", { date: d.date, time: time || null })}
              />
            </div>
          ))
        ) : (
          <p className="mut">Nothing scheduled ahead. Give drafts a date below.</p>
        )}
        {unscheduled.length > 0 && (
          <>
            <h4>Not scheduled</h4>
            {unscheduled.map((d) => (
              <DraftCard
                key={d.id}
                draft={d}
                onStatus={(status) => act(`/drafts/${d.id}`, "PATCH", { status })}
                onDate={(date) => act(`/drafts/${d.id}/plan`, "PATCH", { date })}
              />
            ))}
          </>
        )}
      </section>
    </>
  );
}
