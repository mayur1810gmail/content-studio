import { Megaphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type {
  AdBrief,
  AdProject,
  AdScene,
  Character,
  ClipJob,
  MediaStatus,
  PaidMediaStatus,
  Render,
} from "../../../shared/types.ts";
import {
  DEFAULT_TOOLS,
  getTool,
  imagePrompt,
  videoPrompt,
  voicePrompt,
  type Shot,
  type Style,
  type Tool,
  type ToolChoice,
} from "../../../shared/tools.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { ToolPicker } from "../components/ToolPicker.tsx";
import { VoiceService } from "../components/VoiceService.tsx";
import { api, copyText, fileUrl, uploadAsset, useList } from "../lib/api.ts";
import type { LibraryAsset } from "./Library.tsx";

type AdListItem = {
  id: number;
  title: string;
  stage: AdProject["stage"];
  seconds: number;
  format: string;
  scenes: number;
  approved: number;
  waiting: boolean;
  updated: string;
};
type ToolsInfo = { defaults: ToolChoice };
type SceneEdit = Omit<Partial<AdScene>, "shot"> & { shot?: Partial<Shot> };

const STEPS = ["Script", "Scenes & images", "Clips", "Voice & video", "Post kit"] as const;
type Step = (typeof STEPS)[number];

const EMPTY_BRIEF: AdBrief = {
  product: "",
  idea: "",
  offer: "",
  audience: "",
  cta: "",
  seconds: 30,
  format: "9:16",
  style: "",
  language: "English",
  tone: "",
};

const SHOT_FIELDS: { key: keyof Shot; label: string }[] = [
  { key: "subject", label: "Subject" },
  { key: "action", label: "Action" },
  { key: "setting", label: "Setting" },
  { key: "camera", label: "Camera" },
  { key: "lighting", label: "Lighting" },
  { key: "mood", label: "Mood" },
  { key: "motion", label: "Motion (video)" },
  { key: "negative", label: "Avoid" },
];

const stateChip = (s: AdScene["imageState"], has: boolean) =>
  s === "approved" ? "✓ approved" : s === "rejected" ? "✕ rejected" : has ? "to review" : "missing";

/**
 * Phase 6: ad video maker. Brief → script → scenes → image and video
 * prompts for the tools you picked → images and clips, each approved or
 * reworked → voice-over, music and the MP4 → captions, hashtags, ad copy.
 */
export default function AdMaker() {
  const list = useList<AdListItem>("/ads");
  const library = useList<LibraryAsset>("/assets");
  const cast = useList<Character>("/cast");
  const [characterId, setCharacterId] = useState<number | null>(null);
  const [ad, setAd] = useState<AdProject | null>(null);
  const [step, setStep] = useState<Step>("Script");
  const [brief, setBrief] = useState<AdBrief>(EMPTY_BRIEF);
  const [tools, setTools] = useState<ToolChoice>(DEFAULT_TOOLS);
  const [paid, setPaid] = useState<PaidMediaStatus | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    api<ToolsInfo>("/tools").then(
      (t) => setTools(t.defaults),
      () => {},
    );
    api<PaidMediaStatus>("/media/paid").then(setPaid, () => {});
    // Opened from the assistant or the flow page.
    const id = Number(sessionStorage.getItem("openAd"));
    sessionStorage.removeItem("openAd");
    if (id > 0) open(id);
  }, []);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const reload = useCallback(
    async (id?: number) => {
      const target = id ?? ad?.id;
      if (!target) return;
      const next = await api<AdProject>(`/ads/${target}`);
      setAd(next);
      return next;
    },
    [ad?.id],
  );

  // The step to show when an ad opens: the first one with work left.
  const firstOpenStep = (a: AdProject): Step =>
    !a.scriptApproved || !a.scenes.length
      ? a.scenes.length
        ? "Scenes & images"
        : "Script"
      : a.scenes.some((s) => s.imageState !== "approved")
        ? "Scenes & images"
        : "Clips";

  const open = (id: number) =>
    run(async () => {
      const a = await reload(id);
      if (a) setStep(firstOpenStep(a));
    });

  const create = () =>
    run(async () => {
      const a = await api<AdProject>("/ads", "POST", { brief, tools, characterId });
      setAd(a);
      setStep("Script");
      setBrief(EMPTY_BRIEF);
      await list.reload();
    }, "Ad started. The script is next.");

  // While the AI works, or a paid clip is being made, refresh by itself.
  const working = ad?.task && (ad.task.status === "queued" || ad.task.status === "running");
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => reload().catch(() => {}), 2000);
    return () => clearInterval(t);
  }, [working, reload]);

  if (!ad)
    return (
      <>
        <Toast msg={msg} onDone={() => setMsg("")} />
        <div className="grid">
          <section className="card">
            <h2>New ad video</h2>
            <p className="mut">
              Describe the ad once. The app writes the script, splits it into scenes, and gives you image and video
              prompts for the tools you pick. Approve or rework each step.
            </p>
            <BriefForm brief={brief} onChange={setBrief} />
            {cast.rows.length > 0 && (
              <div className="form-grid">
                <label className="span2">
                  Character or product (Cast)
                  <select
                    value={characterId ?? ""}
                    onChange={(e) => setCharacterId(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">None</option>
                    {cast.rows.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <details className="tools-box">
              <summary>Tools for this ad</summary>
              <ToolPicker value={tools} onChange={setTools} />
            </details>
            <div className="row">
              <button className="main" onClick={create} disabled={!brief.product.trim() || !brief.idea.trim()}>
                Write the script
              </button>
            </div>
          </section>
          <section className="card">
            <h2>Your ads</h2>
            {list.rows.length === 0 ? (
              <div className="empty">
                <Megaphone size={28} aria-hidden="true" />
                <p>No ads yet. Describe one on the left.</p>
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Ad</th>
                    <th>Step</th>
                    <th>Images</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {list.rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <b>{r.title}</b>
                        <div className="mut">
                          {r.seconds}s · {r.format}
                        </div>
                      </td>
                      <td>
                        <span className={`chip ${r.waiting ? "warn" : ""}`}>
                          {r.waiting ? "your turn" : r.stage === "assets" ? "images & clips" : r.stage}
                        </span>
                      </td>
                      <td>
                        {r.approved}/{r.scenes}
                      </td>
                      <td className="right">
                        <button className="sm" onClick={() => open(r.id)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </>
    );

  // ---- One ad ----

  const textTool = getTool(ad.tools.text, "text");
  const saveTools = (next: ToolChoice) =>
    run(async () => {
      setAd(await api<AdProject>(`/ads/${ad.id}`, "PATCH", { tools: next }));
    });
  const patchScene = (n: number, body: SceneEdit, done?: string) =>
    run(async () => {
      setAd(await api<AdProject>(`/ads/${ad.id}/scenes/${n}`, "PATCH", body));
    }, done);

  const imagesDone = ad.scenes.length > 0 && ad.scenes.every((s) => s.imageState === "approved");
  const clipsNeeded = getTool(ad.tools.video, "video").id !== "motion";
  const clipsDone = !clipsNeeded || (ad.scenes.length > 0 && ad.scenes.every((s) => s.clipState === "approved"));
  const stepDone: Record<Step, boolean> = {
    Script: ad.scriptApproved,
    "Scenes & images": imagesDone,
    Clips: imagesDone && clipsDone,
    "Voice & video": false,
    "Post kit": !!ad.extras,
  };
  const stepReady: Record<Step, boolean> = {
    Script: true,
    "Scenes & images": ad.scenes.length > 0,
    Clips: ad.scenes.length > 0,
    "Voice & video": ad.scenes.length > 0,
    "Post kit": !!ad.extras,
  };

  const del = () =>
    confirm(`Delete “${ad.title}”? Images and clips stay in the Library.`) &&
    run(async () => {
      await api(`/ads/${ad.id}`, "DELETE");
      setAd(null);
      await list.reload();
    }, "Ad deleted.");

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <section className="card ad-head">
        <div className="row">
          <button
            className="sm"
            onClick={() => {
              setAd(null);
              list.reload();
            }}
          >
            ← All ads
          </button>
          <h2 className="grow">{ad.title}</h2>
          <span className="mut hide-xs">
            {ad.brief.seconds}s · {ad.brief.format} · {ad.brief.language}
          </span>
          <select
            aria-label="Character (Cast)"
            title="Keeps the same character or product in every scene"
            value={ad.characterId ?? ""}
            onChange={(e) =>
              run(async () => {
                setAd(
                  await api<AdProject>(`/ads/${ad.id}`, "PATCH", {
                    characterId: e.target.value ? Number(e.target.value) : null,
                  }),
                );
              }, "Cast saved: the style guide now uses their description.")
            }
          >
            <option value="">No cast</option>
            {cast.rows.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <a className="btn sm" href={`/api/ads/${ad.id}/pack.md`} download>
            Prompt pack (.md)
          </a>
          <a className="btn sm hide-xs" href={`/api/ads/${ad.id}/pack.json`} download>
            .json
          </a>
          <button className="sm danger" onClick={del}>
            Delete
          </button>
        </div>
        <ol className="stepper">
          {STEPS.map((s, i) => (
            <li key={s} className={`${step === s ? "on" : ""} ${stepDone[s] ? "done" : ""}`}>
              <button disabled={!stepReady[s]} onClick={() => setStep(s)}>
                <span className="dot">{stepDone[s] ? "✓" : i + 1}</span>
                <span className="lbl">{s}</span>
              </button>
            </li>
          ))}
        </ol>
        <details className="tools-box">
          <summary>
            Tools: {getTool(ad.tools.image, "image").label} · {getTool(ad.tools.video, "video").label} ·{" "}
            {getTool(ad.tools.voice, "voice").label} · text by {textTool.label}
          </summary>
          <ToolPicker value={ad.tools} onChange={saveTools} />
          <p className="mut">Switching a tool rewrites the prompts below instantly. No AI call, no cost.</p>
        </details>
        {ad.characterId && (
          <CastTip
            name={cast.rows.find((c) => c.id === ad.characterId)?.name ?? "your cast member"}
            refs={cast.rows.find((c) => c.id === ad.characterId)?.refs ?? []}
            fileOf={(id) => library.rows.find((a) => a.id === id)?.file}
            tips={[getTool(ad.tools.image, "image"), getTool(ad.tools.video, "video")]}
          />
        )}
        {ad.scenes.length > 0 && (
          <div className="scene-strip" aria-label="Scene progress">
            {ad.scenes.map((s, i) => (
              <span
                key={i}
                title={`Scene ${i + 1}: image ${stateChip(s.imageState, !!s.image)}, clip ${stateChip(s.clipState, !!s.clip)}`}
                className={`pip ${s.imageState === "approved" ? (s.clipState === "approved" || !clipsNeeded ? "ok" : "half") : s.imageState === "rejected" ? "bad" : ""}`}
              >
                {i + 1}
              </span>
            ))}
          </div>
        )}
      </section>

      <TaskBox
        task={ad.task}
        label={ad.task?.kind === "ad-script" ? "script" : ad.task?.kind === "ad-plan" ? "scene plan" : "scene rework"}
        via={textTool.link ? { label: textTool.label, link: textTool.link } : undefined}
        onChange={() => reload()}
        onMessage={setMsg}
      />

      {step === "Script" && <ScriptStep ad={ad} setAd={setAd} run={run} onPlanned={() => setStep("Scenes & images")} />}

      {(step === "Scenes & images" || step === "Clips") &&
        (ad.scenes.length === 0 ? (
          <section className="card">
            <p className="mut">Approve the script first. The scenes are planned from it.</p>
          </section>
        ) : (
          <div className="scenes">
            {ad.scenes.map((s, i) => (
              <SceneCard
                key={i}
                ad={ad}
                n={i}
                mode={step === "Clips" ? "clip" : "image"}
                paid={paid}
                busy={busy}
                setBusy={setBusy}
                run={run}
                patch={patchScene}
                fileOf={(id) => {
                  const f = library.rows.find((a) => a.id === id)?.file;
                  return f ? fileUrl(f) : "";
                }}
                reload={async () => {
                  await reload();
                  await library.reload();
                  setPaid(await api("/media/paid").catch(() => paid));
                }}
              />
            ))}
          </div>
        ))}

      {step === "Voice & video" && (
        <VideoStep
          ad={ad}
          library={library.rows}
          reloadLibrary={library.reload}
          paid={paid}
          run={run}
          setPaid={setPaid}
        />
      )}

      {step === "Post kit" && ad.extras && <PostKit ad={ad} run={run} />}
    </>
  );
}

// ---- Brief ----

/** Reference pictures and how to use them in the picked apps, so the character stays the same. */
function CastTip({
  name,
  refs,
  fileOf,
  tips,
}: {
  name: string;
  refs: number[];
  fileOf: (id: number) => string | undefined;
  tips: Tool[];
}) {
  return (
    <div className="notice cast-tip">
      <b>Same {name} in every scene.</b>
      {refs.length > 0 && (
        <span className="ref-row">
          {refs.slice(0, 4).map((id) => (fileOf(id) ? <img key={id} src={fileUrl(fileOf(id)!)} alt="" /> : null))}
        </span>
      )}
      {tips
        .filter((t) => t.refTip)
        .map((t) => (
          <small key={t.id}>
            {t.label}: {t.refTip}
          </small>
        ))}
    </div>
  );
}

function BriefForm({ brief, onChange }: { brief: AdBrief; onChange: (b: AdBrief) => void }) {
  const set = (k: keyof AdBrief, v: string | number) => onChange({ ...brief, [k]: v });
  return (
    <div className="form-grid">
      <label className="span2">
        Product or brand *
        <input
          value={brief.product}
          onChange={(e) => set("product", e.target.value)}
          placeholder="e.g. ChaiCup masala tea"
        />
      </label>
      <label className="span2">
        Ad idea *
        <textarea
          rows={3}
          value={brief.idea}
          onChange={(e) => set("idea", e.target.value)}
          placeholder="What happens in the ad, the feeling, the twist…"
        />
      </label>
      <label>
        Offer
        <input value={brief.offer} onChange={(e) => set("offer", e.target.value)} placeholder="20% off this week" />
      </label>
      <label>
        Call to action
        <input value={brief.cta} onChange={(e) => set("cta", e.target.value)} placeholder="Order on the website" />
      </label>
      <label>
        Audience
        <input value={brief.audience} onChange={(e) => set("audience", e.target.value)} placeholder="students, 18–25" />
      </label>
      <label>
        Visual style
        <input
          value={brief.style}
          onChange={(e) => set("style", e.target.value)}
          placeholder="cinematic, warm, realistic"
        />
      </label>
      <label>
        Length
        <select value={brief.seconds} onChange={(e) => set("seconds", Number(e.target.value))}>
          {[15, 30, 45, 60].map((s) => (
            <option key={s} value={s}>
              {s} seconds
            </option>
          ))}
        </select>
      </label>
      <label>
        Format
        <select value={brief.format} onChange={(e) => set("format", e.target.value)}>
          <option value="9:16">9:16 vertical (Reels, Shorts)</option>
          <option value="16:9">16:9 horizontal (YouTube)</option>
          <option value="1:1">1:1 square (feed)</option>
        </select>
      </label>
      <label>
        Voice-over language
        <select value={brief.language} onChange={(e) => set("language", e.target.value)}>
          <option>English</option>
          <option>Hindi</option>
          <option>Hinglish</option>
        </select>
      </label>
      <label>
        Tone
        <input value={brief.tone} onChange={(e) => set("tone", e.target.value)} placeholder="funny, premium, urgent…" />
      </label>
    </div>
  );
}

// ---- Step 1: script ----

type Run = (f: () => Promise<unknown>, done?: string) => Promise<void>;

function ScriptStep({
  ad,
  setAd,
  run,
  onPlanned,
}: {
  ad: AdProject;
  setAd: (a: AdProject) => void;
  run: Run;
  onPlanned: () => void;
}) {
  const [lines, setLines] = useState("");
  const [style, setStyle] = useState<Style>(ad.style);
  const [note, setNote] = useState("");
  useEffect(() => {
    setLines(ad.script?.lines.join("\n") ?? "");
    setStyle(ad.style);
  }, [ad.script, ad.style]);

  if (!ad.script)
    return (
      <section className="card">
        <p className="mut">The script appears here once the AI has written it.</p>
      </section>
    );
  const words = lines.split(/\s+/).filter(Boolean).length;
  const estimate = Math.round(words / 2.3);

  return (
    <div className="grid">
      <section className="card">
        <div className="row">
          <h2 className="grow">Script</h2>
          <span
            className={`chip plain ${Math.abs(estimate - ad.brief.seconds) > ad.brief.seconds * 0.25 ? "warn" : "ok"}`}
          >
            ≈ {estimate}s of {ad.brief.seconds}s
          </span>
        </div>
        {ad.script.why && <p className="mut">Why this hook: {ad.script.why}</p>}
        <label>
          Voice-over, one line per row (first = hook, last = call to action)
          <textarea
            rows={Math.max(6, lines.split("\n").length + 1)}
            value={lines}
            onChange={(e) => setLines(e.target.value)}
          />
        </label>
        <div className="row">
          <button
            className="main"
            disabled={!lines.trim()}
            onClick={() =>
              run(
                async () => {
                  setAd(
                    await api<AdProject>(`/ads/${ad.id}/script/approve`, "POST", { lines: lines.split("\n"), style }),
                  );
                  onPlanned();
                },
                ad.scriptApproved ? "Saved. Scenes are being planned again." : "Approved. Planning the scenes next.",
              )
            }
          >
            {ad.scriptApproved ? "Save and re-plan scenes" : "Approve and plan scenes"}
          </button>
        </div>
        <div className="row">
          <input
            className="grow"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What should change? e.g. funnier hook, shorter"
          />
          <button
            disabled={!note.trim()}
            onClick={() =>
              run(async () => {
                setAd(await api<AdProject>(`/ads/${ad.id}/script/rework`, "POST", { note }));
                setNote("");
              }, "Asked for a new version.")
            }
          >
            Rework
          </button>
        </div>
      </section>
      <section className="card">
        <h2>Style guide</h2>
        <p className="mut">Repeated in every image and video prompt so scenes look like one ad.</p>
        {(["look", "palette", "character", "product"] as (keyof Style)[]).map((k) => (
          <label key={k}>
            {k[0].toUpperCase() + k.slice(1)}
            <textarea rows={2} value={style[k]} onChange={(e) => setStyle({ ...style, [k]: e.target.value })} />
          </label>
        ))}
        <div className="row">
          <button
            onClick={() =>
              run(async () => setAd(await api<AdProject>(`/ads/${ad.id}`, "PATCH", { style })), "Style guide saved.")
            }
          >
            Save style guide
          </button>
        </div>
      </section>
    </div>
  );
}

// ---- Steps 2 and 3: one scene ----

function PromptBox({ tool, text, onCopy }: { tool: Tool; text: string; onCopy: () => void }) {
  return (
    <div className="prompt-box">
      <div className="row">
        <b className="grow">Prompt for {tool.label}</b>
        <button className="sm" onClick={onCopy}>
          Copy
        </button>
        {tool.link && (
          <a className="btn sm" href={tool.link} target="_blank" rel="noreferrer noopener">
            Open ↗
          </a>
        )}
      </div>
      <pre>{text}</pre>
    </div>
  );
}

function SceneCard({
  ad,
  n,
  mode,
  paid,
  busy,
  setBusy,
  run,
  patch,
  fileOf,
  reload,
}: {
  ad: AdProject;
  n: number;
  mode: "image" | "clip";
  paid: PaidMediaStatus | null;
  busy: string;
  setBusy: (b: string) => void;
  run: Run;
  patch: (n: number, body: SceneEdit, done?: string) => Promise<void>;
  fileOf: (assetId: number) => string;
  reload: () => Promise<void>;
}) {
  const s = ad.scenes[n];
  const [note, setNote] = useState(s.note);
  const [clips, setClips] = useState<ClipJob[]>([]);
  const ctx = { shot: s.shot, style: ad.style, format: ad.brief.format, seconds: s.seconds, n: n + 1 };
  const imgTool = getTool(ad.tools.image, "image");
  const vidTool = getTool(ad.tools.video, "video");
  const text = mode === "image" ? imagePrompt(imgTool.id, ctx) : videoPrompt(vidTool.id, ctx);

  // Paid clips in progress for this ad (shared list, filtered to this scene).
  const loadClips = () =>
    api<ClipJob[]>(`/ads/${ad.id}/clips`).then(
      (c) => setClips(c.filter((x) => x.scene === n)),
      () => {},
    );
  useEffect(() => {
    if (mode === "clip") loadClips();
  }, [mode, ad.id]);
  const making = clips.some((c) => c.status === "queued" || c.status === "running");
  useEffect(() => {
    if (!making) return;
    const t = setInterval(async () => {
      const c = await api<ClipJob[]>(`/ads/${ad.id}/clips`).catch(() => null);
      const mine = c?.filter((x) => x.scene === n) ?? [];
      setClips(mine);
      if (!mine.some((x) => x.status === "queued" || x.status === "running")) reload();
    }, 5000);
    return () => clearInterval(t);
  }, [making]);
  const lastFail = clips.find((c) => c.status === "failed");

  const upload = (file?: File) =>
    file &&
    run(
      async () => {
        const id = await uploadAsset(file, {
          name: `Ad ${ad.id} scene ${n + 1} ${mode}`,
          source: `uploaded (${mode === "image" ? imgTool.label : vidTool.label})`,
          licence: "generated (check the tool's terms)",
        });
        await patch(n, mode === "image" ? { image: id } : { clip: id });
        await reload();
      },
      `${mode === "image" ? "Image" : "Clip"} added. Approve it or rework the prompt.`,
    );

  const paidImage = () => {
    const service = imgTool.inApp === "openai-image" ? "openai" : "gemini";
    const m = service === "openai" ? paid?.openaiImage : paid?.image;
    if (!m) return;
    if (
      !confirm(
        `This generates 1 image with a PAID service (${m.service}).\nUsed this month: ${m.monthImages}${m.monthLimit ? ` of your ${m.monthLimit} limit` : ""}.\n\nContinue?`,
      )
    )
      return;
    setBusy(`img-${n}`);
    run(
      async () => {
        await api(`/ads/${ad.id}/scenes/${n}/image`, "POST", { confirmPaid: true, service });
        await reload();
      },
      `Scene ${n + 1} image made (paid). Review it.`,
    ).finally(() => setBusy(""));
  };

  const paidClip = () => {
    const k = paid?.kling;
    if (!k) return;
    if (
      !confirm(
        `This makes 1 clip with PAID Kling credits (${s.seconds > 5 ? 10 : 5} seconds).\nUsed this month: ${k.monthClips}${k.monthLimit ? ` of your ${k.monthLimit} limit` : ""}.\n\nContinue?`,
      )
    )
      return;
    setBusy(`clip-${n}`);
    run(async () => {
      await api(`/ads/${ad.id}/scenes/${n}/clip`, "POST", { confirmPaid: true });
      await loadClips();
    }, "Sent to Kling. The clip appears here in a few minutes.").finally(() => setBusy(""));
  };

  const assetId = mode === "image" ? s.image : s.clip;
  const state = mode === "image" ? s.imageState : s.clipState;
  const stateKey = mode === "image" ? "imageState" : "clipState";
  const paidStatus =
    mode === "image"
      ? imgTool.inApp === "openai-image"
        ? paid?.openaiImage
        : imgTool.inApp === "gemini-image"
          ? paid?.image
          : undefined
      : vidTool.inApp === "kling"
        ? paid?.kling
        : undefined;

  return (
    <section className={`card scene-card ${state}`}>
      <div className="row">
        <h3 className="grow">
          Scene {n + 1} <span className="mut">· {s.seconds}s</span>
        </h3>
        <span className={`chip ${state === "approved" ? "ok" : state === "rejected" ? "bad" : ""}`}>
          {stateChip(state, !!assetId)}
        </span>
      </div>
      <p className="narr">“{s.narration}”</p>
      {s.onScreen && <p className="mut">On screen: {s.onScreen}</p>}

      <div className="scene-body">
        <div className="media">
          {assetId ? (
            mode === "image" ? (
              <img
                src={fileOf(assetId)}
                alt={`Scene ${n + 1}`}
                className={`fmt-${ad.brief.format.replace(":", "x")}`}
              />
            ) : (
              <video src={fileOf(assetId)} controls muted className={`fmt-${ad.brief.format.replace(":", "x")}`} />
            )
          ) : mode === "clip" && vidTool.id === "motion" ? (
            <p className="mut">Free mode: the approved image gets a slow zoom. Nothing to make here.</p>
          ) : (
            <div className={`ph fmt-${ad.brief.format.replace(":", "x")}`}>
              {mode === "clip" && !s.image ? "Approve an image first" : "No " + mode + " yet"}
            </div>
          )}
          {!(mode === "clip" && vidTool.id === "motion") && (
            <div className="row wrap">
              <label className="btn sm file">
                Upload {mode}
                <input
                  type="file"
                  accept={mode === "image" ? "image/png,image/jpeg,image/webp" : "video/mp4,video/webm"}
                  onChange={(e) => upload(e.target.files?.[0])}
                />
              </label>
              {paidStatus?.ready && (
                <button
                  className="sm"
                  disabled={!!busy || making || (mode === "clip" && !s.image)}
                  onClick={mode === "image" ? paidImage : paidClip}
                >
                  {busy === `${mode === "image" ? "img" : "clip"}-${n}` ? "Working…" : `Generate (paid)`}
                </button>
              )}
              {assetId && (
                <>
                  <button
                    className="sm ok"
                    disabled={state === "approved"}
                    onClick={() => patch(n, { [stateKey]: "approved" }, "Approved.")}
                  >
                    Approve
                  </button>
                  <button
                    className="sm danger"
                    disabled={state === "rejected"}
                    onClick={() => patch(n, { [stateKey]: "rejected" } as Partial<AdScene>)}
                  >
                    Reject
                  </button>
                </>
              )}
            </div>
          )}
          {making && <p className="mut">Kling is making this clip… (checks every few seconds)</p>}
          {lastFail && !making && !s.clip && <p className="err">Kling: {lastFail.error}</p>}
          {paidStatus && !paidStatus.ready && n === 0 && (
            <small className="mut">In-app generation is locked for every scene: {paidStatus.reason}</small>
          )}
        </div>

        <div className="prompts">
          {!(mode === "clip" && vidTool.id === "motion") && (
            <PromptBox
              tool={mode === "image" ? imgTool : vidTool}
              text={text}
              onCopy={() => run(() => copyText(text), "Prompt copied.")}
            />
          )}
          <details>
            <summary>Edit the shot</summary>
            <div className="form-grid">
              {SHOT_FIELDS.map((f) => (
                <label key={f.key}>
                  {f.label}
                  <input
                    defaultValue={s.shot[f.key]}
                    onBlur={(e) => e.target.value !== s.shot[f.key] && patch(n, { shot: { [f.key]: e.target.value } })}
                  />
                </label>
              ))}
              <label>
                Seconds
                <input
                  type="number"
                  min={1}
                  max={60}
                  defaultValue={s.seconds}
                  onBlur={(e) => Number(e.target.value) !== s.seconds && patch(n, { seconds: Number(e.target.value) })}
                />
              </label>
              <label>
                On-screen text
                <input
                  defaultValue={s.onScreen}
                  onBlur={(e) => e.target.value !== s.onScreen && patch(n, { onScreen: e.target.value })}
                />
              </label>
            </div>
          </details>
          <div className="row">
            <input
              className="grow"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Not right? Say what to change (AI rewrites this shot)"
            />
            <button
              className="sm"
              disabled={!note.trim() || !!ad.task}
              onClick={() =>
                run(
                  async () => {
                    await api(`/ads/${ad.id}/scenes/${n}/rework`, "POST", { note });
                    setNote("");
                    await reload();
                  },
                  `Rework of scene ${n + 1} requested.`,
                )
              }
            >
              Rework
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---- Step 4: voice, music, MP4 ----

function VideoStep({
  ad,
  library,
  reloadLibrary,
  paid,
  run,
  setPaid,
}: {
  ad: AdProject;
  library: LibraryAsset[];
  reloadLibrary: () => Promise<void>;
  paid: PaidMediaStatus | null;
  run: Run;
  setPaid: (p: PaidMediaStatus) => void;
}) {
  const [scriptId, setScriptId] = useState<number | null>(ad.scriptId);
  const [status, setStatus] = useState<MediaStatus | null>(null);
  const [voice, setVoice] = useState("");
  const [voiceId, setVoiceId] = useState<number | null>(null);
  const [musicId, setMusicId] = useState<number | null>(null);
  const [captions, setCaptions] = useState(true);
  const [renders, setRenders] = useState<Render[]>([]);
  const [busy, setBusy] = useState(false);
  const voiceTool = getTool(ad.tools.voice, "voice");
  const musicTool = getTool(ad.tools.music, "music");
  const audios = library.filter((a) => a.kind === "audio");
  const voText = voicePrompt(
    voiceTool.id,
    ad.scenes.map((s) => s.narration),
    ad.brief.tone,
  );

  const sync = async (extra: object = {}) => {
    const { scriptId: id } = await api<{ scriptId: number }>(`/ads/${ad.id}/video`, "POST", extra);
    setScriptId(id);
    return id;
  };

  useEffect(() => {
    api<MediaStatus>("/media/status").then(
      (s) => {
        setStatus(s);
        setVoice(s.voices[0]?.name ?? "");
      },
      () => {},
    );
    run(async () => {
      const id = await sync();
      const sc = await api<{ voiceAssetId: number | null; musicAssetId: number | null }>(`/scripts/${id}`);
      setVoiceId(sc.voiceAssetId);
      setMusicId(sc.musicAssetId);
      setRenders(await api(`/scripts/${id}/renders`));
    });
  }, [ad.id]);

  const rendering = renders.some((r) => r.status === "queued" || r.status === "running");
  useEffect(() => {
    if (!rendering || !scriptId) return;
    const t = setInterval(async () => {
      const r = await api<Render[]>(`/scripts/${scriptId}/renders`).catch(() => null);
      if (r) setRenders(r);
    }, 2500);
    return () => clearInterval(t);
  }, [rendering, scriptId]);

  const setVoiceAsset = (id: number | null) =>
    run(async () => {
      await sync({ voiceAssetId: id });
      setVoiceId(id);
    });
  const setMusicAsset = (id: number | null) =>
    run(async () => {
      await sync({ musicAssetId: id });
      setMusicId(id);
    });

  const windowsVoice = () => {
    setBusy(true);
    run(async () => {
      const id = await sync();
      const { assetId } = await api(`/scripts/${id}/voice`, "POST", { voice, rate: 0 });
      setVoiceId(assetId);
      await reloadLibrary();
    }, "Voice-over made with the Windows voice.").finally(() => setBusy(false));
  };
  const elevenVoice = () => {
    const v = paid?.voice;
    if (!v) return;
    if (
      !confirm(
        `This uses PAID ElevenLabs credits: about ${voText.length} characters.\nUsed this month: ${v.monthChars}${v.monthLimit ? ` of your ${v.monthLimit} limit` : ""}.\n\nContinue?`,
      )
    )
      return;
    setBusy(true);
    run(async () => {
      const id = await sync();
      const { assetId } = await api(`/scripts/${id}/voice/paid`, "POST", { confirmPaid: true });
      setVoiceId(assetId);
      await reloadLibrary();
      setPaid(await api("/media/paid"));
    }, "AI voice-over made (paid).").finally(() => setBusy(false));
  };
  const uploadAudio = (file: File | undefined, what: "voice" | "music") =>
    file &&
    run(
      async () => {
        const id = await uploadAsset(file, {
          name: `${what === "voice" ? "Voice" : "Music"} – ${ad.title.slice(0, 50)}`,
          source: `uploaded (${what === "voice" ? voiceTool.label : musicTool.label})`,
          licence: what === "voice" ? "own" : "check the music licence",
        });
        await reloadLibrary();
        if (what === "voice") await setVoiceAsset(id);
        else await setMusicAsset(id);
      },
      `${what === "voice" ? "Voice-over" : "Music"} added.`,
    );

  const render = () =>
    run(async () => {
      const id = await sync();
      await api(`/scripts/${id}/render`, "POST", { captions, musicVolume: 0.15 });
      setRenders(await api(`/scripts/${id}/renders`));
    }, "Making the video. It takes a minute or two.");

  const unready = ad.scenes.filter((s) => s.imageState !== "approved" && s.clipState !== "approved").length;

  return (
    <div className="grid">
      <section className="card">
        <h2>Voice-over · {voiceTool.label}</h2>
        {voiceId ? (
          <div className="row wrap">
            <audio controls src={fileUrl(library.find((a) => a.id === voiceId)?.file ?? "")} />
            <button className="sm" onClick={() => setVoiceAsset(null)}>
              Remove
            </button>
          </div>
        ) : (
          <p className="mut">No voice yet: the video will have captions only.</p>
        )}
        {voiceTool.id === "windows" && status && (
          <div className="row wrap">
            <select value={voice} onChange={(e) => setVoice(e.target.value)}>
              {status.voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.culture})
                </option>
              ))}
            </select>
            <button className="main" disabled={busy || !voice} onClick={windowsVoice}>
              {busy ? "Working…" : "Make voice-over (free)"}
            </button>
          </div>
        )}
        {voiceTool.id === "elevenlabs" &&
          (paid?.voice.ready ? (
            <button className="main" disabled={busy} onClick={elevenVoice}>
              {busy ? "Working…" : "Make voice-over with ElevenLabs (paid)"}
            </button>
          ) : (
            <small className="mut">
              In-app ElevenLabs is locked: {paid?.voice.reason}. Copy the text below instead.
            </small>
          ))}
        <VoiceService
          scriptId={() => sync()}
          chars={ad.scenes.reduce((n, sc) => n + sc.narration.length, 0)}
          onDone={async (id) => {
            setVoiceId(id);
            await reloadLibrary();
          }}
          onMessage={(m) => run(async () => {}, m)}
        />
        {voiceTool.id !== "windows" && (
          <PromptBox
            tool={voiceTool}
            text={voText}
            onCopy={() => run(() => copyText(voText), "Voice-over text copied.")}
          />
        )}
        <div className="row wrap">
          <label className="btn sm file">
            Upload voice-over
            <input type="file" accept="audio/*" onChange={(e) => uploadAudio(e.target.files?.[0], "voice")} />
          </label>
          <select value={voiceId ?? ""} onChange={(e) => setVoiceAsset(e.target.value ? Number(e.target.value) : null)}>
            <option value="">…or pick from the Library</option>
            {audios.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name || `#${a.id}`}
              </option>
            ))}
          </select>
        </div>

        <h2>Music · {musicTool.label}</h2>
        {musicTool.id !== "no-music" && musicTool.id !== "library" && ad.extras?.music && (
          <PromptBox
            tool={musicTool}
            text={ad.extras.music}
            onCopy={() => run(() => copyText(ad.extras!.music), "Music prompt copied.")}
          />
        )}
        {musicTool.id !== "no-music" && (
          <div className="row wrap">
            <select
              value={musicId ?? ""}
              onChange={(e) => setMusicAsset(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">No music</option>
              {audios.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name || `#${a.id}`}
                </option>
              ))}
            </select>
            <label className="btn sm file">
              Upload music
              <input type="file" accept="audio/*" onChange={(e) => uploadAudio(e.target.files?.[0], "music")} />
            </label>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Final video</h2>
        {unready > 0 && (
          <p className="mut">
            {unready} scene{unready > 1 ? "s have" : " has"} no approved image or clip yet: they show a plain
            background.
          </p>
        )}
        <label className="check">
          <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} /> Burn in captions
        </label>
        <div className="row wrap">
          <button className="main" disabled={rendering} onClick={render}>
            {rendering ? "Making the video…" : "Make the MP4 (free, on this computer)"}
          </button>
          {scriptId && (
            <button
              className="sm"
              onClick={() => {
                sessionStorage.setItem("openScript", String(scriptId));
                location.hash = "#/videos";
              }}
            >
              Fine-tune in Videos
            </button>
          )}
        </div>
        {renders.map((r) => (
          <div key={r.id} className="render">
            {r.status === "done" && r.file ? (
              <>
                <video controls src={fileUrl(r.file!)} className={`fmt-${ad.brief.format.replace(":", "x")}`} />
                <div className="row">
                  <span className="mut grow">{r.seconds}s</span>
                  <a className="btn sm" href={fileUrl(r.file!)} download>
                    Download
                  </a>
                </div>
                {r.warnings && <small className="mut">{r.warnings}</small>}
              </>
            ) : r.status === "failed" ? (
              <p className="err">✕ {r.error}</p>
            ) : (
              <p className="mut">⏳ {r.status}…</p>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}

// ---- Step 5: post kit ----

function PostKit({ ad, run }: { ad: AdProject; run: Run }) {
  const e = ad.extras!;
  const copy = (t: string, what: string) => run(() => copyText(t), `${what} copied.`);
  const tags = e.hashtags.map((h) => `#${h}`).join(" ");
  const thumb = imagePrompt(ad.tools.image, {
    shot: {
      subject: e.thumbnail,
      action: "",
      setting: "",
      camera: "",
      lighting: "",
      mood: "",
      motion: "",
      negative: "",
    },
    style: ad.style,
    format: ad.brief.format,
    seconds: 0,
    n: 0,
  });
  return (
    <div className="grid">
      <section className="card">
        <h2>Captions</h2>
        {Object.entries(e.captions)
          .filter(([, c]) => c)
          .map(([p, c]) => (
            <div key={p} className="prompt-box">
              <div className="row">
                <b className="grow">{p[0].toUpperCase() + p.slice(1)}</b>
                <button className="sm" onClick={() => copy(`${c}\n\n${tags}`, "Caption")}>
                  Copy with hashtags
                </button>
              </div>
              <pre>{c}</pre>
            </div>
          ))}
        <div className="prompt-box">
          <div className="row">
            <b className="grow">Hashtags</b>
            <button className="sm" onClick={() => copy(tags, "Hashtags")}>
              Copy
            </button>
          </div>
          <pre>{tags}</pre>
        </div>
      </section>
      <section className="card">
        <h2>Ad copy</h2>
        {e.adCopy.map((a, i) => (
          <div key={i} className="prompt-box">
            <div className="row">
              <b className="grow">{a.headline}</b>
              <button className="sm" onClick={() => copy(`${a.headline}\n${a.primary}`, "Ad copy")}>
                Copy
              </button>
            </div>
            <pre>{a.primary}</pre>
          </div>
        ))}
        <PromptBox
          tool={getTool(ad.tools.image, "image")}
          text={thumb}
          onCopy={() => copy(thumb, "Thumbnail prompt")}
        />
        <p className="mut">The cover/thumbnail prompt above uses your image tool's format.</p>
      </section>
    </div>
  );
}
