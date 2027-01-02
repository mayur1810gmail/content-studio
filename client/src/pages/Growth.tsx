import { useEffect, useRef, useState } from "react";
import { Download, Sparkles, TrendingDown, TrendingUp, Upload } from "lucide-react";
import type { GrowthPlatform, GrowthReport, GrowthSegment, PastPost } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";

/**
 * Phase 9: learn from every post you've made (also ones from before this
 * app) and get "what to post next" ideas. Import by CSV (free, works now)
 * or, once an account is connected, straight from YouTube / Instagram.
 */

const PLATFORMS: { id: GrowthPlatform | ""; label: string }[] = [
  { id: "", label: "All" },
  { id: "youtube", label: "YouTube" },
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "linkedin", label: "LinkedIn" },
];
const GROUPS: Record<string, string> = {
  format: "Format",
  topic: "Topic",
  language: "Language",
  hook: "Title style",
  length: "Length",
  title: "Title length",
  weekday: "Day posted",
  hour: "Time posted",
  platform: "Platform",
};
const n = (x: number | null | undefined) =>
  x === null || x === undefined
    ? "–"
    : x >= 1e6
      ? `${(x / 1e6).toFixed(1)}M`
      : x >= 1e4
        ? `${Math.round(x / 1e3)}K`
        : x >= 1e3
          ? `${(x / 1e3).toFixed(1)}K`
          : String(x);

function SegTable({ rows }: { rows: GrowthSegment[] }) {
  const max = Math.max(1.5, ...rows.map((r) => r.lift ?? 0));
  return (
    <table className="seg-table">
      <thead>
        <tr>
          <th scope="col">Group</th>
          <th scope="col" className="num">
            Posts
          </th>
          <th scope="col" className="num hide-sm">
            Median views
          </th>
          <th scope="col" className="num">
            vs usual
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.slice(0, 8).map((r) => (
          <tr key={r.key}>
            <td>{r.key}</td>
            <td className="num">{r.posts}</td>
            <td className="num hide-sm">{n(r.medianViews)}</td>
            <td className="num">
              <span
                className={`lift${r.posts >= 3 && (r.lift ?? 1) >= 1.15 ? " good" : r.posts >= 3 && (r.lift ?? 1) <= 0.75 ? " bad" : ""}`}
                title={r.posts < 3 ? "Fewer than 3 posts: not enough to judge" : undefined}
              >
                <i style={{ width: `${Math.round(((r.lift ?? 0) / max) * 48)}px` }} />
                {r.lift === null ? "–" : `${r.lift}×`}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Timeline({ rows }: { rows: GrowthReport["timeline"] }) {
  if (rows.length < 2) return <p className="empty">Posts from at least 2 months are needed for the trend.</p>;
  const max = Math.max(1, ...rows.map((r) => r.medianViews));
  const label = (m: string) => new Date(`${m}-15`).toLocaleDateString(undefined, { month: "short" });
  return (
    <figure style={{ margin: 0 }}>
      <div className="bars" role="img" aria-label="Median views per month">
        {rows.map((r) => (
          <div
            className="gbar"
            key={r.month}
            title={`${new Date(`${r.month}-15`).toLocaleDateString(undefined, { month: "long", year: "numeric" })}: median ${n(r.medianViews)} views, ${r.posts} posts`}
          >
            <i style={{ height: `${Math.max(2, (r.medianViews / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="bar-labels" aria-hidden="true">
        {rows.map((r) => (
          <span key={r.month}>{label(r.month)}</span>
        ))}
      </div>
      <figcaption className="mut small" style={{ marginTop: 6 }}>
        Median views per month (hover a bar for details). Top of the chart = {n(max)}.
      </figcaption>
    </figure>
  );
}

function PostLine({ p }: { p: PastPost }) {
  const title = p.title || p.caption?.slice(0, 90) || p.externalId;
  return (
    <div className="post-row">
      <div className="grow-min">
        {p.url && /^https:\/\//.test(p.url) ? (
          <a href={p.url} target="_blank" rel="noreferrer noopener" className="one-line">
            {title}
          </a>
        ) : (
          <span className="one-line">{title}</span>
        )}
        <small>
          {p.platform} · {p.format}
          {p.durationSec ? ` · ${p.durationSec}s` : ""}
          {p.published ? ` · ${p.published.slice(0, 10)}` : ""}
        </small>
      </div>
      <b>{n(p.views ?? p.reach)}</b>
    </div>
  );
}

export default function Growth({ go }: { go: (page: string) => void }) {
  const [platform, setPlatform] = useState<GrowthPlatform | "">(
    () => (sessionStorage.getItem("growthPf") as GrowthPlatform) || "",
  );
  const [rep, setRep] = useState<GrowthReport | null>(null);
  const [posts, setPosts] = useState<PastPost[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [csvPf, setCsvPf] = useState<GrowthPlatform>("youtube");
  const [csv, setCsv] = useState("");
  const [over, setOver] = useState(false);
  const [count, setCount] = useState(6);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => {
    const q = platform ? `?platform=${platform}` : "";
    api<GrowthReport>(`/growth${q}`).then(setRep, (e) => setMsg(e.message));
    api<PastPost[]>(`/growth/posts${q}${q ? "&" : "?"}limit=300`).then(setPosts, () => {});
  };
  useEffect(() => {
    sessionStorage.setItem("growthPf", platform);
    load();
  }, [platform]);

  const run = async (label: string, f: () => Promise<unknown>) => {
    setBusy(label);
    try {
      await f();
    } catch (e) {
      setMsg((e as Error).message);
    }
    setBusy("");
    load();
  };

  const readFile = (f: File) => {
    if (f.size > 5_000_000) return setMsg("That file is too big (5 MB at most).");
    f.text().then(setCsv);
  };

  const importCsv = () =>
    run("csv", async () => {
      const r = await api<{ added: number; skipped: number }>("/growth/import/csv", "POST", {
        platform: csvPf,
        text: csv,
      });
      setCsv("");
      setMsg(`Imported ${r.added} post${r.added === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} rows skipped)` : ""}.`);
    });

  const importApi = (p: "youtube" | "instagram") =>
    run(p, async () => {
      const r = await api<{ added: number }>(`/growth/import/${p}`, "POST", { limit: 500 });
      setMsg(`Read ${r.added} past posts from ${p === "youtube" ? "YouTube" : "Instagram"}.`);
    });

  const trendUp = (rep?.trend ?? 0) >= 0;

  return (
    <div className="grid two">
      <section className="span-all">
        <div className="row">
          <h2>Growth</h2>
          <div className="seg" role="group" aria-label="Platform">
            {PLATFORMS.map((p) => (
              <button key={p.id} aria-pressed={platform === p.id} onClick={() => setPlatform(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="growth-kpis">
          <div className="kpi">
            <span>Posts analysed</span>
            <b>{rep?.measured ?? "…"}</b>
            <small className="mut">
              {rep && rep.total !== rep.measured ? `${rep.total} imported` : "with numbers"}
            </small>
          </div>
          <div className="kpi">
            <span>Usual views (median)</span>
            <b>{n(rep?.medianViews)}</b>
            <small className="mut">per post</small>
          </div>
          <div className="kpi">
            <span>Last 3 months</span>
            <b className={rep?.trend === null ? "" : trendUp ? "up" : "down"}>
              {rep?.trend === null || rep?.trend === undefined ? "–" : `${trendUp ? "+" : ""}${rep.trend}%`}
            </b>
            <small className="mut">
              {rep?.trend === null ? "needs 6 months" : trendUp ? <TrendingUp size={13} /> : <TrendingDown size={13} />}{" "}
              vs the 3 before
            </small>
          </div>
          <div className="kpi">
            <span>Posting lately</span>
            <b>{rep?.perWeek ?? "–"}</b>
            <small className="mut">posts a week</small>
          </div>
        </div>
      </section>

      <section>
        <h2>
          <Upload size={17} aria-hidden="true" /> Bring in past posts
        </h2>
        <p className="mut small">
          The more posts, the better the advice. Importing reads numbers only; it never posts or changes anything.
        </p>
        <h3>From a CSV export (works now, free)</h3>
        <div className="form-stack">
          <label className="field">
            <span className="field-label">Platform</span>
            <select value={csvPf} onChange={(e) => setCsvPf(e.target.value as GrowthPlatform)}>
              {PLATFORMS.filter((p) => p.id).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <div
            className={`drop-zone${over ? " over" : ""}`}
            role="button"
            tabIndex={0}
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const f = e.dataTransfer.files[0];
              if (f) readFile(f);
            }}
          >
            {csv
              ? `${csv.split("\n").length - 1} rows ready. Click Import.`
              : "Drop the CSV here, or click to choose it"}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) readFile(f);
            }}
          />
          <details>
            <summary className="small">…or paste the rows</summary>
            <textarea
              value={csv}
              onChange={(e) => setCsv(e.target.value)}
              placeholder={"Title,Published,Views,Likes,Comments\nHaunted well,2025-03-02,12000,900,45"}
              rows={5}
            />
          </details>
          <div className="form-actions">
            <button className="main" disabled={!csv.trim() || !!busy} onClick={importCsv}>
              {busy === "csv" ? "Importing…" : "Import"}
            </button>
          </div>
        </div>
        <details className="tips">
          <summary className="small">How to export</summary>
          <ul className="small">
            <li>
              <b>YouTube:</b> YouTube Studio → Analytics → Advanced mode → Content → pick a date range (e.g. lifetime) →
              Export → CSV. Upload the <i>Table data.csv</i> file.
            </li>
            <li>
              <b>Instagram / Facebook:</b> Meta Business Suite → Insights → Content → Export data → CSV.
            </li>
            <li>
              <b>Any other:</b> your own sheet with a header row. Columns it understands: Title, Caption, URL,
              Published, Duration, Views, Likes, Comments, Shares, Saves, Reach, Type.
            </li>
          </ul>
        </details>
        <h3>Straight from a connected account</h3>
        <p className="mut small">
          Reads your existing uploads (up to 500) and their numbers. Needs the account connected on Publish. Read-only,
          free.
        </p>
        <div className="form-actions">
          <button className="sm" disabled={!!busy} onClick={() => importApi("youtube")}>
            <Download size={14} aria-hidden="true" /> {busy === "youtube" ? "Reading…" : "Read my YouTube uploads"}
          </button>
          <button className="sm" disabled={!!busy} onClick={() => importApi("instagram")}>
            <Download size={14} aria-hidden="true" /> {busy === "instagram" ? "Reading…" : "Read my Instagram posts"}
          </button>
          <button className="ghost sm" onClick={() => go("Publish")}>
            Connect accounts
          </button>
        </div>
      </section>

      <section>
        <h2>
          <Sparkles size={17} aria-hidden="true" /> What to post next
        </h2>
        {rep && rep.tips.length > 0 ? (
          <ul className="tip-list">
            {rep.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        ) : (
          <p className="empty">Import some past posts to see what works for you.</p>
        )}
        {rep && rep.winningWords.length > 0 && (
          <>
            <h3>Words in your best posts</h3>
            <div className="word-cloud">
              {rep.winningWords.map((w) => (
                <span className="chip" key={w.word} title={`In ${w.top} top posts, ${w.bottom} weak ones`}>
                  {w.word}
                </span>
              ))}
            </div>
          </>
        )}
        <h3>AI ideas from your numbers</h3>
        <div className="form-actions">
          <select
            className="auto"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            aria-label="How many ideas"
          >
            {[3, 6, 9, 12].map((c) => (
              <option key={c} value={c}>
                {c} ideas
              </option>
            ))}
          </select>
          <button
            className="main"
            disabled={!rep || rep.measured < 5 || !!busy}
            title={rep && rep.measured < 5 ? "Import at least 5 posts with numbers" : undefined}
            onClick={() =>
              run("next", async () => {
                await api("/growth/next", "POST", { platform: platform || undefined, count });
              })
            }
          >
            <Sparkles size={15} aria-hidden="true" /> Suggest next posts
          </button>
        </div>
        {rep?.run && (
          <>
            <TaskBox task={rep.run.task} label="next-post ideas" onChange={load} onMessage={setMsg} />
            {rep.run.summary && <p>{rep.run.summary}</p>}
            {rep.run.ideas.length > 0 && (
              <ul className="plain-list">
                {rep.run.ideas.map((i, k) => (
                  <li key={k}>
                    <b>{i.text}</b>
                    <div className="mut small">
                      {[i.format, i.channel, i.hook && `hook: “${i.hook}”`, i.why].filter(Boolean).join(" · ")}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {rep.run.ideas.length > 0 && (
              <button className="sm" onClick={() => go("Ideas")}>
                Open them in Ideas
              </button>
            )}
          </>
        )}
      </section>

      {rep && rep.measured > 0 && (
        <>
          <section className="span-all">
            <h2>Views over time</h2>
            <Timeline rows={rep.timeline} />
          </section>
          <section className="span-all">
            <h2>What works for you</h2>
            <p className="mut small">
              "vs usual" compares each group's median views with your overall median. Green = clearly better, red =
              clearly worse (3+ posts).
            </p>
            <div className="grid" style={{ marginBottom: 0 }}>
              {Object.entries(rep.segments)
                .filter(([, rows]) => rows.length > 1)
                .map(([g, rows]) => (
                  <div key={g}>
                    <h3>{GROUPS[g] ?? g}</h3>
                    <SegTable rows={rows} />
                  </div>
                ))}
            </div>
          </section>
          <section>
            <h2>Best posts</h2>
            {rep.top.map((p) => (
              <PostLine key={p.id} p={p} />
            ))}
          </section>
          <section>
            <h2>Weakest posts</h2>
            {rep.weak.length ? (
              rep.weak.map((p) => <PostLine key={p.id} p={p} />)
            ) : (
              <p className="empty">Needs 8+ posts.</p>
            )}
          </section>
        </>
      )}

      {posts.length > 0 && (
        <section className="span-all">
          <details>
            <summary>
              All imported posts ({posts.length}
              {posts.length === 300 ? "+" : ""})
            </summary>
            <div className="scroll">
              <table className="seg-table">
                <thead>
                  <tr>
                    <th scope="col">Post</th>
                    <th scope="col">Platform</th>
                    <th scope="col">Date</th>
                    <th scope="col" className="num">
                      Views
                    </th>
                    <th scope="col" className="num">
                      Likes
                    </th>
                    <th scope="col" className="num">
                      Comments
                    </th>
                    <th scope="col" />
                  </tr>
                </thead>
                <tbody>
                  {posts.map((p) => (
                    <tr key={p.id}>
                      <td style={{ maxWidth: 340 }}>
                        <span className="one-line">{p.title || p.caption || p.externalId}</span>
                      </td>
                      <td>{p.platform}</td>
                      <td>{p.published?.slice(0, 10) ?? "–"}</td>
                      <td className="num">{n(p.views ?? p.reach)}</td>
                      <td className="num">{n(p.likes)}</td>
                      <td className="num">{n(p.comments)}</td>
                      <td>
                        <button
                          className="sm danger"
                          aria-label="Remove this post from the analysis"
                          onClick={() => run("del", () => api(`/growth/posts/${p.id}`, "DELETE"))}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}
      <Toast msg={msg} onDone={() => setMsg("")} />
    </div>
  );
}
