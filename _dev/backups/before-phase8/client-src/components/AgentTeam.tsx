import { useEffect, useRef, useState } from "react";
import type { ProviderInfo, Role, RunWithSteps, Step } from "../../../shared/types.ts";
import { api, copyText } from "../lib/api.ts";

const LABELS: Record<Role, string> = {
  researcher: "Researcher",
  scriptwriter: "Scriptwriter",
  director: "Director",
  captions: "Caption writer",
  planner: "Planner",
};
const STATUS: Record<Step["status"], string> = {
  pending: "Waiting",
  running: "● Working",
  waiting: "Needs your paste",
  done: "✓ Done",
  failed: "✕ Failed",
};

type Props = {
  ideaId: number;
  provider: ProviderInfo | null;
  onMessage: (m: string) => void;
  /** Called when the run finishes a step, so drafts and images reload. */
  onProgress: () => void;
};

/** The real agent team for one idea: run it, watch each step, paste replies in manual mode. */
export function AgentTeam({ ideaId, provider, onMessage, onProgress }: Props) {
  const [run, setRun] = useState<RunWithSteps | null>(null);
  const [reply, setReply] = useState("");
  const [open, setOpen] = useState<Role | null>(null);
  const doneCount = useRef<number | null>(null);

  const load = async () => {
    const r = await api<RunWithSteps | null>(`/ideas/${ideaId}/run`);
    const done = r?.steps.filter((s) => s.status === "done").length ?? 0;
    // A step finished since the last look: drafts or the schedule changed.
    if (doneCount.current !== null && done !== doneCount.current) onProgress();
    doneCount.current = done;
    setRun(r);
  };

  useEffect(() => {
    setRun(null);
    setReply("");
    doneCount.current = null;
    if (ideaId) load().catch((e) => onMessage(e.message));
  }, [ideaId]);

  // Poll while the team is working in the background.
  useEffect(() => {
    if (run?.status !== "running") return;
    const t = setInterval(() => load().catch(() => {}), 2000);
    return () => clearInterval(t);
  }, [run?.status, run?.id]);

  const act = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      await load();
      if (done) onMessage(done);
    } catch (e) {
      onMessage((e as Error).message);
    }
  };

  if (!ideaId) return <p className="mut">Choose or save an idea to brief the team.</p>;

  const waiting = run?.steps.find((s) => s.status === "waiting");
  const active = run && (run.status === "running" || run.status === "waiting");
  const shown = open && run?.steps.find((s) => s.role === open && s.output);

  return (
    <div>
      <div className="boss">
        ✦ Manager ·{" "}
        {!run
          ? "ready to start"
          : run.status === "waiting"
            ? "waiting for you"
            : run.status === "done"
              ? "finished"
              : run.status}
      </div>
      {(run?.steps ?? []).map((s) => (
        <div key={s.id} className={"agent" + (s.status === "done" ? " on" : "")}>
          <span className="label">
            {s.output && (s.role === "researcher" || s.role === "scriptwriter") ? (
              <button className="link" onClick={() => setOpen(open === s.role ? null : s.role)}>
                {LABELS[s.role]}
              </button>
            ) : (
              LABELS[s.role]
            )}
          </span>
          <span title={s.error ?? s.summary ?? ""}>{STATUS[s.status]}</span>
          {(s.summary || s.error) && <small className={s.error ? "err" : "mut"}>{s.error ?? s.summary}</small>}
        </div>
      ))}
      {!run && <p className="mut">Researcher → Scriptwriter → Director → Caption writer → Planner</p>}

      {shown && (
        <details open className="output">
          <summary>{LABELS[shown.role]} notes</summary>
          <pre>{shown.output}</pre>
        </details>
      )}

      {waiting && (
        <div className="paste">
          <b>{LABELS[waiting.role]}: your turn</b>
          <span className="mut">
            Copy the request, paste it into Claude (or any chat), then paste the whole reply here.
          </span>
          <button className="main alt" onClick={() => act(() => copyText(waiting.prompt ?? ""), "Request copied.")}>
            Copy {LABELS[waiting.role].toLowerCase()} request
          </button>
          <textarea
            aria-label="Reply"
            placeholder="Paste the reply here"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <button
            className="main"
            onClick={() =>
              act(async () => {
                await api(`/steps/${waiting.id}/reply`, "POST", { reply });
                setReply("");
                onProgress();
              }, `${LABELS[waiting.role]} done.`)
            }
          >
            Save reply and continue
          </button>
        </div>
      )}

      {run?.status === "failed" && <p className="err">{run.error}</p>}
      <div className="row">
        {!active && (
          <button className="main" onClick={() => act(() => api(`/ideas/${ideaId}/run`, "POST"), "Team started.")}>
            {run ? "Run the team again" : "Run agent team"}
          </button>
        )}
        {(run?.status === "failed" || (run?.status === "waiting" && provider?.automatic)) && (
          <button onClick={() => act(() => api(`/runs/${run!.id}/resume`, "POST"), "Resumed.")}>Resume</button>
        )}
      </div>
    </div>
  );
}
