import type { DraftListItem } from "../../../shared/types.ts";
import { DraftCard } from "../components/DraftCard.tsx";
import { todayIso } from "../lib/api.ts";

type Props = {
  drafts: DraftListItem[];
  act: (path: string, method: string, data?: object) => void;
  net?: number;
};

const card = (d: DraftListItem, act: Props["act"]) => (
  <DraftCard
    key={d.id}
    draft={d}
    onStatus={(status) => act(`/drafts/${d.id}`, "PATCH", { status })}
    onDate={(date) => act(`/drafts/${d.id}/plan`, "PATCH", { date })}
  />
);
const count = (drafts: DraftListItem[], s: string) => drafts.filter((d) => d.status === s).length;

export function Overview({ drafts, act, net = 0 }: Props) {
  const today = todayIso();
  const posted = count(drafts, "posted");
  const stats: [string, number][] = [
    ["Drafts", count(drafts, "draft")],
    ["Approved", count(drafts, "approved")],
    ["Posted", posted],
    ["Total views", drafts.reduce((n, d) => n + (d.views ?? 0), 0)],
    ["Net ₹", net],
  ];
  const due = drafts.filter((d) => d.date && d.date <= today && d.status !== "posted" && d.status !== "rejected");
  return (
    <>
      <div className="stats">
        {stats.map(([k, v]) => (
          <section key={k}>
            <span className="mut">{k}</span>
            <b>{v}</b>
          </section>
        ))}
      </div>
      <section>
        <h2>Publishing progress</h2>
        <progress max={drafts.length || 1} value={posted} />
        <span className="mut">
          {" "}
          {posted} of {drafts.length} posted
        </span>
      </section>
      <section>
        <h2>Due today or overdue · {due.length}</h2>
        {due.length ? (
          due.map((d) => card(d, act))
        ) : (
          <p className="mut">Nothing due. Schedule drafts from Pipeline or Calendar.</p>
        )}
      </section>
    </>
  );
}

export function Pipeline({ drafts, act }: Props) {
  return (
    <div className="board">
      {(["draft", "approved", "posted", "rejected"] as const).map((s) => (
        <section key={s}>
          <h2>
            {s} · {count(drafts, s)}
          </h2>
          {drafts.filter((d) => d.status === s).map((d) => card(d, act))}
        </section>
      ))}
    </div>
  );
}

export function Calendar({ drafts, act }: Props) {
  const days = Array.from({ length: 14 }, (_, i) => {
    const x = new Date();
    x.setDate(x.getDate() + i);
    return x;
  });
  return (
    <div className="board">
      {days.map((x) => {
        const day = x.toLocaleDateString("en-CA");
        return (
          <section key={day}>
            <h2>{x.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</h2>
            {drafts.filter((d) => d.date === day).map((d) => card(d, act))}
          </section>
        );
      })}
    </div>
  );
}

export function Analytics({ drafts, act }: Props) {
  const posted = drafts.filter((d) => d.status === "posted");
  const max = Math.max(1, ...posted.map((d) => d.views ?? 0));
  return (
    <section>
      <h2>Enter views for posted content</h2>
      {!posted.length && <p className="mut">Nothing posted yet.</p>}
      {posted.map((d) => (
        <div className="metric" key={d.id}>
          <span>
            {d.platform}: {d.idea}
          </span>
          <progress max={max} value={d.views ?? 0} />
          <input
            type="number"
            min="0"
            aria-label="Views"
            defaultValue={d.views ?? ""}
            onBlur={(e) => e.target.value && act(`/drafts/${d.id}/plan`, "PATCH", { views: Number(e.target.value) })}
          />
        </div>
      ))}
    </section>
  );
}
