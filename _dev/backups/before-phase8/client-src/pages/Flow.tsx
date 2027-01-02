import { ChevronRight, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { FlowData } from "../../../shared/types.ts";
import { api } from "../lib/api.ts";

const STATE_LABEL = { failed: "failed", you: "needs you", working: "working", ok: "ok" } as const;

/**
 * Phase 7: the flow. Everything moving through the app as one chart:
 * where work is, what waits for you, what failed. Click a box to go there.
 */
export default function Flow() {
  const [data, setData] = useState<FlowData | null>(null);
  const [error, setError] = useState("");
  const load = () =>
    api<FlowData>("/flow").then(
      (d) => {
        setData(d);
        setError("");
      },
      (e) => setError(e.message),
    );
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  if (!data) return <p className={error ? "notice bad" : "mut"}>{error || "Loading…"}</p>;
  const you = data.items.filter((i) => i.state === "you").length;
  const failed = data.items.filter((i) => i.state === "failed").length;
  const working = data.items.filter((i) => i.state === "working").length;

  return (
    <>
      <section className="card">
        <div className="row wrap">
          <h2 className="grow">How work is moving</h2>
          <span className="chip warn">{you} need you</span>
          <span className="chip bad">{failed} failed</span>
          <span className="chip">{working} working</span>
          <button className="sm" onClick={load} aria-label="Refresh">
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </div>
        {data.lanes.map((lane) => (
          <div key={lane.title} className="lane">
            <h3>{lane.title}</h3>
            <ol className="flow-nodes">
              {lane.nodes.map((n, i) => (
                <li key={n.id}>
                  {i > 0 && lane.title === "Ideas to posts" && (
                    <ChevronRight className="flow-arrow" size={18} aria-hidden="true" />
                  )}
                  <a
                    href={`#/${n.page}`}
                    className={`flow-node${n.failed ? " has-failed" : n.needsYou ? " has-you" : ""}`}
                    title={`${n.label}: ${n.count}${n.needsYou ? `, ${n.needsYou} need you` : ""}${n.failed ? `, ${n.failed} failed this week` : ""}`}
                  >
                    <span className="flow-count">{n.count}</span>
                    <span className="flow-label">{n.label}</span>
                    {(n.needsYou > 0 || n.failed > 0) && (
                      <span className="flow-flags">
                        {n.needsYou > 0 && <em className="you">{n.needsYou} you</em>}
                        {n.failed > 0 && <em className="bad">{n.failed} ✕</em>}
                      </span>
                    )}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>What needs attention</h2>
        {data.items.length === 0 ? (
          <p className="mut">All clear. Nothing waiting, nothing failed.</p>
        ) : (
          <ul className="attention">
            {data.items.map((it) => (
              <li key={`${it.kind}-${it.id}`} className={`att ${it.state}`}>
                <span className={`chip ${it.state === "failed" ? "bad" : it.state === "you" ? "warn" : "plain"}`}>
                  {STATE_LABEL[it.state]}
                </span>
                <span className="grow">{it.title}</span>
                {it.updated && (
                  <small className="mut hide-xs">
                    {new Date(it.updated.replace(" ", "T") + "Z").toLocaleString(undefined, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </small>
                )}
                <a className="btn sm" href={`#/${it.page}`}>
                  Open
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
