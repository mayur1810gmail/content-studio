import { useEffect, useState } from "react";
import type { Idea, ProviderInfo } from "../../../shared/types.ts";
import { api, copyText, useList, waitForJob } from "../lib/api.ts";

const LANGUAGES = ["Hindi", "English", "Hinglish"];
const TONES = ["Dark, suspenseful", "Punchy, bold", "Teacher, clear", "Founder, honest"];
const tagsOf = (i: Idea): string[] => {
  try {
    return JSON.parse(i.tags);
  } catch {
    return [];
  }
};

/** Idea inbox: paste ideas, score and tag them, start the team on the best. */
export function Ideas({ go }: { go: (page: string) => void }) {
  const { rows, reload } = useList<Idea>("/ideas");
  const [provider, setProvider] = useState<ProviderInfo | null>(null);
  const [text, setText] = useState("");
  const [language, setLanguage] = useState("Hindi");
  const [tone, setTone] = useState(TONES[0]);
  const [showArchived, setShowArchived] = useState(false);
  const [scoring, setScoring] = useState<{ prompt: string; ids: number[] } | null>(null);
  const [reply, setReply] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ProviderInfo>("/provider").then(setProvider, (e) => setMsg(e.message));
  }, []);

  const run = async (f: () => Promise<unknown>) => {
    try {
      await f();
      await reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const score = () =>
    run(async () => {
      if (provider?.automatic) {
        setBusy(true);
        try {
          setMsg("Analyst is scoring…");
          const { jobId } = await api(`/scoring`, "POST");
          const job = await waitForJob(jobId);
          setMsg(`Scored ${JSON.parse(job.result ?? "{}").scored ?? 0} idea(s).`);
        } finally {
          setBusy(false);
        }
      } else {
        const p = await api<{ prompt: string; ids: number[] } | null>("/scoring/prompt");
        if (!p) return setMsg("Every idea is already scored.");
        await copyText(p.prompt);
        setScoring(p);
        setMsg("Scoring request copied. Paste it into Claude, then paste the reply below.");
      }
    });

  const visible = rows.filter((i) => showArchived || i.status !== "archived");
  const sorted = [...visible].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.id - b.id);

  return (
    <>
      <section>
        <h2>Add ideas</h2>
        <label className="cap">
          One idea per line (paste a list from your notes)
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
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
          <button
            className="main"
            onClick={() =>
              run(async () => {
                const r = await api("/ideas/bulk", "POST", { text, language, tone });
                setText("");
                setMsg(`Added ${r.added} idea(s).`);
              })
            }
          >
            Add
          </button>
        </div>
      </section>

      <section>
        <div className="row">
          <h2>Inbox · {visible.length}</h2>
          <button disabled={busy} onClick={score}>
            {busy ? "Scoring…" : provider?.automatic ? "Score new ideas" : "Copy scoring request"}
          </button>
          <label className="check">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show
            archived
          </label>
        </div>
        {msg && (
          <p className="mut" role="status">
            {msg}
          </p>
        )}
        {scoring && (
          <div className="paste">
            <textarea
              aria-label="Scoring reply"
              placeholder="Paste the analyst's reply here"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
            <button
              className="main"
              onClick={() =>
                run(async () => {
                  const r = await api("/scoring/reply", "POST", { reply, ids: scoring.ids });
                  setScoring(null);
                  setReply("");
                  setMsg(`Scored ${r.scored} idea(s).`);
                })
              }
            >
              Save scores
            </button>
          </div>
        )}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Score</th>
                <th>Idea</th>
                <th>Tags</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((i) => (
                <tr key={i.id}>
                  <td>
                    <b>{i.score ?? "–"}</b>
                  </td>
                  <td className="wide">
                    {i.text}
                    {i.scoreReason && <small className="mut">{i.scoreReason}</small>}
                  </td>
                  <td>{tagsOf(i).join(", ")}</td>
                  <td>{i.status}</td>
                  <td className="actions">
                    {i.status !== "archived" && (
                      <button
                        onClick={() =>
                          run(async () => {
                            await api(`/ideas/${i.id}/run`, "POST");
                            setMsg(`Team started on “${i.text}”. Open Studio to follow it.`);
                          })
                        }
                      >
                        Run team
                      </button>
                    )}
                    <button
                      onClick={() =>
                        run(() =>
                          api(`/ideas/${i.id}`, "PATCH", { status: i.status === "archived" ? "new" : "archived" }),
                        )
                      }
                    >
                      {i.status === "archived" ? "Restore" : "Archive"}
                    </button>
                    <button
                      className="danger"
                      onClick={() =>
                        confirm("Delete this idea with its drafts and images?") &&
                        run(() => api(`/ideas/${i.id}`, "DELETE"))
                      }
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={() => go("Studio")}>Open Studio</button>
      </section>
    </>
  );
}
