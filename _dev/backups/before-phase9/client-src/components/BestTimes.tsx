import { useEffect, useState } from "react";
import type { BestTimes as BestTimesT } from "../../../shared/types.ts";
import { api } from "../lib/api.ts";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
/** Three-hour blocks keep the grid readable on a phone. */
const BLOCKS = [0, 3, 6, 9, 12, 15, 18, 21];
const label = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
const short = (n: number) =>
  n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

/**
 * When your posts got the most views: weekday × time posted. One colour,
 * darker = more average views; every filled cell also shows its number.
 */
export function BestTimes() {
  const [days, setDays] = useState(90);
  const [b, setB] = useState<BestTimesT | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<BestTimesT>(`/analytics/best-times?days=${days}`).then(setB, (e) => setErr(e.message));
  }, [days]);

  const cell = (w: number, start: number) => {
    const list = b?.cells.filter((c) => c.weekday === w && c.hour >= start && c.hour < start + 3) ?? [];
    const posts = list.reduce((n, c) => n + c.posts, 0);
    return { posts, avg: posts ? Math.round(list.reduce((n, c) => n + c.avgViews * c.posts, 0) / posts) : null };
  };
  const grid = ORDER.map((w) => BLOCKS.map((h) => cell(w, h)));
  const max = Math.max(1, ...grid.flat().map((c) => c.avg ?? 0));
  const best = b?.bestSlot;

  return (
    <section>
      <div className="section-head">
        <h2>Best time to post</h2>
        <select className="sm auto" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
          <option value={180}>Last 6 months</option>
          <option value={365}>Last year</option>
        </select>
      </div>
      {err && <p className="err">{err}</p>}
      {b && !b.measured ? (
        <p className="mut">
          No posts with numbers yet in this period. Once views are entered (or synced from Publish), this shows which
          days and times work for you.
        </p>
      ) : (
        <>
          {best && (
            <p className="summary">
              Best so far: <b>{DAYS[best.weekday]}</b> around <b>{label(best.hour)}m</b>
              <span className="mut"> · from {b?.measured} post(s) with numbers</span>
            </p>
          )}
          <div className="scroll">
            <table className="heat">
              <caption className="sr-only">Average views by weekday and time posted</caption>
              <thead>
                <tr>
                  <th scope="col" />
                  {BLOCKS.map((h) => (
                    <th key={h} scope="col">
                      {label(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ORDER.map((w, i) => (
                  <tr key={w}>
                    <th scope="row">{DAYS[w]}</th>
                    {grid[i].map((c, j) => {
                      const pct = c.avg == null ? 0 : Math.round(15 + (c.avg / max) * 85);
                      return (
                        <td
                          key={j}
                          className={c.avg == null ? "none" : pct > 55 ? "dark" : ""}
                          style={
                            c.avg == null
                              ? undefined
                              : { background: `color-mix(in oklab, var(--blue) ${pct}%, var(--field))` }
                          }
                          title={
                            c.avg == null
                              ? `${DAYS[w]} ${label(BLOCKS[j])}–${label((BLOCKS[j] + 3) % 24)}: no posts`
                              : `${DAYS[w]} ${label(BLOCKS[j])}–${label((BLOCKS[j] + 3) % 24)}: ${c.avg.toLocaleString()} avg views from ${c.posts} post(s)`
                          }
                        >
                          {c.avg == null ? "" : short(c.avg)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mut small">
            Average views per post by the local time it went out. Darker = more views. A cell with one post is a hint,
            not a rule.
          </p>
        </>
      )}
    </section>
  );
}
