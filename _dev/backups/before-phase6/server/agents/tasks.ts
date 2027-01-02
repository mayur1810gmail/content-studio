import type { AiTask, Job } from "../../shared/types.ts";
import { db, now, transaction } from "../db/index.ts";
import { enqueue } from "../jobs/queue.ts";
import { HttpError } from "../lib/http.ts";
import { getProvider } from "../providers/index.ts";
import { applyPitch } from "./pitch.ts";
import { applyReview } from "./review.ts";

/**
 * One-off AI work: a weekly review or a brand pitch. The prompt is saved
 * when the task is created, so copy-paste mode can show it. With an
 * automatic provider a background job sends it; otherwise the task waits
 * for a pasted reply. No provider is ever called unless it is configured
 * (paid ones also need ALLOW_PAID_AI=yes).
 */

const ATTEMPTS = 2;
const apply = (task: AiTask, reply: string) =>
  task.kind === "review" ? applyReview(task.refId, reply) : applyPitch(task.refId, reply);

export const getTask = (id: number) => db.prepare("SELECT * FROM ai_tasks WHERE id = ?").get(id) as AiTask | undefined;

export const latestTask = (kind: AiTask["kind"], refId: number) =>
  (db.prepare("SELECT * FROM ai_tasks WHERE kind = ? AND refId = ? ORDER BY id DESC LIMIT 1").get(kind, refId) as
    AiTask | undefined) ?? null;

export function createTask(kind: AiTask["kind"], refId: number, prompt: string): number {
  const r = db.prepare("INSERT INTO ai_tasks (kind, refId, prompt) VALUES (?, ?, ?)").run(kind, refId, prompt);
  const id = Number(r.lastInsertRowid);
  enqueue("ai-task", { taskId: id }, { maxAttempts: ATTEMPTS });
  return id;
}

function finish(task: AiTask, reply: string, provider: string) {
  transaction(() => {
    apply(task, reply);
    db.prepare(
      "UPDATE ai_tasks SET status = 'done', output = ?, error = NULL, provider = ?, finished = ? WHERE id = ?",
    ).run(reply, provider, now(), task.id);
  });
}

/** Job handler. */
export async function runTask(taskId: number, job: Job) {
  const task = getTask(taskId);
  if (!task || task.status === "done" || task.status === "waiting") return { skipped: task?.status ?? "missing" };
  const provider = getProvider();
  if (!provider.automatic) {
    db.prepare("UPDATE ai_tasks SET status = 'waiting', provider = 'manual' WHERE id = ?").run(taskId);
    return { waiting: true };
  }
  db.prepare("UPDATE ai_tasks SET status = 'running', provider = ?, error = NULL WHERE id = ?").run(
    provider.name,
    taskId,
  );
  try {
    finish(task, await provider.complete(task.prompt ?? "", { json: true }), provider.name);
    return { done: true };
  } catch (e) {
    const message = (e as Error).message;
    const last = job.attempts >= job.maxAttempts;
    db.prepare("UPDATE ai_tasks SET status = ?, error = ?, finished = ? WHERE id = ?").run(
      last ? "failed" : "queued",
      last ? message : `Retrying: ${message}`,
      last ? now() : null,
      taskId,
    );
    throw new Error(message);
  }
}

/** Copy-paste mode: the user pasted the AI's reply. */
export function submitTaskReply(taskId: number, reply: string) {
  const task = getTask(taskId);
  if (!task) throw new HttpError(404, "Task not found.");
  if (task.status === "done") throw new HttpError(400, "This task is already done.");
  if (task.status === "running") throw new HttpError(400, "The AI is working on this right now.");
  if (!reply.trim()) throw new HttpError(400, "Paste the reply first.");
  finish(task, reply, "manual");
}

/** Try a failed or waiting task again (e.g. after setting up an automatic provider). */
export function retryTask(taskId: number) {
  const task = getTask(taskId);
  if (!task) throw new HttpError(404, "Task not found.");
  if (task.status !== "failed" && task.status !== "waiting") throw new HttpError(400, `The task is ${task.status}.`);
  db.prepare("UPDATE ai_tasks SET status = 'queued', error = NULL, finished = NULL WHERE id = ?").run(taskId);
  enqueue("ai-task", { taskId }, { maxAttempts: ATTEMPTS });
}

/** Tasks waiting for a pasted reply or failed, newest first (Today page). */
export const openTasks = () =>
  db
    .prepare(
      "SELECT id, kind, refId, status, error, provider, created FROM ai_tasks WHERE status IN ('waiting','failed') ORDER BY id DESC LIMIT 20",
    )
    .all() as Omit<AiTask, "prompt" | "output">[];
