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
        <div className="progress-head">
          <h2>Publishing progress</h2>
          <span className="mut">
            <b>{posted}</b> of {drafts.length} posted
            {drafts.length > 0 && ` · ${Math.round((posted / drafts.length) * 100)}%`}
          </span>
        </div>
        <progress max={drafts.length || 1} value={posted} aria-label="Posted drafts" />
      </section>
      <section>
        <h2>Due today or overdue · {due.length}</h2>
        {due.length ? (
          due.map((d) => card(d, act))
        ) : (
          <p className="mut">Nothing due. Schedule drafts in Calendar or Publish.</p>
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
