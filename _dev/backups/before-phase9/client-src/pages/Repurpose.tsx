import { Recycle, Scissors } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { DraftListItem, Repurpose as Rep, RepurposeSource, RepurposeTarget } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { api, copyText, fileUrl, useList } from "../lib/api.ts";
import type { LibraryAsset } from "./Library.tsx";

type Info = {
  targets: Record<RepurposeTarget, { platform: string; label: string; how: string }>;
  list: { id: number; title: string; targets: RepurposeTarget[]; done: boolean; waiting: boolean; created: string }[];
};
type Seg = { start: string; end: string; title: string };
const SOURCES: { id: RepurposeSource["kind"]; label: string }[] = [
  { id: "text", label: "Paste text or a transcript" },
  { id: "draft", label: "A draft" },
  { id: "post", label: "A social post (Post maker)" },
  { id: "ad", label: "An ad (Ad maker)" },
  { id: "script", label: "A video script" },
];

/**
 * Phase 7: reuse and repurpose. One piece → many: a long video's transcript
 * becomes a Short script, a LinkedIn post, an X thread, a newsletter…
 * (as drafts), optionally in another language. Timestamps in the transcript
 * give suggested clips, and the clip cutter makes them into 9:16 videos
 * on this computer (free).
 */
export default function Repurpose() {
  const [info, setInfo] = useState<Info | null>(null);
  const [rep, setRep] = useState<Rep | null>(null);
  const [kind, setKind] = useState<RepurposeSource["kind"]>("text");
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [sourceId, setSourceId] = useState<number | null>(null);
  const [targets, setTargets] = useState<RepurposeTarget[]>(["short", "linkedin", "xthread"]);
  const [language, setLanguage] = useState("same");
  const [msg, setMsg] = useState("");
  const drafts = useList<DraftListItem>("/drafts");
  const posts = useList<{ id: number; title: string }>("/posts");
  const ads = useList<{ id: number; title: string }>("/ads");
  const scripts = useList<{ id: number; title: string }>("/scripts");
  const library = useList<LibraryAsset>("/assets");

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const load = () => api<Info>("/repurpose").then(setInfo);
  const open = useCallback((id: number) => run(async () => setRep(await api<Rep>(`/repurpose/${id}`))), []);

  useEffect(() => {
    load().catch((e) => setMsg(e.message));
    const id = Number(sessionStorage.getItem("openRepurpose"));
    sessionStorage.removeItem("openRepurpose");
    if (id > 0) open(id);
  }, []);

  const working = rep?.task && (rep.task.status === "queued" || rep.task.status === "running");
  useEffect(() => {
    if (!working || !rep) return;
    const t = setInterval(() => open(rep.id), 2000);
    return () => clearInterval(t);
  }, [working, rep?.id]);

  const choices =
    kind === "draft"
      ? drafts.rows.map((d) => ({ id: d.id, title: `${d.platform}: ${d.title || d.body.slice(0, 50)}` }))
      : kind === "post"
        ? posts.rows
        : kind === "ad"
          ? ads.rows
          : kind === "script"
            ? scripts.rows
            : [];

  const start = () =>
    run(async () => {
      const r = await api<Rep>("/repurpose", "POST", {
        source: kind === "text" ? { kind, text, title: title || undefined } : { kind, id: sourceId },
        targets,
        language,
      });
      setRep(r);
      setText("");
      await load();
    }, "Repurposing started.");

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="grid">
        <section className="card">
          <h2>Reuse one piece everywhere</h2>
          <div className="form-grid">
            <label className="span2">
              Start from
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as RepurposeSource["kind"]);
                  setSourceId(null);
                }}
              >
                {SOURCES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            {kind === "text" ? (
              <>
                <label className="span2">
                  Title (optional)
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="The haunted well – full video"
                  />
                </label>
                <label className="span2">
                  Text or transcript
                  <textarea
                    rows={8}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={
                      "Paste a blog post, a video transcript (YouTube → … → Show transcript), notes…\nWith timestamps like 1:05 the AI also suggests Shorts to cut."
                    }
                  />
                </label>
              </>
            ) : (
              <label className="span2">
                Which one
                <select
                  value={sourceId ?? ""}
                  onChange={(e) => setSourceId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Choose…</option>
                  {choices.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <fieldset className="span2 checks">
              <legend>Make</legend>
              {info &&
                (Object.keys(info.targets) as RepurposeTarget[]).map((t) => (
                  <label key={t} className="check" title={info.targets[t].how}>
                    <input
                      type="checkbox"
                      checked={targets.includes(t)}
                      onChange={(e) => setTargets(e.target.checked ? [...targets, t] : targets.filter((x) => x !== t))}
                    />
                    {info.targets[t].label}
                  </label>
                ))}
            </fieldset>
            <label>
              Language
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="same">Same as the source</option>
                <option>English</option>
                <option>Hindi</option>
                <option>Hinglish</option>
              </select>
            </label>
          </div>
          <div className="row">
            <button
              className="main"
              disabled={!targets.length || (kind === "text" ? text.trim().length < 20 : !sourceId)}
              onClick={start}
            >
              Repurpose
            </button>
          </div>

          <h2>Earlier</h2>
          {!info?.list.length ? (
            <div className="empty">
              <Recycle size={28} aria-hidden="true" />
              <p>Nothing repurposed yet.</p>
            </div>
          ) : (
            <ul className="plain-list">
              {info.list.map((r) => (
                <li key={r.id} className="row">
                  <span className="grow">
                    <b>{r.title}</b>
                    <small className="mut"> · {r.targets.length} format(s)</small>
                    {r.waiting && <span className="chip warn">your turn</span>}
                    {r.done && <span className="chip ok">done</span>}
                  </span>
                  <button className="sm" onClick={() => open(r.id)}>
                    Open
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          {rep ? (
            <>
              <div className="row">
                <h2 className="grow">{rep.source.title ?? "Repurposed"}</h2>
                <button
                  className="sm danger"
                  onClick={() =>
                    confirm("Delete this repurpose? Drafts it made stay in Studio.") &&
                    run(async () => {
                      await api(`/repurpose/${rep.id}`, "DELETE");
                      setRep(null);
                      await load();
                    }, "Deleted.")
                  }
                >
                  Delete
                </button>
              </div>
              <TaskBox task={rep.task} label="repurposed pieces" onChange={() => open(rep.id)} onMessage={setMsg} />
              {rep.result && (
                <>
                  <p className="mut">Saved as drafts in Studio, ready to review, approve and schedule.</p>
                  {rep.result.items.map((it, i) => (
                    <details key={i} className="rep-item" open={i === 0}>
                      <summary>
                        <b>{info?.targets[it.target]?.label ?? it.target}</b> <span className="mut">{it.title}</span>
                      </summary>
                      <pre className="output">{it.body}</pre>
                      <button className="sm" onClick={() => run(() => copyText(it.body), "Copied.")}>
                        Copy
                      </button>
                    </details>
                  ))}
                </>
              )}
              <ClipCutter
                videos={library.rows.filter((a) => a.kind === "video")}
                suggested={rep.result?.clips ?? []}
                onDone={() => library.reload()}
                run={run}
              />
            </>
          ) : (
            <>
              <h2>Results</h2>
              <p className="mut">Start on the left. Each new piece stands on its own and lands in Studio as a draft.</p>
              <ClipCutter
                videos={library.rows.filter((a) => a.kind === "video")}
                suggested={[]}
                onDone={() => library.reload()}
                run={run}
              />
            </>
          )}
        </section>
      </div>
    </>
  );
}

function ClipCutter({
  videos,
  suggested,
  onDone,
  run,
}: {
  videos: LibraryAsset[];
  suggested: { start: string; end: string; title: string; why: string }[];
  onDone: () => void;
  run: (f: () => Promise<unknown>, done?: string) => Promise<void>;
}) {
  const [assetId, setAssetId] = useState<number | null>(null);
  const [format, setFormat] = useState("9:16");
  const [segs, setSegs] = useState<Seg[]>([{ start: "", end: "", title: "" }]);
  const [made, setMade] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (suggested.length) setSegs(suggested.map((s) => ({ start: s.start, end: s.end, title: s.title })));
  }, [suggested.length]);

  const setSeg = (i: number, k: keyof Seg, v: string) => setSegs(segs.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const cut = () => {
    setBusy(true);
    run(async () => {
      const r = await api<{ assetIds: number[] }>("/clips/cut", "POST", {
        assetId,
        format,
        segments: segs.filter((s) => s.start && s.end),
      });
      setMade(r.assetIds);
      onDone();
    }, "Clips cut and saved in the Library.").finally(() => setBusy(false));
  };

  return (
    <details className="tools-box cutter" open={suggested.length > 0}>
      <summary>
        <Scissors size={15} aria-hidden="true" /> Clip cutter: long video → Shorts (free, on this computer)
      </summary>
      {suggested.length > 0 && (
        <ul className="plain-list">
          {suggested.map((s, i) => (
            <li key={i}>
              <b>
                {s.start}–{s.end}
              </b>{" "}
              {s.title} <small className="mut">{s.why}</small>
            </li>
          ))}
        </ul>
      )}
      <div className="form-grid">
        <label>
          Video from the Library
          <select value={assetId ?? ""} onChange={(e) => setAssetId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Choose…</option>
            {videos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name || `#${v.id}`}
              </option>
            ))}
          </select>
        </label>
        <label>
          Size
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="9:16">9:16 (Shorts, Reels)</option>
            <option value="1:1">1:1</option>
            <option value="4:5">4:5</option>
            <option value="16:9">16:9</option>
          </select>
        </label>
      </div>
      {segs.map((s, i) => (
        <div key={i} className="row seg-row">
          <input
            aria-label="Start"
            value={s.start}
            onChange={(e) => setSeg(i, "start", e.target.value)}
            placeholder="1:05"
          />
          <input aria-label="End" value={s.end} onChange={(e) => setSeg(i, "end", e.target.value)} placeholder="1:40" />
          <input
            className="grow"
            aria-label="Clip name"
            value={s.title}
            onChange={(e) => setSeg(i, "title", e.target.value)}
            placeholder="Clip name"
          />
          <button className="sm" aria-label="Remove part" onClick={() => setSegs(segs.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <div className="row wrap">
        <button className="sm" onClick={() => setSegs([...segs, { start: "", end: "", title: "" }])}>
          + Part
        </button>
        <button className="main" disabled={busy || !assetId || !segs.some((s) => s.start && s.end)} onClick={cut}>
          {busy ? "Cutting…" : "Cut clips"}
        </button>
      </div>
      {made.length > 0 && (
        <div className="clip-grid">
          {made.map((id) => {
            const a = videos.find((v) => v.id === id);
            return a ? (
              <video key={id} controls src={fileUrl(a.file)} />
            ) : (
              <span key={id} className="mut">
                #{id} saved
              </span>
            );
          })}
        </div>
      )}
    </details>
  );
}
