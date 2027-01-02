import { useEffect, useState } from "react";
import type { AnalyticsReport, Insight, PostStat, StatGroup } from "../../../shared/types.ts";
import { api, copyText, useList } from "../lib/api.ts";
import { Toast } from "../components/Toast.tsx";
import { BestTimes } from "../components/BestTimes.tsx";

const TONE: Record<Insight["tone"], string> = { good: "✓ Working", bad: "! Problem", info: "• Note", todo: "☐ To do" };
const GROUPS = { byPlatform: "Platform", byTag: "Tag", byLanguage: "Language", byWeekday: "Day" } as const;
const NUMBERS = ["views", "likes", "comments", "shares", "saves", "retention"] as const;

const fmt = (n: number | null | undefined, suffix = "") => (n == null ? "–" : `${n.toLocaleString("en-IN")}${suffix}`);

/** Change against the previous period, as text (never colour alone). */
function Delta({ now, before }: { now: number | null; before: number | null }) {
  if (now == null || !before) return <span className="mut">no earlier data</span>;
  const p = Math.round(((now - before) / before) * 100);
  return <span className="mut">{p === 0 ? "same as before" : `${p > 0 ? "▲" : "▼"} ${Math.abs(p)}% vs previous`}</span>;
}

function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  return (
    <span className="vbar" title={label}>
      <span style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }} />
    </span>
  );
}

function Breakdown({ groups }: { groups: StatGroup[] }) {
  const max = Math.max(0, ...groups.map((g) => g.avgViews ?? 0));
  if (!groups.length) return <p className="mut">No posts with numbers in this period.</p>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th />
            <th>Posts</th>
            <th className="wide">Average views</th>
            <th>Engagement</th>
            <th>Retention</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.key}>
              <td>{g.key}</td>
              <td>
                {g.measured}/{g.posts}
              </td>
              <td className="wide">
                <Bar value={g.avgViews ?? 0} max={max} label={`${g.key}: ${fmt(g.avgViews)} average views`} />{" "}
                {fmt(g.avgViews)}
              </td>
              <td>{fmt(g.engagement, "%")}</td>
              <td>{fmt(g.avgRetention, "%")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One posted item's numbers, saved together. */
function NumbersRow({ p, onSaved }: { p: PostStat; onSaved: (m: string) => void }) {
  const [v, setV] = useState<Record<string, string>>(() =>
    Object.fromEntries(NUMBERS.map((k) => [k, p[k] == null ? "" : String(p[k])])),
  );
  const changed = NUMBERS.some((k) => v[k] !== (p[k] == null ? "" : String(p[k])));
  const save = async () => {
    try {
      const body = Object.fromEntries(NUMBERS.filter((k) => v[k] !== "").map((k) => [k, Number(v[k])]));
      await api(`/drafts/${p.id}/metrics`, "PUT", body);
      onSaved("Numbers saved.");
    } catch (e) {
      onSaved((e as Error).message);
    }
  };
  return (
    <tr>
      <td className="wide">
        <b>{p.platform}</b> · {p.posted}
        <br />
        <span className="mut">{p.idea.slice(0, 70)}</span>
      </td>
      {NUMBERS.map((k) => (
        <td key={k}>
          <input
            className="num"
            type="number"
            min={0}
            max={k === "retention" ? 100 : undefined}
            aria-label={k}
            value={v[k]}
            onChange={(e) => setV({ ...v, [k]: e.target.value })}
          />
        </td>
      ))}
      <td>
        <button disabled={!changed} onClick={save}>
          Save
        </button>
      </td>
    </tr>
  );
}

function FollowersRow({
  c,
  onSaved,
}: {
  c: { id: number; name: string; followers: number | null };
  onSaved: (m: string) => void;
}) {
  const [n, setN] = useState(c.followers == null ? "" : String(c.followers));
  return (
    <div className="row">
      <span>{c.name}</span>
      <input
        className="num"
        type="number"
        min={0}
        aria-label={`${c.name} followers`}
        value={n}
        onChange={(e) => setN(e.target.value)}
      />
      <button
        onClick={() =>
          api(`/channels/${c.id}/followers`, "PUT", { followers: Number(n) }).then(
            () => onSaved("Followers saved."),
            (e) => onSaved(e.message),
          )
        }
      >
        Save today's count
      </button>
    </div>
  );
}

/** Numbers in, decisions out: what works, by platform, tag, language and day. */
export function Analytics() {
  const [days, setDays] = useState(7);
  const [r, setR] = useState<AnalyticsReport | null>(null);
  const [tab, setTab] = useState<keyof typeof GROUPS>("byPlatform");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [kit, setKit] = useState("");
  const [msg, setMsg] = useState("");
  const all = useList<PostStat>("/analytics/posts");
  const channels = useList<{ id: number; name: string; followers: number | null }>("/channels");

  const load = () => api<AnalyticsReport>(`/analytics?days=${days}`).then(setR, (e) => setMsg(e.message));
  useEffect(() => {
    load();
  }, [days]);
  const saved = (m: string) => {
    setMsg(m);
    load();
    all.reload();
    channels.reload();
  };

  if (!r) return <p className="mut">{msg || "Loading…"}</p>;
  const { current: c, previous: p } = r;
  const growth = c.followers.reduce((n, f) => n + (f.growth ?? 0), 0);
  const prevGrowth = p.followers.reduce((n, f) => n + (f.growth ?? 0), 0);
  const tiles: [string, number | null, number | null, string][] = [
    ["Posts", c.posts, p.posts, ""],
    ["Views", c.views, p.views, ""],
    ["Avg views / post", c.avgViews, p.avgViews, ""],
    ["Engagement", c.engagement, p.engagement, "%"],
    ["Retention", c.avgRetention, p.avgRetention, "%"],
    ["New followers", growth, prevGrowth, ""],
  ];
  const rows = onlyMissing ? all.rows.filter((x) => x.views == null) : all.rows;

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="row">
        {[7, 14, 30, 90].map((d) => (
          <button key={d} aria-pressed={d === days} onClick={() => setDays(d)}>
            Last {d} days
          </button>
        ))}
        <span className="mut">
          {c.start} to {c.end}. Posts count in the period they were posted.
        </span>
      </div>
      <div className="stats">
        {tiles.map(([k, now, before, unit]) => (
          <section key={k}>
            <span className="mut">{k}</span>
            <b>{fmt(now, unit)}</b>
            <Delta now={now} before={before} />
          </section>
        ))}
      </div>

      <div className="grid">
        <section>
          <h2>What the numbers say</h2>
          {r.insights.length ? (
            <ul className="insights">
              {r.insights.map((i, k) => (
                <li key={k} className={i.tone}>
                  <b>{TONE[i.tone]}</b> {i.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mut">Not enough numbers yet. Enter views below for posted content.</p>
          )}
          <p className="mut">For a written plan, run the weekly review (Review page).</p>
        </section>
        <section>
          <h2>Goals</h2>
          {r.goals.length ? (
            r.goals.map((g) => (
              <div key={g.id} className="goal">
                <span>
                  {g.goal}: <b>{fmt(g.current)}</b> of {fmt(g.target)} ({g.pct}%)
                </span>
                <progress max={100} value={g.pct} aria-label={`${g.goal} progress`} />
              </div>
            ))
          ) : (
            <p className="mut">Add a goal with a number to track (Goals page → "Track").</p>
          )}
          <h2>Brand deals</h2>
          <p>
            {r.pipeline.open} open (₹{fmt(r.pipeline.openValue)}) · {r.pipeline.won} won (₹{fmt(r.pipeline.wonValue)})
            {r.pipeline.followUpsDue ? ` · ${r.pipeline.followUpsDue} follow-up(s) due` : ""}
          </p>
          <p className="mut">
            Money in this period: ₹{fmt(c.income)} in, ₹{fmt(c.expense)} out.
          </p>
        </section>
      </div>

      <section>
        <h2>What works</h2>
        <div className="row">
          {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((k) => (
            <button key={k} aria-pressed={k === tab} onClick={() => setTab(k)}>
              By {GROUPS[k].toLowerCase()}
            </button>
          ))}
        </div>
        <Breakdown groups={c[tab]} />
        <p className="mut">
          Posts = with numbers / posted. Engagement = likes, comments, shares and saves per view. Groups with 1 post are
          luck, not a pattern.
        </p>
      </section>

      <BestTimes />

      <div className="grid">
        <section>
          <h2>Top posts</h2>
          {c.top.length ? (
            <ol>
              {c.top.map((x) => (
                <li key={x.id}>
                  {x.platform}: {x.idea.slice(0, 60)} · <b>{fmt(x.views)}</b> views
                </li>
              ))}
            </ol>
          ) : (
            <p className="mut">None yet.</p>
          )}
          {c.bottom.length > 0 && (
            <>
              <h2>Weakest</h2>
              <ol>
                {c.bottom.map((x) => (
                  <li key={x.id}>
                    {x.platform}: {x.idea.slice(0, 60)} · {fmt(x.views)} views
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
        <section>
          <h2>Followers</h2>
          {channels.rows.length ? (
            channels.rows.map((ch) => <FollowersRow key={ch.id} c={ch} onSaved={saved} />)
          ) : (
            <p className="mut">Add your accounts on the Accounts page first.</p>
          )}
          {c.followers.some((f) => f.growth != null) && (
            <p className="mut">
              {c.followers
                .filter((f) => f.growth != null)
                .map((f) => `${f.name} ${f.growth! >= 0 ? "+" : ""}${f.growth}`)
                .join(" · ")}
            </p>
          )}
          <h2>Media kit</h2>
          <button
            onClick={() =>
              api<{ text: string }>("/media-kit").then(
                async (k) => {
                  setKit(k.text);
                  await copyText(k.text);
                  setMsg("Media kit copied. Pitches use the same numbers.");
                },
                (e) => setMsg(e.message),
              )
            }
          >
            Copy media kit (last 30 days)
          </button>
          {kit && <pre className="kit">{kit}</pre>}
        </section>
      </div>

      <section>
        <h2>Enter numbers · {r.missing.length} missing</h2>
        <p className="mut">
          Copy them from YouTube Studio / Instagram Insights once a week. Retention = average % watched. Entering only
          some numbers keeps the others.
        </p>
        <label className="check">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Only posts
          without numbers
        </label>
        {rows.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th className="wide">Post</th>
                  <th>Views</th>
                  <th>Likes</th>
                  <th>Comments</th>
                  <th>Shares</th>
                  <th>Saves</th>
                  <th>Retention %</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <NumbersRow key={`${x.id}-${x.views}-${x.likes}-${x.retention}`} p={x} onSaved={saved} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mut">Nothing posted yet. Mark drafts as posted in Studio or Today.</p>
        )}
      </section>
    </>
  );
}
