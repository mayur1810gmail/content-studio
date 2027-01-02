import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { Asset, Draft, Idea, ProviderInfo, Version } from "../../../shared/types.ts";
import { AgentTeam } from "../components/AgentTeam.tsx";
import { CharCount } from "../components/CharCount.tsx";
import { Icon } from "../components/Icon.tsx";
import { api, copyText, waitForJob } from "../lib/api.ts";
import { Toast } from "../components/Toast.tsx";

type Kind = "square" | "tall" | "x" | "li" | "doc";
/** [agent name, platform, preview shape] */
const TEAM: [string, string, Kind][] = [
  ["Post designer", "Instagram Post", "square"],
  ["Carousel designer", "Instagram Carousel", "square"],
  ["Story designer", "Instagram Story", "tall"],
  ["Shorts director", "YouTube Short", "tall"],
  ["X thread writer", "X Thread", "x"],
  ["LinkedIn writer", "LinkedIn", "li"],
  ["Facebook writer", "Facebook", "li"],
  ["Poster designer", "Posters", "square"],
  ["Newsletter editor", "Newsletter", "doc"],
  ["Podcast writer", "Podcast", "doc"],
  ["Calendar planner", "Calendar", "doc"],
];
const LANGUAGES = ["Hindi", "English", "Hinglish"];
const TONES = ["Dark, suspenseful", "Punchy, bold", "Teacher, clear", "Founder, honest"];
const PART_SPLIT = /\n\s*---\s*\n/;

const DEMO: Draft[] = TEAM.map(([, platform], i) => ({
  id: -i - 1,
  ideaId: 0,
  platform,
  title: "Demo",
  status: "draft",
  created: "",
  updated: "",
  posted: null,
  body: [
    "Raat ke 2 baje office khali tha…",
    "Phir keyboard apne aap chalne laga.\n#horrorstory",
    "Screen par likha tha: peeche mat dekhna.",
  ].join("\n---\n"),
}));

export default function Studio() {
  const [provider, setProvider] = useState<ProviderInfo | null>(null);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [current, setCurrent] = useState(0);
  const [text, setText] = useState("");
  const [language, setLanguage] = useState("Hindi");
  const [tone, setTone] = useState(TONES[0]);
  const [reply, setReply] = useState("");
  const [msg, setMsg] = useState("Ready. Press Demo to see every preview.");
  const [busy, setBusy] = useState(false);
  const [mic, setMic] = useState(false);
  const [slide, setSlide] = useState<Record<number, number>>({});
  /** Text being typed in each preview, so the character counter updates live. */
  const [typing, setTyping] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<{ draft: Draft; versions: Version[] } | null>(null);

  const run = async (f: () => Promise<unknown>) => {
    try {
      await f();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const loadIdeas = async () => setIdeas(await api("/ideas"));
  const open = async (id: number) => {
    setCurrent(id);
    setSlide({});
    setHistory(null);
    setDrafts(await api(`/ideas/${id}/drafts`));
    setAssets(await api(`/ideas/${id}/assets`));
  };

  useEffect(() => {
    run(async () => {
      setProvider(await api("/provider"));
      await loadIdeas();
    });
  }, []);

  /** Saves the typed idea (if any) and returns the idea id to work on. */
  const save = async (): Promise<number> => {
    if (!text.trim()) {
      if (current) return current;
      throw new Error("Type or speak an idea first.");
    }
    const { id } = await api("/ideas", "POST", { text, language, tone });
    setText("");
    await loadIdeas();
    await open(id);
    return id;
  };

  const generate = () =>
    run(async () => {
      setBusy(true);
      try {
        const id = await save();
        setMsg(`Team is working with ${provider?.label}…`);
        const { jobId } = await api(`/ideas/${id}/generate`, "POST");
        const job = await waitForJob(jobId, (j) => {
          if (j.status === "queued" && j.attempts > 0) setMsg(`Retrying after: ${j.error}`);
        });
        await open(id);
        const r = JSON.parse(job.result ?? "{}");
        setMsg(`Content ready.${r.skipped?.length ? ` Kept approved: ${r.skipped.join(", ")}.` : ""}`);
      } finally {
        setBusy(false);
      }
    });

  const copy = (t: string) =>
    run(async () => {
      await copyText(t);
      setMsg("Copied.");
    });

  const update = (d: Draft, change: Partial<Draft>) =>
    run(async () => {
      setDrafts((all) => all.map((x) => (x.id === d.id ? { ...x, ...change } : x)));
      if (d.id > 0) await api(`/drafts/${d.id}`, "PATCH", change);
    });

  const showHistory = (d: Draft) =>
    run(async () => {
      setHistory({ draft: d, versions: await api(`/drafts/${d.id}/versions`) });
    });

  const speak = () => {
    const R = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!R) return setMsg("Voice needs Google Chrome or Edge.");
    const rec = new R();
    rec.lang = language === "English" ? "en-IN" : "hi-IN";
    rec.interimResults = false;
    rec.onstart = () => {
      setMic(true);
      setMsg("Listening… speak now.");
    };
    rec.onresult = (e: any) => {
      setText((t) => (t + " " + e.results[0][0].transcript).trim());
      setMsg("Voice captured.");
    };
    rec.onerror = (e: any) =>
      setMsg(`Mic error: ${e.error}. Allow the microphone from the address bar and check internet.`);
    rec.onend = () => setMic(false);
    rec.start();
  };

  const upload = (file?: File) =>
    file &&
    run(async () => {
      const r = await fetch(`/api/ideas/${current}/assets`, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!r.ok) throw new Error("Upload failed. Use PNG, JPG or WebP under 15 MB.");
      await open(current);
    });

  const deleteIdea = (i: Idea) =>
    window.confirm("Delete this idea with its drafts and images?") &&
    run(async () => {
      await api(`/ideas/${i.id}`, "DELETE");
      if (i.id === current) {
        setCurrent(0);
        setDrafts([]);
        setAssets([]);
      }
      await loadIdeas();
      setMsg("Idea deleted.");
    });

  const done = drafts.filter((d) => d.status === "approved" || d.status === "posted").length;

  return (
    <div>
      <Toast msg={msg} onDone={() => setMsg("")} />

      <div className="grid">
        <section>
          <h2>Brief the team</h2>
          <button className={mic ? "mic live" : "mic"} onClick={speak} disabled={mic}>
            {mic ? "Listening…" : "🎙 Speak your idea"}
          </button>
          <label className="cap" htmlFor="idea">
            Your idea
          </label>
          <textarea id="idea" placeholder="Or type your idea" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <label className="cap">
              Language
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label className="cap">
              Tone
              <select value={tone} onChange={(e) => setTone(e.target.value)}>
                {TONES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          </div>

          {provider?.blocked && <p className="err">{provider.blocked}</p>}
          <button
            className="main"
            onClick={() =>
              run(async () => {
                if (!text.trim()) throw new Error("Type or speak an idea first.");
                await save();
                setMsg("Idea saved. Press Run agent team.");
              })
            }
          >
            Save idea
          </button>
          <details>
            <summary>Quick: all platforms from one prompt (no research or script)</summary>
            {provider?.automatic && (
              <button className="main alt" disabled={busy} onClick={generate}>
                {busy ? "Working…" : `Quick generate with ${provider.label}`}
              </button>
            )}
            <button
              className="main alt"
              onClick={() =>
                run(async () => {
                  const id = await save();
                  const { prompt } = await api(`/ideas/${id}/prompt`);
                  await copyText(prompt);
                  setMsg("Request copied. Paste it into Claude (or any chat).");
                })
              }
            >
              Copy quick request
            </button>
            <textarea
              aria-label="AI reply"
              placeholder="Paste the reply here"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
            <button
              className="main alt"
              onClick={() =>
                run(async () => {
                  if (!current) throw new Error("Choose a saved idea first.");
                  await api(`/ideas/${current}/drafts`, "POST", { reply });
                  setReply("");
                  await open(current);
                  setMsg("Drafts saved.");
                })
              }
            >
              Load reply
            </button>
          </details>
          <button
            className="main alt"
            onClick={() => {
              setCurrent(0);
              setAssets([]);
              setDrafts(DEMO);
              setMsg("Demo content. It is not saved.");
            }}
          >
            Demo
          </button>

          <div className="ideas">
            <h2>Saved ideas · {ideas.length}</h2>
            {ideas.map((i) => (
              <div className="idea" key={i.id}>
                <button aria-pressed={i.id === current} onClick={() => run(() => open(i.id))}>
                  {i.text}
                </button>
                <button
                  className="del"
                  aria-label={"Delete " + i.text}
                  title="Delete idea"
                  onClick={() => deleteIdea(i)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2>The agent team{provider ? ` · ${provider.label}` : ""}</h2>
          <AgentTeam
            ideaId={current}
            provider={provider}
            onMessage={setMsg}
            onProgress={() => {
              if (current) run(() => open(current));
            }}
          />
        </section>

        <section>
          <h2>Visual wall · {assets.length}</h2>
          {current > 0 ? (
            <input
              type="file"
              aria-label="Add image"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          ) : (
            <p className="mut">Choose a saved idea to add images.</p>
          )}
          <div className="wall">
            {assets.map((a) => (
              <img key={a.id} src={`/api/files/${a.file}`} alt="Uploaded visual" />
            ))}
          </div>
        </section>
      </div>

      <div className="bar">
        <span>
          {done} of {drafts.length} approved
        </span>
        <progress max={drafts.length || 1} value={done} />
        <button
          onClick={() =>
            drafts.length
              ? copy(drafts.map((d) => `${d.platform}\n${d.body}`).join("\n\n"))
              : setMsg("Nothing to copy yet.")
          }
        >
          Copy everything
        </button>
      </div>

      {history && (
        <section className="history">
          <h2>
            History · {history.draft.platform} · {history.versions.length} earlier version(s)
          </h2>
          {!history.versions.length && (
            <p className="mut">No earlier versions yet. Edits and regenerations are kept here.</p>
          )}
          {history.versions.map((v) => (
            <div className="item" key={v.id}>
              <span className="mut">{v.created} UTC</span>
              <pre>{v.body}</pre>
              <div className="row">
                <button onClick={() => copy(v.body)}>Copy</button>
                <button
                  onClick={() => {
                    update(history.draft, { body: v.body });
                    setHistory(null);
                    setMsg("Version restored. The text it replaced is in history.");
                  }}
                >
                  Restore
                </button>
              </div>
            </div>
          ))}
          <button onClick={() => setHistory(null)}>Close</button>
        </section>
      )}

      <div className="grid">
        {TEAM.map(([, p, kind]) => {
          const d = drafts.find((x) => x.platform === p);
          const parts = d ? d.body.split(PART_SPLIT) : [];
          const n = d ? Math.min(slide[d.id] ?? 0, parts.length - 1) : 0;
          const visual = kind !== "doc";
          return (
            <article key={p} id={p.replaceAll(" ", "-")}>
              <h3 className="label">
                <i className="badge">
                  <Icon name={p} />
                </i>
                {p} <span className="mut">{d?.status ?? "empty"}</span>
              </h3>
              <div className={"view " + kind}>
                <div className="who">
                  <i>ME</i> My channel
                </div>
                {visual && assets[n] && <img src={`/api/files/${assets[n].file}`} alt="" />}
                {d && visual && !assets[n] && kind !== "x" && kind !== "li" && (
                  <div className="cover">
                    <Icon name={p} size={48} />
                  </div>
                )}
                {d ? (
                  <textarea
                    key={`${d.id}-${n}-${d.body.length}`}
                    aria-label={p}
                    defaultValue={parts[n]}
                    onInput={(e) => setTyping({ ...typing, [`${d.id}-${n}`]: e.currentTarget.value })}
                    onBlur={(e) => {
                      if (e.target.value !== parts[n])
                        update(d, { body: parts.map((x, k) => (k === n ? e.target.value : x)).join("\n---\n") });
                    }}
                  />
                ) : (
                  <p>Your {p} preview appears here.</p>
                )}
              </div>
              {d && <CharCount platform={p} text={typing[`${d.id}-${n}`] ?? parts[n] ?? ""} />}
              {d && (
                <div className="row">
                  {parts.length > 1 && (
                    <button onClick={() => setSlide({ ...slide, [d.id]: (n + 1) % parts.length })}>
                      {n + 1}/{parts.length} Next
                    </button>
                  )}
                  <button onClick={() => copy(d.body)}>Copy</button>
                  <button onClick={() => update(d, { status: "approved" })}>Approve</button>
                  <button onClick={() => update(d, { status: "rejected" })}>Reject</button>
                  <button onClick={() => update(d, { status: "posted" })}>Posted</button>
                  {d.id > 0 && <button onClick={() => showHistory(d)}>History</button>}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
