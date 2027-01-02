import { Mic } from "lucide-react";
import { useState } from "react";
import type { Voice, VoiceLearned } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { api, useList } from "../lib/api.ts";

type Form = Pick<Voice, "name" | "niche" | "language" | "tone" | "audience" | "dos" | "donts" | "keywords">;
const EMPTY: Form = {
  name: "",
  niche: "",
  language: "Hinglish",
  tone: "",
  audience: "",
  dos: "",
  donts: "",
  keywords: "",
};
const STARTERS: Form[] = [
  {
    name: "Raat Ki Kahani",
    niche: "horror stories",
    language: "Hinglish",
    tone: "slow, whispery, suspense; short sentences; ends on a cliffhanger",
    audience: "18-30, India, watch at night",
    dos: "open with a sound or a place; real-feeling details; ask viewers for their own stories",
    donts: "gore; real victims' names; fake 'true story' claims",
    keywords: "horror, ghost, haunted, bhoot, chudail, aatma, scary, creepy, well, curse",
  },
  {
    name: "Mishti Diaries",
    niche: "pet cat",
    language: "English",
    tone: "cosy, funny, warm; Mishti's point of view",
    audience: "cat lovers, families",
    dos: "short captions; one joke; end with a question",
    donts: "sad or scary content; unsafe pet tips",
    keywords: "cat, cats, kitten, mishti, billi, meow, purr",
  },
];

/**
 * Phase 8: channel voices. One profile per channel (horror vs Mishti): tone,
 * words to use and avoid. Added to every writing prompt, and it learns from
 * what you approve, reject, and what gets views.
 */
export default function Voices() {
  const voices = useList<Voice>("/voices");
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
    await voices.reload();
  };
  const save = () =>
    run(async () => {
      if (editing) await api(`/voices/${editing}`, "PUT", form);
      else await api("/voices", "POST", form);
      setForm(EMPTY);
      setEditing(null);
    }, "Voice saved.");
  const edit = (v: Voice) => {
    setEditing(v.id);
    setForm({
      name: v.name,
      niche: v.niche,
      language: v.language,
      tone: v.tone,
      audience: v.audience,
      dos: v.dos,
      donts: v.donts,
      keywords: v.keywords,
    });
    scrollTo({ top: 0, behavior: "smooth" });
  };
  const dropLearned = (v: Voice, k: keyof VoiceLearned, i: number) =>
    run(() =>
      api(`/voices/${v.id}`, "PUT", { ...v, learned: { ...v.learned, [k]: v.learned[k].filter((_, n) => n !== i) } }),
    );

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="grid">
        <section className="card">
          <h2>{editing ? "Edit voice" : "New channel voice"}</h2>
          <p className="mut">
            Describe how one channel sounds. Every draft, script, caption, post and comment reply for that channel
            follows it. Ideas pick a voice by its keywords (you can change it).
          </p>
          {!editing && !voices.rows.length && (
            <div className="row wrap">
              {STARTERS.map((s) => (
                <button key={s.name} className="sm" onClick={() => setForm(s)}>
                  Start from “{s.name}”
                </button>
              ))}
            </div>
          )}
          <div className="form-grid">
            <label>
              Name *
              <input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Raat Ki Kahani" />
            </label>
            <label>
              Language
              <select value={form.language} onChange={(e) => set("language", e.target.value)}>
                {["Hinglish", "Hindi", "English"].map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
            <label>
              Niche
              <input value={form.niche} onChange={(e) => set("niche", e.target.value)} placeholder="horror stories" />
            </label>
            <label>
              Audience
              <input
                value={form.audience}
                onChange={(e) => set("audience", e.target.value)}
                placeholder="18-30, watch at night"
              />
            </label>
            <label className="span2">
              Tone
              <input
                value={form.tone}
                onChange={(e) => set("tone", e.target.value)}
                placeholder="slow, whispery, suspense"
              />
            </label>
            <label className="span2">
              Always do
              <textarea
                rows={2}
                value={form.dos}
                onChange={(e) => set("dos", e.target.value)}
                placeholder="open with a sound; end on a cliffhanger"
              />
            </label>
            <label className="span2">
              Never do
              <textarea
                rows={2}
                value={form.donts}
                onChange={(e) => set("donts", e.target.value)}
                placeholder="gore; real victims' names"
              />
            </label>
            <label className="span2">
              Keywords <small className="mut">(comma separated; used to match ideas, trends and comments)</small>
              <input
                value={form.keywords}
                onChange={(e) => set("keywords", e.target.value)}
                placeholder="ghost, haunted, bhoot, chudail"
              />
            </label>
          </div>
          <div className="row">
            <button className="main" disabled={!form.name.trim()} onClick={save}>
              {editing ? "Save" : "Add voice"}
            </button>
            {editing && (
              <button
                onClick={() => {
                  setEditing(null);
                  setForm(EMPTY);
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </section>

        <section className="card">
          <h2>Your voices</h2>
          {!voices.rows.length && (
            <div className="empty">
              <Mic size={28} aria-hidden="true" />
              <p>No voices yet. Add one per channel on the left.</p>
            </div>
          )}
          {voices.rows.map((v) => (
            <article key={v.id} className="voice">
              <div className="section-head">
                <h3>
                  {v.name} <span className="chip plain">{v.language}</span>
                </h3>
                <div className="row">
                  <button className="sm" onClick={() => edit(v)}>
                    Edit
                  </button>
                  <button
                    className="sm ghost danger"
                    onClick={() =>
                      confirm(`Delete the voice “${v.name}”? Ideas keep their text.`) &&
                      run(() => api(`/voices/${v.id}`, "DELETE"), "Deleted.")
                    }
                  >
                    Delete
                  </button>
                </div>
              </div>
              <p className="mut">
                {v.niche}
                {v.tone && ` · ${v.tone}`}
              </p>
              {v.stats && (
                <div className="mini-stats">
                  <span>
                    <b>{v.stats.approved}</b> approved
                  </span>
                  <span>
                    <b>{v.stats.rejected}</b> rejected
                  </span>
                  <span>
                    <b>{v.stats.posted}</b> posted
                  </span>
                  <span>
                    <b>{v.stats.sinceLearn}</b> new since last learn
                  </span>
                </div>
              )}
              {(["rules", "hooks", "avoid"] as const).map(
                (k) =>
                  v.learned[k].length > 0 && (
                    <div key={k} className="learned">
                      <small className="mut">
                        {k === "rules" ? "Learned rules" : k === "hooks" ? "Hooks that worked" : "Avoid"}
                      </small>
                      <ul className="chips">
                        {v.learned[k].map((x, i) => (
                          <li key={i} className={`chip ${k === "avoid" ? "failed" : k === "hooks" ? "done" : "plain"}`}>
                            {x}
                            <button className="chip-x" aria-label={`Remove ${x}`} onClick={() => dropLearned(v, k, i)}>
                              ×
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ),
              )}
              <TaskBox task={v.task ?? null} label="voice lessons" onChange={voices.reload} onMessage={setMsg} />
              <button
                className="sm main alt"
                disabled={!v.stats || v.stats.approved + v.stats.rejected === 0 || v.task?.status === "waiting"}
                title="Reads approved / rejected drafts and the numbers, then writes rules"
                onClick={() => run(() => api(`/voices/${v.id}/learn`, "POST", {}), "Learning from your results.")}
              >
                ✨ Learn from results
              </button>
              {v.learnedAt && <small className="mut"> last learned {v.learnedAt.slice(0, 10)}</small>}
            </article>
          ))}
        </section>
      </div>
    </>
  );
}
