import { useEffect, useRef, useState } from "react";
import type { DraftListItem } from "../../../shared/types.ts";
import { api } from "../lib/api.ts";

type Saved = { id: number; title: string; script: string; look: string | null };
const stamp = (s: number) => new Date(s * 1000).toISOString().slice(11, 19) + ",000";
function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function Videos() {
  const [saved, setSaved] = useState<Saved[]>([]);
  const [shorts, setShorts] = useState<DraftListItem[]>([]);
  const [title, setTitle] = useState("");
  const [script, setScript] = useState("");
  const [look, setLook] = useState("2D cartoon, cinematic lighting, vertical 9:16");
  const [rec, setRec] = useState(false);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const load = async () => {
    try {
      setSaved(await api("/scripts"));
      setShorts((await api<DraftListItem[]>("/drafts")).filter((d) => d.platform === "YouTube Short"));
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const scenes = script
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const copy = async (t: string) => {
    await navigator.clipboard.writeText(t);
    setMsg("Copied.");
  };
  const speak = () => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(script);
    u.lang = /[\u0900-\u097F]/.test(script) ? "hi-IN" : "en-IN";
    speechSynthesis.speak(u);
  };
  const record = async () => {
    if (rec) {
      recorder.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream),
        chunks: Blob[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        const b = new Blob(chunks, { type: r.mimeType });
        setAudio(b);
        setUrl(URL.createObjectURL(b));
        setRec(false);
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.current = r;
      r.start();
      setRec(true);
      setMsg("Recording…");
    } catch {
      setMsg("Allow microphone access in the browser.");
    }
  };
  const captions = () => {
    let t = 0;
    const srt = scenes
      .map((s, i) => {
        const len = Math.max(2, Math.ceil(s.split(/\s+/).length / 2.3));
        const block = `${i + 1}\n${stamp(t)} --> ${stamp(t + len)}\n${s}\n`;
        t += len;
        return block;
      })
      .join("\n");
    download(new Blob([srt], { type: "text/plain" }), "captions.srt");
  };
  const save = async () => {
    if (!title.trim() || !script.trim()) {
      setMsg("Add a title and a script.");
      return;
    }
    try {
      await api("/scripts", "POST", { title, script, look });
      setMsg("Script saved.");
      load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <div className="grid">
      <section>
        <h2>Script</h2>
        <label className="cap">
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="cap">
          Narration (only the spoken words, blank line between scenes)
          <textarea rows={12} value={script} onChange={(e) => setScript(e.target.value)} />
        </label>
        <label className="cap">
          Visual style and characters
          <textarea value={look} onChange={(e) => setLook(e.target.value)} />
        </label>
        <button className="main" onClick={save}>
          Save script
        </button>
        {shorts.map((d) => (
          <button
            className="main alt"
            key={d.id}
            onClick={() => {
              setTitle(d.idea);
              setScript(d.body);
            }}
          >
            Use Short: {d.idea.slice(0, 40)}
          </button>
        ))}
        {saved.map((v) => (
          <div className="idea" key={v.id}>
            <button
              onClick={() => {
                setTitle(v.title);
                setScript(v.script);
                if (v.look) setLook(v.look);
              }}
            >
              {v.title}
            </button>
            <button
              className="del"
              onClick={async () => {
                if (confirm("Delete this script?")) {
                  await api(`/scripts/${v.id}`, "DELETE").catch((e) => setMsg(e.message));
                  load();
                }
              }}
            >
              Delete
            </button>
          </div>
        ))}
      </section>
      <section>
        <h2>Voice and captions</h2>
        <div className="row">
          <button disabled={!script} onClick={speak}>
            Preview voice
          </button>
          <button onClick={() => speechSynthesis.cancel()}>Stop</button>
          <button onClick={record}>{rec ? "Stop recording" : "Record my voice"}</button>
        </div>
        {url && (
          <>
            <audio controls src={url} />
            <button className="main alt" onClick={() => audio && download(audio, "voiceover.webm")}>
              Download recording
            </button>
          </>
        )}
        <button className="main alt" disabled={!script} onClick={captions}>
          Download captions (.srt)
        </button>
        <button className="main alt" disabled={!script} onClick={() => copy(script)}>
          Copy text for a voice tool
        </button>
        <p className="mut" role="status">
          {msg}
        </p>
      </section>
      <section>
        <h2>Scenes · {scenes.length}</h2>
        {scenes.map((s, i) => (
          <div className="item" key={i}>
            <b>Scene {i + 1}</b>
            <span>{s}</span>
            <button onClick={() => copy(`${look}. Scene: ${s}. No on-screen text.`)}>Copy video prompt</button>
          </div>
        ))}
      </section>
    </div>
  );
}
