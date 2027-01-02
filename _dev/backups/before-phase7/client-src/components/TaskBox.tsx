import { useEffect, useState } from "react";
import type { AiTask } from "../../../shared/types.ts";
import { api, copyText } from "../lib/api.ts";

type Props = {
  task: Pick<AiTask, "id" | "status" | "error"> | null;
  label: string;
  /** Called when the task finishes (or changes), so the parent can reload. */
  onChange: () => void;
  onMessage: (m: string) => void;
  /** The chat app picked for copy and paste (Phase 6 tool picker). */
  via?: { label: string; link?: string };
};

/**
 * A weekly review or pitch being written: shows progress with an automatic
 * AI, or "copy request → paste reply" in free copy-paste mode.
 */
export function TaskBox({ task, label, onChange, onMessage, via }: Props) {
  const [reply, setReply] = useState("");
  const status = task?.status;

  // Follow a task the AI is working on.
  useEffect(() => {
    if (!task || (status !== "queued" && status !== "running")) return;
    const t = setInterval(async () => {
      const next = await api<AiTask>(`/tasks/${task.id}`).catch(() => null);
      if (next && next.status !== status) onChange();
    }, 2000);
    return () => clearInterval(t);
  }, [task?.id, status]);

  if (!task || status === "done") return null;
  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) onMessage(done);
      onChange();
    } catch (e) {
      onMessage((e as Error).message);
    }
  };

  if (status === "queued" || status === "running")
    return <p className="mut">The AI is writing the {label}… (this page updates by itself)</p>;

  if (status === "failed")
    return (
      <div className="paste">
        <b>✕ The {label} failed</b>
        <span className="err">{task.error}</span>
        <button onClick={() => run(() => api(`/tasks/${task.id}/retry`, "POST"), "Trying again.")}>Try again</button>
      </div>
    );

  return (
    <div className="paste">
      <b>Your turn: {label}</b>
      <span className="mut">
        Copy the request, paste it into {via?.label ?? "Claude, Gemini or any chat"}, then paste the whole reply here.
        {via?.link && (
          <>
            {" "}
            <a href={via.link} target="_blank" rel="noreferrer noopener">
              Open {via.label} ↗
            </a>
          </>
        )}
      </span>
      {task.error && <span className="mut">{task.error}</span>}
      <button
        className="main alt"
        onClick={() =>
          run(async () => copyText((await api<AiTask>(`/tasks/${task.id}`)).prompt ?? ""), "Request copied.")
        }
      >
        Copy request
      </button>
      <textarea rows={6} placeholder="Paste the reply here" value={reply} onChange={(e) => setReply(e.target.value)} />
      <button
        className="main"
        onClick={() =>
          run(async () => {
            await api(`/tasks/${task.id}/reply`, "POST", { reply });
            setReply("");
          }, "Saved.")
        }
      >
        Save reply
      </button>
    </div>
  );
}
