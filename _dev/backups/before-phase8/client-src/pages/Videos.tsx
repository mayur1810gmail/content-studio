import { Clapperboard } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DraftListItem, MediaStatus, PaidMediaStatus, Render, Scene, Script } from "../../../shared/types.ts";
import { api, copyText, fileUrl, uploadAsset, useList } from "../lib/api.ts";
import { VoiceService } from "../components/VoiceService.tsx";
import type { LibraryAsset } from "./Library.tsx";
import { Toast } from "../components/Toast.tsx";

type Project = Omit<Script, "scenes"> & { scenes: Scene[] };

const splitScenes = (text: string): Scene[] =>
  text
    .split(/\n\s*\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((narration) => ({ narration, visual: "" }));

/**
 * Video maker: scenes with images, a voice-over, optional music, then an MP4
 * assembled on this computer with ffmpeg (free). Scripts from the agent
 * team's director arrive here with a visual prompt per scene.
 */
export default function Videos() {
  const scripts = useList<Script>("/scripts");
  const library = useList<LibraryAsset>("/assets");
  const [shorts, setShorts] = useState<DraftListItem[]>([]);
  const [status, setStatus] = useState<MediaStatus | null>(null);
  const [p, setP] = useState<Project | null>(null);
  const [dirty, setDirty] = useState(false);
  const [renders, setRenders] = useState<Render[]>([]);
  const [voice, setVoice] = useState("");
  const [rate, setRate] = useState(0);
  const [captions, setCaptions] = useState(true);
  const [musicVolume, setMusicVolume] = useState(0.15);
  const [newText, setNewText] = useState("");
  const [rec, setRec] = useState(false);
  const [msg, setMsg] = useState("");
  const [paid, setPaid] = useState<PaidMediaStatus | null>(null);
  const [busy, setBusy] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);

  const images = library.rows.filter((a) => a.kind === "image");
  const audios = library.rows.filter((a) => a.kind === "audio");
  const assetById = (id: number | null | undefined) => library.rows.find((a) => a.id === id);

  useEffect(() => {
    api<MediaStatus>("/media/status").then(
      (s) => {
        setStatus(s);
        setVoice(s.voices[0]?.name ?? "");
      },
      (e) => setMsg(e.message),
    );
    api<PaidMediaStatus>("/media/paid").then(setPaid, () => {});
    // Opened from the Ad maker ("Fine-tune in Videos").
    const wanted = Number(sessionStorage.getItem("openScript"));
    if (wanted) {
      sessionStorage.removeItem("openScript");
      open(wanted);
    }
    api<DraftListItem[]>("/drafts").then(
      (d) => setShorts(d.filter((x) => x.platform === "YouTube Short")),
      () => {},
    );
  }, []);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const open = (id: number) =>
    run(async () => {
      setP(await api<Project>(`/scripts/${id}`));
      setRenders(await api(`/scripts/${id}/renders`));
      setDirty(false);
    });

  const change = (next: Partial<Project>) => {
    setP((cur) => (cur ? { ...cur, ...next } : cur));
    setDirty(true);
  };
  const changeScene = (i: number, next: Partial<Scene>) =>
    p && change({ scenes: p.scenes.map((s, k) => (k === i ? { ...s, ...next } : s)) });
  const moveScene = (i: number, by: number) => {
    if (!p || i + by < 0 || i + by >= p.scenes.length) return;
    const list = [...p.scenes];
    [list[i], list[i + by]] = [list[i + by], list[i]];
    change({ scenes: list });
  };

  const save = async () => {
    if (!p) return;
    await api(`/scripts/${p.id}`, "PUT", {
      title: p.title,
      look: p.look,
      scenes: p.scenes,
      voiceAssetId: p.voiceAssetId,
      musicAssetId: p.musicAssetId,
    });
    setDirty(false);
    await scripts.reload();
  };

  const create = (title: string, text: string, ideaId?: number) =>
    run(async () => {
      const scenes = splitScenes(text);
      if (!scenes.length) throw new Error("Write the narration first (blank line between scenes).");
      const { id } = await api("/scripts", "POST", { title: title || "Untitled video", script: text, ideaId });
      await api(`/scripts/${id}`, "PUT", { scenes });
      await scripts.reload();
      setNewText("");
      await open(id);
    }, "Video script created.");

  const uploadImage = (i: number, file?: File) =>
    file &&
    p &&
    run(async () => {
      const id = await uploadAsset(file, { name: file.name, ideaId: p.ideaId, licence: "own", source: "uploaded" });
      await library.reload();
      changeScene(i, { image: id });
    }, "Image added. If it isn't yours, correct its licence in Library.");

  const windowsVoice = () =>
    run(async () => {
      await save();
      const { assetId } = await api(`/scripts/${p!.id}/voice`, "POST", { voice, rate });
      await library.reload();
      setP((cur) => (cur ? { ...cur, voiceAssetId: assetId } : cur));
    }, "Voice-over made.");

  /**
   * Paid AI voice / image. Only shown when ALLOW_PAID_MEDIA=yes, and each
   * call asks first: the server refuses without confirmPaid.
   */
  const paidVoice = () => {
    if (!p || !paid) return;
    const chars = p.scenes.reduce((n, s) => n + s.narration.length + 2, 0);
    const v = paid.voice;
    if (
      !confirm(
        `This uses PAID ElevenLabs credits: about ${chars} characters.\nUsed this month: ${v.monthChars}${v.monthLimit ? ` of your ${v.monthLimit} limit` : ""}.\n\nContinue?`,
      )
    )
      return;
    setBusy("voice");
    run(async () => {
      await save();
      const { assetId } = await api(`/scripts/${p.id}/voice/paid`, "POST", { confirmPaid: true });
      await library.reload();
      setP((cur) => (cur ? { ...cur, voiceAssetId: assetId } : cur));
      setPaid(await api("/media/paid"));
    }, "AI voice-over made (paid).").finally(() => setBusy(""));
  };

  const paidImage = (i: number) => {
    if (!p || !paid) return;
    const m = paid.image;
    if (
      !confirm(
        `This generates 1 image with a PAID service (${m.service}).\nUsed this month: ${m.monthImages}${m.monthLimit ? ` of your ${m.monthLimit} limit` : ""}.\n\nContinue?`,
      )
    )
      return;
    setBusy(`image-${i}`);
    run(
      async () => {
        await save();
        await api(`/scripts/${p.id}/scenes/${i}/image`, "POST", { confirmPaid: true });
        await library.reload();
        setP(await api<Project>(`/scripts/${p.id}`));
        setDirty(false);
        setPaid(await api("/media/paid"));
      },
      `Image for scene ${i + 1} made (paid). Check it, and regenerate or upload your own if needed.`,
    ).finally(() => setBusy(""));
  };

  const record = async () => {
    if (rec) return recorder.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(false);
        run(async () => {
          const blob = new Blob(chunks, { type: r.mimeType.split(";")[0] || "audio/webm" });
          const id = await uploadAsset(blob, {
            name: `My voice – ${p!.title.slice(0, 50)}`,
            ideaId: p!.ideaId,
            source: "own recording",
            licence: "own",
          });
          await library.reload();
          change({ voiceAssetId: id });
        }, "Recording set as the voice-over. Press Save.");
      };
      recorder.current = r;
      r.start();
      setRec(true);
      setMsg("Recording… read the scenes in order, then press Stop.");
    } catch {
      setMsg("Allow microphone access in the browser.");
    }
  };

  const render = () =>
    run(async () => {
      await save();
      await api(`/scripts/${p!.id}/render`, "POST", { captions, musicVolume });
      setRenders(await api(`/scripts/${p!.id}/renders`));
    }, "Making the video… usually under a minute.");

  // Follow a render in progress.
  const rendering = renders.some((r) => r.status === "queued" || r.status === "running");
  useEffect(() => {
    if (!rendering || !p) return;
    const t = setInterval(async () => {
      const list = await api<Render[]>(`/scripts/${p.id}/renders`).catch(() => null);
      if (!list) return;
      setRenders(list);
      if (!list.some((r) => r.status === "queued" || r.status === "running")) {
        library.reload();
        setMsg(list[0]?.status === "done" ? "Video ready." : `Video failed: ${list[0]?.error}`);
      }
    }, 2500);
    return () => clearInterval(t);
  }, [rendering, p?.id]);

  const voiceAsset = assetById(p?.voiceAssetId);
  const totalSeconds = p?.scenes.reduce((n, s) => n + (s.seconds ?? 0), 0) ?? 0;

  return (
    <>
      {status && !status.ffmpeg && (
        <p className="err">
          ffmpeg is not installed, so videos can't be made yet. Install it (free): winget install Gyan.FFmpeg
        </p>
      )}
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="grid">
        <section>
          <h2>Video scripts · {scripts.rows.length}</h2>
          {scripts.rows.map((s) => (
            <div className="idea" key={s.id}>
              <button aria-pressed={p?.id === s.id} onClick={() => open(s.id)}>
                {s.ideaId ? "🎬 " : ""}
                {s.title}
              </button>
              <button
                className="del"
                onClick={() =>
                  confirm("Delete this video script? Files in the library stay.") &&
                  run(async () => {
                    await api(`/scripts/${s.id}`, "DELETE");
                    if (p?.id === s.id) setP(null);
                    await scripts.reload();
                  })
                }
              >
                Delete
              </button>
            </div>
          ))}
          <p className="mut">🎬 = linked to an idea (the agent team's director adds a visual prompt per scene).</p>
          <details>
            <summary>New video from text</summary>
            <textarea
              rows={6}
              placeholder="Narration only. Blank line between scenes."
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
            />
            <button className="main alt" onClick={() => create(newText.split("\n")[0].slice(0, 60), newText)}>
              Create
            </button>
            {shorts.map((d) => (
              <button className="main alt" key={d.id} onClick={() => create(d.idea.slice(0, 60), d.body, d.ideaId)}>
                From Short: {d.idea.slice(0, 40)}
              </button>
            ))}
          </details>
        </section>

        {p && (
          <section>
            <h2>Voice-over</h2>
            {voiceAsset ? (
              <>
                <audio controls src={fileUrl(voiceAsset.file)} />
                <span className="mut">
                  {voiceAsset.name} · {voiceAsset.source}
                </span>
                <button onClick={() => change({ voiceAssetId: null })}>Remove voice</button>
              </>
            ) : (
              <p className="mut">No voice yet: the video will have captions only.</p>
            )}
            <button className="main alt" onClick={record}>
              {rec ? "■ Stop recording" : "🎙 Record my voice"}
            </button>
            <label className="cap">
              Or pick audio from the library
              <select
                value={p.voiceAssetId ?? ""}
                onChange={(e) => change({ voiceAssetId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">None</option>
                {audios.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name ?? `#${a.id}`}
                  </option>
                ))}
              </select>
            </label>
            {status && status.voices.length > 0 && (
              <details>
                <summary>Computer voice (free, offline)</summary>
                <div className="row">
                  <select value={voice} onChange={(e) => setVoice(e.target.value)}>
                    {status.voices.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.culture})
                      </option>
                    ))}
                  </select>
                  <label className="cap">
                    Speed {rate}
                    <input
                      type="range"
                      min={-5}
                      max={5}
                      value={rate}
                      onChange={(e) => setRate(Number(e.target.value))}
                    />
                  </label>
                </div>
                {!status.hindiVoice && (
                  <p className="mut">
                    No Hindi voice is installed, so Hindi scripts need your own recording (or add Hindi speech in
                    Windows Settings → Time & language → Speech).
                  </p>
                )}
                <button onClick={windowsVoice}>Make voice-over</button>
              </details>
            )}
            {paid?.voice.ready ? (
              <button disabled={busy === "voice"} onClick={paidVoice}>
                {busy === "voice" ? "Making AI voice…" : `AI voice (paid · ${paid.voice.service}, reads Hindi)`}
              </button>
            ) : (
              <p className="mut">Paid AI voice and images are off{paid?.allowed ? `: ${paid.voice.reason}` : ""}.</p>
            )}
            <VoiceService
              scriptId={async () => {
                await save();
                return p.id;
              }}
              chars={p.scenes.reduce((n, s) => n + s.narration.length + 2, 0)}
              onDone={async (assetId) => {
                await library.reload();
                setP((cur) => (cur ? { ...cur, voiceAssetId: assetId } : cur));
              }}
              onMessage={(m) => run(async () => {}, m)}
            />
            <h2>Music (optional)</h2>
            <div className="row">
              <select
                aria-label="Music"
                value={p.musicAssetId ?? ""}
                onChange={(e) => change({ musicAssetId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">None</option>
                {audios.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name ?? `#${a.id}`}
                    {a.licence ? "" : " (no licence!)"}
                  </option>
                ))}
              </select>
              <label className="cap">
                Volume {Math.round(musicVolume * 100)}%
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.05}
                  value={musicVolume}
                  onChange={(e) => setMusicVolume(Number(e.target.value))}
                />
              </label>
            </div>
            <p className="mut">Only use music you're allowed to (your own, CC0 or licensed). Upload it in Library.</p>
          </section>
        )}

        {p && (
          <section>
            <h2>Make the video</h2>
            <label className="check">
              <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} /> Burn captions
              into the video
            </label>
            <div className="row">
              <button className="main" disabled={rendering || !status?.ffmpeg} onClick={render}>
                {rendering ? "Making…" : "Make video (MP4)"}
              </button>
              <a className="button" href={`/api/scripts/${p.id}/captions.srt`}>
                Captions .srt
              </a>
            </div>
            {renders.map((r) => (
              <div className="item" key={r.id}>
                <span className="mut">
                  #{r.id} · {r.status}
                  {r.seconds ? ` · ${r.seconds}s` : ""} · {r.created} UTC
                </span>
                {r.file && <video controls preload="metadata" src={fileUrl(r.file)} className="render" />}
                {r.file && (
                  <a className="button" href={fileUrl(r.file)} download={`${p.title}.mp4`}>
                    Download MP4
                  </a>
                )}
                {r.warnings && <span className="err">{r.warnings}</span>}
                {r.error && <span className="err">{r.error}</span>}
              </div>
            ))}
          </section>
        )}
      </div>

      {p && (
        <section>
          <div className="row">
            <label className="cap">
              Title
              <input value={p.title} onChange={(e) => change({ title: e.target.value })} />
            </label>
            <label className="cap">
              Visual style (added to every image prompt)
              <input value={p.look ?? ""} onChange={(e) => change({ look: e.target.value })} />
            </label>
            <button className="main" disabled={!dirty} onClick={() => run(save, "Saved.")}>
              {dirty ? "Save" : "Saved"}
            </button>
          </div>
          <h2>
            Scenes · {p.scenes.length}
            {totalSeconds ? ` · about ${totalSeconds}s` : ""}
          </h2>
          <div className="scenes">
            {p.scenes.map((s, i) => {
              const img = assetById(s.image);
              const prompt = `${p.look ? p.look + ". " : ""}${s.visual || s.narration}. Vertical 9:16, no text or captions.`;
              return (
                <article key={i} className="scene">
                  <div className="thumb">
                    {img ? (
                      <img src={fileUrl(img.file)} alt="" />
                    ) : (
                      <span className="mut">No image: dark background</span>
                    )}
                  </div>
                  <div className="scene-body">
                    <b>Scene {i + 1}</b>
                    <textarea
                      aria-label="Narration"
                      value={s.narration}
                      onChange={(e) => changeScene(i, { narration: e.target.value })}
                    />
                    <label className="cap">
                      Visual prompt
                      <input value={s.visual} onChange={(e) => changeScene(i, { visual: e.target.value })} />
                    </label>
                    <div className="row">
                      <button
                        onClick={() =>
                          run(() => copyText(prompt), "Image prompt copied. Make it in any image tool, then upload.")
                        }
                      >
                        Copy image prompt
                      </button>
                      {paid?.image.ready && (
                        <button disabled={busy === `image-${i}`} onClick={() => paidImage(i)}>
                          {busy === `image-${i}` ? "Generating…" : "Generate image (paid)"}
                        </button>
                      )}
                      <label className="button">
                        Upload image
                        <input
                          type="file"
                          hidden
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => {
                            uploadImage(i, e.target.files?.[0]);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <select
                        aria-label="Image from library"
                        value={s.image ?? ""}
                        onChange={(e) => changeScene(i, { image: e.target.value ? Number(e.target.value) : null })}
                      >
                        <option value="">No image</option>
                        {images.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name ?? `#${a.id}`}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        aria-label="Seconds"
                        placeholder="sec"
                        className="sec"
                        value={s.seconds ?? ""}
                        onChange={(e) =>
                          changeScene(i, { seconds: e.target.value ? Number(e.target.value) : undefined })
                        }
                      />
                      <button onClick={() => moveScene(i, -1)} aria-label="Move up">
                        ↑
                      </button>
                      <button onClick={() => moveScene(i, 1)} aria-label="Move down">
                        ↓
                      </button>
                      <button
                        onClick={() => p.scenes.length > 1 && change({ scenes: p.scenes.filter((_, k) => k !== i) })}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <button onClick={() => change({ scenes: [...p.scenes, { narration: "New scene.", visual: "" }] })}>
            + Add scene
          </button>
          <p className="mut">
            With a voice-over, scene lengths follow the audio automatically. Seconds are only used without one.
          </p>
        </section>
      )}
      {!p && (
        <div className="empty">
          <Clapperboard size={28} aria-hidden="true" />
          <p>Choose a video script above, or start one from text or a YouTube Short draft.</p>
        </div>
      )}
    </>
  );
}
