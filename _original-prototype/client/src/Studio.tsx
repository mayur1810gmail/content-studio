import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Icon } from "./icons.tsx";
import type { Draft, Idea } from "../../shared/types.ts";

const TEAM: [string, string, string][] = [["Post designer","Instagram Post","square"],["Carousel designer","Instagram Carousel","square"],["Story designer","Instagram Story","tall"],["Shorts director","YouTube Short","tall"],["X thread writer","X Thread","x"],["LinkedIn writer","LinkedIn","li"],["Facebook writer","Facebook","li"],["Poster designer","Posters","square"],["Newsletter editor","Newsletter","doc"],["Podcast writer","Podcast","doc"],["Calendar planner","Calendar","doc"]];
const DEMO: Draft[] = TEAM.map(([, platform], i) => ({ id: -i - 1, ideaId: 0, platform, title: "Demo", status: "draft", body: ["Raat ke 2 baje office khali tha…","Phir keyboard apne aap chalne laga.\n#horrorstory","Screen par likha tha: peeche mat dekhna."].join("\n---\n") }));

async function api(path: string, method = "GET", data?: object) {
  const r = await fetch("/api" + path, { method, headers: { "Content-Type": "application/json" }, body: data && JSON.stringify(data) }).catch(() => null);
  const j = await r?.json().catch(() => null);
  if (!r?.ok || j === null) throw new Error(j?.error ?? "The server is not responding. Check the terminal running npm run dev.");
  return j;
}

function App() {
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [assets, setAssets] = useState<{ id: number; file: string }[]>([]);
  const [current, setCurrent] = useState(0);
  const [text, setText] = useState("");
  const [language, setLanguage] = useState("Hindi");
  const [tone, setTone] = useState("Dark, suspenseful");
  const [reply, setReply] = useState("");
  const [msg, setMsg] = useState("Ready. Press Demo to see every preview.");
  const [busy, setBusy] = useState(false);
  const [mic, setMic] = useState(false);
  const [slide, setSlide] = useState<Record<number, number>>({});

  const run = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { setMsg((e as Error).message); } };
  const loadIdeas = async () => setIdeas(await api("/ideas"));
  const open = async (id: number) => { setCurrent(id); setSlide({}); setDrafts(await api(`/ideas/${id}/drafts`)); setAssets(await api(`/ideas/${id}/assets`)); };
  useEffect(() => { run(loadIdeas); }, []);
  const save = async () => {
    if (!text.trim()) { if (current) return current; throw new Error("Type or speak an idea first."); }
    const { id } = await api("/ideas", "POST", { text, language, format: `tone: ${tone}` });
    setText(""); await loadIdeas(); await open(id); return id as number;
  };
  const copy = (t: string) => run(async () => { await navigator.clipboard.writeText(t); setMsg("Copied."); });
  const update = (d: Draft, change: Partial<Draft>) => run(async () => {
    setDrafts((all) => all.map((x) => (x.id === d.id ? { ...x, ...change } : x)));
    if (d.id > 0) await api(`/drafts/${d.id}`, "PATCH", change);
  });
  const speak = () => {
    const R = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!R) return setMsg("Voice needs Google Chrome or Edge.");
    const rec = new R(); rec.lang = language === "English" ? "en-IN" : "hi-IN"; rec.interimResults = false;
    rec.onstart = () => { setMic(true); setMsg("Listening… speak now."); };
    rec.onresult = (e: any) => { setText((t) => (t + " " + e.results[0][0].transcript).trim()); setMsg("Voice captured."); };
    rec.onerror = (e: any) => setMsg(`Mic error: ${e.error}. Allow the microphone from the address bar and check internet.`);
    rec.onend = () => setMic(false);
    rec.start();
  };
  const upload = (file?: File) => file && run(async () => {
    const r = await fetch(`/api/ideas/${current}/assets`, { method: "POST", headers: { "Content-Type": file.type }, body: file });
    if (!r.ok) throw new Error("Upload failed. Use PNG, JPG or WebP under 15 MB.");
    await open(current);
  });
  const done = drafts.filter((d) => d.status !== "draft").length;

  return (
    <main>
      <header><h1>Content Engine <b>Studio</b></h1><div className="toast" role="status">{msg}</div></header>
      <div className="grid">
        <section>
          <h2>Brief the team</h2>
          <button className={mic ? "mic live" : "mic"} onClick={speak} disabled={mic}>{mic ? "Listening…" : "🎙 Speak your idea"}</button>
          <label className="cap" htmlFor="idea">Your idea</label>
          <textarea id="idea" placeholder="Or type your idea" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <label className="cap">Language<select aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>{["Hindi","English","Hinglish"].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="cap">Tone<select aria-label="Tone" value={tone} onChange={(e) => setTone(e.target.value)}>{["Dark, suspenseful","Punchy, bold","Teacher, clear","Founder, honest"].map((x) => <option key={x}>{x}</option>)}</select></label>
          </div>
          <button className="main" disabled={busy} onClick={() => run(async () => { setBusy(true); try { const id = await save(); setMsg("Team is working…"); await api(`/ideas/${id}/generate`, "POST"); await open(id); setMsg("Content ready."); } finally { setBusy(false); } })}>{busy ? "Working…" : "Generate with Gemini"}</button>
          <details><summary>Use Claude by copy and paste</summary>
          <button className="main alt" onClick={() => run(async () => { const id = await save(); const { prompt } = await api(`/ideas/${id}/prompt`); setReply(prompt); await navigator.clipboard.writeText(prompt); setReply(""); setMsg("Request copied. Paste it into Claude."); })}>Copy request for Claude</button>
          <textarea aria-label="Claude reply" placeholder="Paste Claude's reply here" value={reply} onChange={(e) => setReply(e.target.value)} />
          <button className="main alt" onClick={() => run(async () => { if (!current) throw new Error("Choose a saved idea first."); await api(`/ideas/${current}/drafts`, "POST", { reply }); setReply(""); await open(current); setMsg("Drafts saved."); })}>Load reply</button>
          <p className="mut" role="status">{msg}</p>
          </details>
          <button className="main alt" onClick={() => { setCurrent(0); setAssets([]); setDrafts(DEMO); setMsg("Demo content. It is not saved."); }}>Demo</button>
          <div className="ideas"><h2>Saved ideas · {ideas.length}</h2>{ideas.map((i) => <div className="idea" key={i.id}>
            <button aria-pressed={i.id === current} onClick={() => run(() => open(i.id))}>{i.text}</button>
            <button className="del" aria-label={"Delete " + i.text} title="Delete idea" onClick={() => window.confirm("Delete this idea with its drafts and images?") && run(async () => { await api(`/ideas/${i.id}`, "DELETE"); if (i.id === current) { setCurrent(0); setDrafts([]); setAssets([]); } await loadIdeas(); setMsg("Idea deleted."); })}><Trash2 size={16} /></button>
          </div>)}</div>
        </section>
        <section>
          <h2>The team · {TEAM.filter(([, p]) => drafts.some((d) => d.platform === p)).length}/{TEAM.length}</h2>
          <div className="boss">✦ Manager · {busy ? "working" : drafts.length ? "ready" : "waiting"}</div>
          {TEAM.map(([n, p]) => { const on = drafts.some((d) => d.platform === p); return <a key={p} href={"#" + p.replaceAll(" ", "-")} className={on ? "agent on" : "agent"}><span className="label"><Icon name={p} />{n}</span><span>{on ? "● Ready" : busy ? "Working" : "Waiting"}</span></a>; })}
        </section>
        <section>
          <h2>Visual wall · {assets.length}</h2>
          {current > 0 ? <input type="file" aria-label="Add image" accept="image/png,image/jpeg,image/webp" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} /> : <p className="mut">Choose a saved idea to add images.</p>}
          <div className="wall">{assets.map((a) => <img key={a.id} src={`/api/files/${a.file}`} alt="Uploaded visual" />)}</div>
        </section>
      </div>
      <div className="bar"><span>{done} of {drafts.length} approved</span><progress max={drafts.length || 1} value={done} />
        <button onClick={() => drafts.length ? copy(drafts.map((d) => `${d.platform}\n${d.body}`).join("\n\n")) : setMsg("Nothing to copy yet.")}>Copy everything</button></div>
      <div className="grid">
        {TEAM.map(([, p, kind]) => {
          const d = drafts.find((x) => x.platform === p);
          const parts = d ? d.body.split(/\n\s*---\s*\n/) : [];
          const n = d ? Math.min(slide[d.id] ?? 0, parts.length - 1) : 0;
          return (
            <article key={p} id={p.replaceAll(" ", "-")}>
              <h3 className="label"><i className="badge"><Icon name={p} /></i>{p} <span className="mut">{d?.status ?? "empty"}</span></h3>
              <div className={"view " + kind}>
                <div className="who"><i>ME</i> My channel</div>
                {assets[n] && kind !== "doc" && <img src={`/api/files/${assets[n].file}`} alt="" />}
                {!assets[n] && kind !== "doc" && kind !== "x" && kind !== "li" && <div className="cover"><Icon name={p} size={48} /></div>}
                {d ? <textarea key={`${d.id}-${n}`} aria-label={p} defaultValue={parts[n]} onBlur={(e) => update(d, { body: parts.map((x, k) => (k === n ? e.target.value : x)).join("\n---\n") })} /> : <p>Your {p} preview appears here.</p>}
              </div>
              {d && <div className="row">
                {parts.length > 1 && <button onClick={() => setSlide({ ...slide, [d.id]: (n + 1) % parts.length })}>{n + 1}/{parts.length} Next</button>}
                <button onClick={() => copy(d.body)}>Copy</button>
                <button onClick={() => update(d, { status: "approved" })}>Approve</button>
                <button onClick={() => update(d, { status: "posted" })}>Posted</button>
              </div>}
            </article>
          );
        })}
      </div>
    </main>
  );
}
export default App;
