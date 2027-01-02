import { TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import type { Trend, TrendBrief, TrendSource, TrendSourceKind } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { api, useList } from "../lib/api.ts";

type Data = {
  trends: Trend[];
  sources: TrendSource[];
  briefs: TrendBrief[];
  settings: { enabled: boolean; time: string; lastRun: string | null };
  niches: string[];
};
type Competitor = { source: TrendSource; videos: Trend[]; avgPerDay: number; count: number };

const KIND_LABEL: Record<TrendSourceKind, string> = {
  "google-trends": "Google Trends",
  reddit: "Reddit",
  "youtube-channel": "YouTube channel",
  rss: "RSS feed",
};
const PLACEHOLDER: Record<TrendSourceKind, string> = {
  "google-trends": "Country code, e.g. IN",
  reddit: "Subreddit, e.g. nosleep",
  "youtube-channel": "Channel ID (UC…) or channel link",
  rss: "https://… feed address",
};
const num = (n: number | null) =>
  n == null ? "" : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n);
const ago = (utc: string | null) => {
  if (!utc) return "";
  const h = (Date.now() - new Date(`${utc.replace(" ", "T")}Z`).getTime()) / 3600_000;
  return h < 1 ? "just now" : h < 24 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`;
};

/**
 * Phase 8: trends radar. Free public feeds (Google Trends, Reddit, YouTube
 * channel feeds, RSS). Fetches only when you click, or daily if switched on.
 */
export default function Trends({ go }: { go: (page: string) => void }) {
  const [tab, setTab] = useState<"trends" | "competitors" | "sources">("trends");
  const [mine, setMine] = useState(true);
  const [niche, setNiche] = useState("all");
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [src, setSrc] = useState<{ kind: TrendSourceKind; value: string; name: string; niche: string }>({
    kind: "reddit",
    value: "",
    name: "",
    niche: "any",
  });
  const [msg, setMsg] = useState("");
  const comps = useList<Competitor>("/trends/competitors");

  const load = async () => {
    try {
      setData(await api<Data>(`/trends?mine=${mine ? 1 : 0}&niche=${niche}`));
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  useEffect(() => {
    load();
  }, [mine, niche]);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
    await load();
  };
  const fetchNow = async () => {
    setBusy(true);
    await run(async () => {
      const r = await api<{ added: number; sources: number; errors: string[] }>("/trends/fetch", "POST");
      setMsg(`${r.added} new from ${r.sources} source(s).${r.errors.length ? ` Problem: ${r.errors[0]}` : ""}`);
      await comps.reload();
    });
    setBusy(false);
  };

  const brief = data?.briefs[0];
  const niches = [
    ...new Set([...(data?.niches ?? []), ...((data?.trends ?? []).map((t) => t.niche).filter(Boolean) as string[])]),
  ];
  const noSources = data && !data.sources.length;

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="section-head toolbar-head">
        <div className="tabs" role="tablist">
          {(
            [
              ["trends", "Trending now"],
              ["competitors", "Competitors"],
              ["sources", `Sources${data ? ` · ${data.sources.length}` : ""}`],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="row wrap">
          <button className="main sm" onClick={fetchNow} disabled={busy || !!noSources}>
            {busy ? "Fetching…" : "Fetch now"}
          </button>
          <button
            className="sm"
            disabled={!data?.trends.length}
            onClick={() => run(() => api("/trends/brief", "POST", {}), "Asked the AI to turn trends into ideas.")}
          >
            ✨ Ideas from trends
          </button>
        </div>
      </div>

      {noSources && (
        <section className="card">
          <h2>Start watching trends</h2>
          <p className="mut">
            Add the starter set (Google Trends India, r/nosleep, r/Thetruthishere, r/cats) or your own sources. Nothing
            is fetched until you click Fetch now.
          </p>
          <button
            className="main"
            onClick={() => run(() => api("/trends/sources/starter", "POST"), "Starter sources added.")}
          >
            Add starter sources
          </button>
        </section>
      )}

      {brief && (brief.task?.status !== "done" || brief.summary) && (
        <section className="card">
          <TaskBox task={brief.task} label="trend ideas" onChange={load} onMessage={setMsg} />
          {brief.summary && (
            <>
              <h3>Latest brief</h3>
              <p>{brief.summary}</p>
              <ul className="plain-list">
                {brief.ideas.map((i, n) => (
                  <li key={n}>
                    <b>{i.text}</b> <span className="mut">· {i.why}</span>
                  </li>
                ))}
              </ul>
              <button className="sm" onClick={() => go("Ideas")}>
                Open Ideas
              </button>
            </>
          )}
        </section>
      )}

      {tab === "trends" && (
        <section className="card">
          <div className="row wrap filters">
            <label className="switch">
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
              <span>Only my niches</span>
            </label>
            <select value={niche} onChange={(e) => setNiche(e.target.value)} aria-label="Niche">
              <option value="all">All niches</option>
              {niches.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          {data && !data.trends.length && (
            <div className="empty">
              <TrendingUp size={28} aria-hidden="true" />
              <p>{noSources ? "Add sources first." : "Nothing yet. Click Fetch now."}</p>
            </div>
          )}
          <ul className="trend-list">
            {data?.trends.map((t) => (
              <li key={t.id} className={`trend${t.status === "saved" ? " saved" : ""}`}>
                <span className="trend-score" title="Score: fits your niche + fresh + reach">
                  {t.score.toFixed(1)}
                </span>
                <div className="grow">
                  <a href={t.url} target="_blank" rel="noreferrer noopener" className="trend-title">
                    {t.title}
                  </a>
                  <div className="row wrap trend-meta">
                    <span className="chip plain">{t.source}</span>
                    {t.niche && <span className="chip">{t.niche}</span>}
                    {t.perDay != null && <span className="mut">{num(t.perDay)} views/day</span>}
                    {t.perDay == null && t.views != null && <span className="mut">{num(t.views)}+ searches</span>}
                    {t.published && <span className="mut">{ago(t.published)}</span>}
                  </div>
                </div>
                <div className="row">
                  {t.status === "saved" ? (
                    <span className="chip done">in Ideas</span>
                  ) : (
                    <>
                      <button
                        className="sm main alt"
                        onClick={() =>
                          run(() => api(`/trends/${t.id}`, "PATCH", { status: "saved" }), "Saved to Ideas.")
                        }
                      >
                        + Idea
                      </button>
                      <button
                        className="sm ghost"
                        aria-label="Dismiss"
                        onClick={() => run(() => api(`/trends/${t.id}`, "PATCH", { status: "dismissed" }))}
                      >
                        ✕
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === "competitors" && (
        <>
          {!comps.rows.length && (
            <section className="card">
              <div className="empty">
                <TrendingUp size={28} aria-hidden="true" />
                <p>Add a competitor's YouTube channel in Sources, then Fetch now, to see what's working for them.</p>
              </div>
            </section>
          )}
          <div className="queue">
            {comps.rows.map((c) => (
              <section className="card" key={c.source.id}>
                <div className="section-head">
                  <h3>{c.source.name}</h3>
                  <span className="mut">avg {num(c.avgPerDay)}/day</span>
                </div>
                {!c.videos.length && <p className="mut">No videos from the last 30 days yet.</p>}
                <ol className="comp-list">
                  {c.videos.map((v) => (
                    <li key={v.id}>
                      <a href={v.url} target="_blank" rel="noreferrer noopener">
                        {v.title}
                      </a>
                      <span className="mut">
                        {" "}
                        · {num(v.perDay)}/day
                        {c.avgPerDay > 0 && (v.perDay ?? 0) > c.avgPerDay * 1.5 && <b className="hot"> 🔥 outlier</b>}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </>
      )}

      {tab === "sources" && (
        <div className="grid">
          <section className="card">
            <h2>Sources</h2>
            <ul className="plain-list src-list">
              {data?.sources.map((s) => (
                <li key={s.id} className="row">
                  <label className="switch" title={s.enabled ? "On" : "Off"}>
                    <input
                      type="checkbox"
                      checked={s.enabled}
                      onChange={(e) =>
                        run(() => api(`/trends/sources/${s.id}`, "PUT", { ...s, enabled: e.target.checked }))
                      }
                    />
                  </label>
                  <div className="grow">
                    <b>{s.name}</b> <span className="chip plain">{KIND_LABEL[s.kind]}</span>{" "}
                    {s.niche !== "any" && <span className="chip">{s.niche}</span>}
                    <br />
                    <small className={s.error ? "err" : "mut"}>
                      {s.error ?? (s.lastFetched ? `fetched ${ago(s.lastFetched)}` : "not fetched yet")}
                    </small>
                  </div>
                  <button
                    className="sm"
                    onClick={() => run(() => api(`/trends/sources/${s.id}/fetch`, "POST"), "Fetched.")}
                  >
                    Fetch
                  </button>
                  <button
                    className="sm ghost danger"
                    onClick={() =>
                      confirm(`Remove ${s.name} and its trends?`) && run(() => api(`/trends/sources/${s.id}`, "DELETE"))
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <h3>Daily fetch</h3>
            <div className="row wrap">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={!!data?.settings.enabled}
                  onChange={(e) => run(() => api("/trends/settings", "PUT", { enabled: e.target.checked }))}
                />
                <span>Fetch every day at</span>
              </label>
              <input
                type="time"
                className="sm"
                value={data?.settings.time ?? "08:00"}
                onChange={(e) => run(() => api("/trends/settings", "PUT", { time: e.target.value }))}
              />
            </div>
            <p className="mut">Off by default. When on, you get a notification with how many new trends came in.</p>
          </section>
          <section className="card">
            <h2>Add a source</h2>
            <div className="form-grid">
              <label>
                Type
                <select value={src.kind} onChange={(e) => setSrc({ ...src, kind: e.target.value as TrendSourceKind })}>
                  {Object.entries(KIND_LABEL).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Niche
                <select value={src.niche} onChange={(e) => setSrc({ ...src, niche: e.target.value })}>
                  <option value="any">Any (detect)</option>
                  {niches.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label className="span2">
                {src.kind === "youtube-channel" ? "Competitor channel" : "Address"}
                <input
                  value={src.value}
                  onChange={(e) => setSrc({ ...src, value: e.target.value })}
                  placeholder={PLACEHOLDER[src.kind]}
                />
              </label>
              <label className="span2">
                Name (optional)
                <input value={src.name} onChange={(e) => setSrc({ ...src, name: e.target.value })} />
              </label>
            </div>
            <button
              className="main"
              disabled={!src.value.trim() && src.kind !== "google-trends"}
              onClick={() =>
                run(async () => {
                  await api("/trends/sources", "POST", src);
                  setSrc({ ...src, value: "", name: "" });
                }, "Source added.")
              }
            >
              Add source
            </button>
            <ul className="tips">
              <li>All sources are free public feeds. Only the feed address is requested; nothing about you is sent.</li>
              <li>Custom feeds must be https and can't point to your home network.</li>
              <li>YouTube channel ID: channel page → About → Share → Copy channel ID.</li>
            </ul>
          </section>
        </div>
      )}
    </>
  );
}
