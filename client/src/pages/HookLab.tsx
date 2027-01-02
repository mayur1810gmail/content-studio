import { FlaskConical } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { HookTest, HookVariant, Idea, Voice } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { api, copyText, fileUrl, uploadAsset, useList } from "../lib/api.ts";
import type { LibraryAsset } from "./Library.tsx";

type Test = HookTest & { suggested: number | null };

const SIZES = { youtube: [1280, 720], short: [1080, 1920], square: [1080, 1080] } as const;
type Size = keyof typeof SIZES;
const PRESETS = {
  horror: { bg: ["#050505", "#3a0606"], text: "#ffffff", stroke: "#b00000", accent: "#ff2a2a" },
  cosy: { bg: ["#fff3e0", "#ffb74d"], text: "#3e2723", stroke: "#ffffff", accent: "#e65100" },
  bold: { bg: ["#111111", "#333333"], text: "#ffe600", stroke: "#000000", accent: "#ffe600" },
  clean: { bg: ["#0d47a1", "#42a5f5"], text: "#ffffff", stroke: "#0d1b2a", accent: "#ffffff" },
} as const;
type Preset = keyof typeof PRESETS;

/** Draws a thumbnail: background (picture or gradient), dark fade, big outlined words. */
function draw(c: HTMLCanvasElement, o: { text: string; size: Size; preset: Preset; img: HTMLImageElement | null }) {
  const [w, h] = SIZES[o.size];
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const p = PRESETS[o.preset];
  if (o.img) {
    const s = Math.max(w / o.img.width, h / o.img.height);
    g.drawImage(o.img, (w - o.img.width * s) / 2, (h - o.img.height * s) / 2, o.img.width * s, o.img.height * s);
    const fade = g.createLinearGradient(0, h * 0.35, 0, h);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(1, "rgba(0,0,0,0.75)");
    g.fillStyle = fade;
    g.fillRect(0, 0, w, h);
  } else {
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, p.bg[0]);
    bg.addColorStop(1, p.bg[1]);
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  // Wrap the words into at most 3 lines, as big as fits.
  const words = o.text.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!words.length) return;
  const maxW = w * 0.88;
  let size = Math.round(h / (o.size === "youtube" ? 3.4 : 6));
  let lines: string[] = [];
  const font = (px: number) => `900 ${px}px Impact, "Arial Black", "Nirmala UI", "Noto Sans Devanagari", sans-serif`;
  for (; size > 24; size -= 4) {
    g.font = font(size);
    lines = [];
    let cur = "";
    for (const word of words) {
      const next = cur ? `${cur} ${word}` : word;
      if (g.measureText(next).width > maxW && cur) {
        lines.push(cur);
        cur = word;
      } else cur = next;
    }
    lines.push(cur);
    if (lines.length <= 3 && lines.every((l) => g.measureText(l).width <= maxW)) break;
  }
  g.font = font(size);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  const lineH = size * 1.05;
  const top = (o.size === "youtube" ? h * 0.62 : h * 0.72) - ((lines.length - 1) * lineH) / 2;
  lines.forEach((l, i) => {
    const y = top + i * lineH;
    g.lineWidth = size * 0.16;
    g.strokeStyle = p.stroke;
    g.strokeText(l, w / 2, y);
    g.fillStyle = i === lines.length - 1 && lines.length > 1 ? p.accent : p.text;
    g.fillText(l, w / 2, y);
  });
}

function ThumbMaker({
  text,
  images,
  onSaved,
  onMessage,
}: {
  text: string;
  images: LibraryAsset[];
  onSaved: (assetId: number) => void;
  onMessage: (m: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [words, setWords] = useState(text);
  const [size, setSize] = useState<Size>("youtube");
  const [preset, setPreset] = useState<Preset>("horror");
  const [bgId, setBgId] = useState("");
  const [img, setImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    const a = images.find((x) => String(x.id) === bgId);
    if (!a) {
      setImg(null);
      return;
    }
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = fileUrl(a.file);
  }, [bgId]);
  useEffect(() => {
    if (ref.current) draw(ref.current, { text: words, size, preset, img });
  }, [words, size, preset, img]);

  const save = () =>
    ref.current?.toBlob(async (b) => {
      if (!b) return;
      try {
        const id = await uploadAsset(b, {
          name: `Thumbnail: ${words.slice(0, 40)}`,
          source: "made in app",
          licence: "own",
        });
        onSaved(id);
        onMessage("Thumbnail saved to the Library.");
      } catch (e) {
        onMessage((e as Error).message);
      }
    }, "image/png");

  return (
    <div className="thumb-maker">
      <canvas ref={ref} className={`thumb-canvas ${size}`} aria-label="Thumbnail preview" />
      <div className="form-grid">
        <label className="span2">
          Words on the thumbnail
          <input value={words} onChange={(e) => setWords(e.target.value)} />
        </label>
        <label>
          Size
          <select value={size} onChange={(e) => setSize(e.target.value as Size)}>
            <option value="youtube">YouTube 1280×720</option>
            <option value="short">Short / Reel 1080×1920</option>
            <option value="square">Square 1080×1080</option>
          </select>
        </label>
        <label>
          Style
          <select value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
            {Object.keys(PRESETS).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="span2">
          Background picture
          <select value={bgId} onChange={(e) => setBgId(e.target.value)}>
            <option value="">Colour only</option>
            {images.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name || `#${a.id}`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button className="main sm" onClick={save}>
        Save thumbnail
      </button>
    </div>
  );
}

/**
 * Phase 8: hook lab. The AI writes title + thumbnail variants; you make a
 * thumbnail for each, post them (or A/B test them on YouTube), type in the
 * numbers, and the winner becomes a known hook for the channel's voice.
 */
export default function HookLab() {
  const tests = useList<Test>("/hooks");
  const voices = useList<Voice>("/voices");
  const ideas = useList<Idea>("/ideas");
  const library = useList<LibraryAsset>("/assets");
  const [form, setForm] = useState({ topic: "", ideaId: "", voiceId: "", count: 4, platform: "YouTube" });
  const [open, setOpen] = useState<{ test: number; variant: number } | null>(null);
  const [nums, setNums] = useState<Record<string, HookVariant[]>>({});
  const [msg, setMsg] = useState("");
  const images = library.rows.filter((a) => a.kind === "image");
  const fileOf = (id: number | null) => library.rows.find((a) => a.id === id)?.file;

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
    await tests.reload();
  };
  const variantsOf = (t: Test) => nums[t.id] ?? t.variants;
  const setNum = (t: Test, i: number, k: "views" | "ctr", v: string) => {
    const list = variantsOf(t).map((x, n) => (n === i ? { ...x, [k]: v === "" ? null : Number(v) } : x));
    setNums({ ...nums, [t.id]: list });
  };
  const saveVariants = (t: Test, list: HookVariant[], done = "Saved.") =>
    run(async () => {
      await api(`/hooks/${t.id}`, "PUT", { variants: list });
      setNums(({ [t.id]: _, ...rest }) => rest);
    }, done);

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="grid">
        <section className="card">
          <h2>New hook test</h2>
          <p className="mut">
            Get 2–6 different titles + thumbnail words for one video. Make a thumbnail for each, test them, and keep the
            winner. Winners teach the channel's voice.
          </p>
          <div className="form-grid">
            <label className="span2">
              From an idea
              <select value={form.ideaId} onChange={(e) => setForm({ ...form, ideaId: e.target.value })}>
                <option value="">— or type the topic below —</option>
                {ideas.rows
                  .filter((i) => i.status !== "archived")
                  .slice(0, 80)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.text.slice(0, 70)}
                    </option>
                  ))}
              </select>
            </label>
            {!form.ideaId && (
              <label className="span2">
                What is the video about?
                <textarea rows={2} value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} />
              </label>
            )}
            <label>
              Voice
              <select value={form.voiceId} onChange={(e) => setForm({ ...form, voiceId: e.target.value })}>
                <option value="">Auto (by keywords)</option>
                {voices.rows.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Variants
              <select value={form.count} onChange={(e) => setForm({ ...form, count: Number(e.target.value) })}>
                {[2, 3, 4, 5, 6].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              Platform
              <select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
                {["YouTube", "YouTube Shorts", "Instagram Reels", "Facebook"].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
          </div>
          <button
            className="main"
            disabled={!form.ideaId && !form.topic.trim()}
            onClick={() =>
              run(async () => {
                await api("/hooks", "POST", {
                  ...form,
                  ideaId: form.ideaId ? Number(form.ideaId) : null,
                  voiceId: form.voiceId ? Number(form.voiceId) : null,
                });
                setForm({ ...form, topic: "", ideaId: "" });
              }, "Writing hooks.")
            }
          >
            ✨ Write hooks
          </button>
          <h3>How to test</h3>
          <ol className="tips">
            <li>
              YouTube Studio → your video → “Test & compare” lets you upload up to 3 thumbnails (and titles); it picks
              the winner by watch time.
            </li>
            <li>No built-in test? Post variants on different days or platforms and compare views.</li>
            <li>Type the CTR (%) or views below; the best one is suggested.</li>
          </ol>
        </section>

        <section className="card">
          <h2>Tests</h2>
          {!tests.rows.length && (
            <div className="empty">
              <FlaskConical size={28} aria-hidden="true" />
              <p>No tests yet.</p>
            </div>
          )}
          {tests.rows.map((t) => {
            const list = variantsOf(t);
            const dirty = !!nums[t.id];
            return (
              <article key={t.id} className="hook-test">
                <div className="section-head">
                  <h3 className="one-line">{t.topic}</h3>
                  <div className="row">
                    <span
                      className={`chip ${t.status === "done" ? "done" : t.status === "running" ? "running" : "plain"}`}
                    >
                      {t.status === "done" ? "winner picked" : t.status === "running" ? "testing" : "writing"}
                    </span>
                    <button
                      className="sm ghost danger"
                      aria-label="Delete test"
                      onClick={() => confirm("Delete this test?") && run(() => api(`/hooks/${t.id}`, "DELETE"))}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <TaskBox task={t.task} label="hooks" onChange={tests.reload} onMessage={setMsg} />
                {list.length > 0 && (
                  <ol className="variants">
                    {list.map((v, i) => (
                      <li
                        key={i}
                        className={`variant${t.winner === i ? " winner" : ""}${t.suggested === i && t.winner == null ? " suggested" : ""}`}
                      >
                        <div className="variant-thumb">
                          {fileOf(v.thumbAsset) ? (
                            <img src={fileUrl(fileOf(v.thumbAsset)!)} alt={`Thumbnail for ${v.text}`} />
                          ) : (
                            <span>{v.thumb || "—"}</span>
                          )}
                        </div>
                        <div className="grow">
                          <b>{v.text}</b>
                          <small className="mut">
                            {v.thumb && `Thumb: “${v.thumb}” · `}
                            {v.why}
                            {v.score != null && ` · AI ${v.score}/10`}
                          </small>
                          <div className="row wrap variant-nums">
                            <label>
                              CTR %
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                value={v.ctr ?? ""}
                                onChange={(e) => setNum(t, i, "ctr", e.target.value)}
                              />
                            </label>
                            <label>
                              Views
                              <input
                                type="number"
                                min="0"
                                value={v.views ?? ""}
                                onChange={(e) => setNum(t, i, "views", e.target.value)}
                              />
                            </label>
                            <button className="sm" onClick={() => run(() => copyText(v.text), "Title copied.")}>
                              Copy title
                            </button>
                            <button
                              className="sm"
                              onClick={() =>
                                setOpen(open?.test === t.id && open.variant === i ? null : { test: t.id, variant: i })
                              }
                            >
                              {v.thumbAsset ? "Redo thumbnail" : "Make thumbnail"}
                            </button>
                            {t.winner !== i && (
                              <button
                                className="sm main alt"
                                onClick={() =>
                                  run(() => api(`/hooks/${t.id}`, "PUT", { winner: i }), "Winner saved to the voice.")
                                }
                              >
                                {t.suggested === i ? "★ Pick (best numbers)" : "Pick winner"}
                              </button>
                            )}
                            {t.winner === i && <span className="chip done">★ winner</span>}
                          </div>
                          {open?.test === t.id && open.variant === i && (
                            <ThumbMaker
                              text={v.thumb || v.text}
                              images={images}
                              onMessage={setMsg}
                              onSaved={(id) => {
                                library.reload();
                                setOpen(null);
                                saveVariants(
                                  t,
                                  list.map((x, n) => (n === i ? { ...x, thumbAsset: id } : x)),
                                  "Thumbnail added to the variant.",
                                );
                              }}
                            />
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
                {dirty && (
                  <button className="main sm" onClick={() => saveVariants(t, list, "Numbers saved.")}>
                    Save numbers
                  </button>
                )}
              </article>
            );
          })}
        </section>
      </div>
    </>
  );
}
