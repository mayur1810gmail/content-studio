import { ROLES, type Job, type Role, type Run, type RunWithSteps, type Step } from "../../shared/types.ts";
import { lessonsText } from "../analytics.ts";
import { channelsText, todayLabel } from "../context.ts";
import { db, now, transaction } from "../db/index.ts";
import { requireIdea } from "../drafts.ts";
import { enqueue } from "../jobs/queue.ts";
import { HttpError } from "../lib/http.ts";
import { renderPrompt } from "../prompts.ts";
import { voiceForIdea, voiceText } from "../voices.ts";
import { getProvider } from "../providers/index.ts";
import type { AiProvider } from "../providers/types.ts";
import { ROLE_DEFS, type Ctx } from "./roles.ts";

/**
 * The agent chain: researcher → scriptwriter → director → caption writer →
 * planner. Each step is one background job, so a crash or shutdown loses at
 * most one step. With the manual provider a step waits for a pasted reply.
 */

const STEP_ATTEMPTS = 3;

export function startRun(ideaId: number, source: "manual" | "daily" = "manual"): number {
  const idea = requireIdea(ideaId);
  if (idea.status === "archived") throw new HttpError(400, "This idea is archived.");
  const active = db.prepare("SELECT id FROM runs WHERE ideaId = ? AND status IN ('running','waiting')").get(ideaId);
  if (active) throw new HttpError(400, "The team is already working on this idea.");

  const runId = transaction(() => {
    const r = db.prepare("INSERT INTO runs (ideaId, source) VALUES (?, ?)").run(ideaId, source);
    const id = Number(r.lastInsertRowid);
    ROLES.forEach((role, i) =>
      db.prepare("INSERT INTO steps (runId, position, role) VALUES (?, ?, ?)").run(id, i, role),
    );
    db.prepare("UPDATE ideas SET status = 'in-progress' WHERE id = ? AND status IN ('new','scored')").run(ideaId);
    return id;
  });
  enqueue("agent-step", { runId }, { maxAttempts: STEP_ATTEMPTS });
  return runId;
}

export function getRun(runId: number): RunWithSteps | undefined {
  const run = db
    .prepare("SELECT r.*, i.text AS idea FROM runs r JOIN ideas i ON i.id = r.ideaId WHERE r.id = ?")
    .get(runId) as (Run & { idea: string }) | undefined;
  if (!run) return undefined;
  const steps = db.prepare("SELECT * FROM steps WHERE runId = ? ORDER BY position").all(runId) as Step[];
  return { ...run, steps };
}

export function latestRun(ideaId: number) {
  const r = db.prepare("SELECT id FROM runs WHERE ideaId = ? ORDER BY id DESC LIMIT 1").get(ideaId) as
    { id: number } | undefined;
  return r ? getRun(r.id) : null;
}

function context(runId: number, provider: AiProvider): Ctx {
  const run = db.prepare("SELECT ideaId FROM runs WHERE id = ?").get(runId) as { ideaId: number };
  const done = db.prepare("SELECT role, output FROM steps WHERE runId = ? AND status = 'done'").all(runId) as {
    role: Role;
    output: string | null;
  }[];
  return {
    idea: requireIdea(run.ideaId),
    provider,
    outputs: Object.fromEntries(done.filter((d) => d.output).map((d) => [d.role, d.output!])),
  };
}

function promptFor(step: Step, ctx: Ctx) {
  const { idea } = ctx;
  return renderPrompt(step.role, {
    text: idea.text,
    language: idea.language ?? "English",
    tone: idea.tone ?? "natural",
    format: idea.format ? `Brief: ${idea.format}` : "",
    today: todayLabel(),
    channels: channelsText(),
    lessons: lessonsText(),
    voice: voiceText(voiceForIdea(idea)),
    ...ROLE_DEFS[step.role].vars(ctx),
  });
}

/** Applies a reply to a step, marks it done and queues the next step. */
function finishStep(step: Step, ctx: Ctx, reply: string, providerName: string) {
  transaction(() => {
    const { output, summary } = ROLE_DEFS[step.role].apply(ctx, reply);
    db.prepare(
      `UPDATE steps SET status = 'done', output = ?, summary = ?, prompt = NULL, error = NULL, provider = ?,
       finished = ? WHERE id = ?`,
    ).run(output, summary, providerName, now(), step.id);
    db.prepare("UPDATE runs SET status = 'running' WHERE id = ?").run(step.runId);
  });
  enqueue("agent-step", { runId: step.runId }, { maxAttempts: STEP_ATTEMPTS });
}

/** Job handler: runs the next unfinished step of a run. */
export async function runNextStep(runId: number, job: Job) {
  const run = db.prepare("SELECT * FROM runs WHERE id = ?").get(runId) as Run | undefined;
  if (!run || run.status !== "running") return { skipped: `run is ${run?.status ?? "missing"}` };

  const step = db
    .prepare("SELECT * FROM steps WHERE runId = ? AND status <> 'done' ORDER BY position LIMIT 1")
    .get(runId) as Step | undefined;
  if (!step) {
    db.prepare("UPDATE runs SET status = 'done', finished = ? WHERE id = ?").run(now(), runId);
    return { done: true };
  }

  const provider = getProvider();
  const ctx = context(runId, provider);
  const def = ROLE_DEFS[step.role];

  const skip = def.skip?.(ctx);
  if (skip) {
    db.prepare("UPDATE steps SET status = 'done', summary = ?, finished = ? WHERE id = ?").run(
      `Skipped: ${skip}`,
      now(),
      step.id,
    );
    enqueue("agent-step", { runId }, { maxAttempts: STEP_ATTEMPTS });
    return { role: step.role, skipped: skip };
  }

  const prompt = promptFor(step, ctx);
  if (!provider.automatic) {
    transaction(() => {
      db.prepare("UPDATE steps SET status = 'waiting', prompt = ?, provider = 'manual' WHERE id = ?").run(
        prompt,
        step.id,
      );
      db.prepare("UPDATE runs SET status = 'waiting' WHERE id = ?").run(runId);
    });
    return { role: step.role, waiting: true };
  }

  db.prepare("UPDATE steps SET status = 'running', provider = ?, started = ?, error = NULL WHERE id = ?").run(
    provider.name,
    now(),
    step.id,
  );
  try {
    const reply = await provider.complete(prompt, { web: def.web, json: def.json });
    finishStep(step, ctx, reply, provider.name);
    return { role: step.role };
  } catch (e) {
    const message = (e as Error).message;
    if (job.attempts >= job.maxAttempts) {
      transaction(() => {
        db.prepare("UPDATE steps SET status = 'failed', error = ?, finished = ? WHERE id = ?").run(
          message,
          now(),
          step.id,
        );
        db.prepare("UPDATE runs SET status = 'failed', error = ?, finished = ? WHERE id = ?").run(
          `${def.label}: ${message}`,
          now(),
          runId,
        );
      });
    } else {
      db.prepare("UPDATE steps SET status = 'pending', error = ? WHERE id = ?").run(`Retrying: ${message}`, step.id);
    }
    // Plain Error so the queue retries even a bad-format reply (the model may do better next time).
    throw new Error(message);
  }
}

/** Manual provider: the user pasted the AI's reply for a waiting step. */
export function submitReply(stepId: number, reply: string) {
  const step = db.prepare("SELECT * FROM steps WHERE id = ?").get(stepId) as Step | undefined;
  if (!step) throw new HttpError(404, "Step not found.");
  if (step.status !== "waiting") throw new HttpError(400, "This step is not waiting for a reply.");
  if (!reply.trim()) throw new HttpError(400, "Paste the reply first.");
  finishStep(step, context(step.runId, getProvider()), reply, "manual");
}

/** Continue a failed run, or a waiting one after switching to an automatic provider. */
export function resumeRun(runId: number) {
  const run = db.prepare("SELECT * FROM runs WHERE id = ?").get(runId) as Run | undefined;
  if (!run) throw new HttpError(404, "Run not found.");
  if (run.status !== "failed" && run.status !== "waiting") throw new HttpError(400, `The run is ${run.status}.`);
  transaction(() => {
    db.prepare(
      "UPDATE steps SET status = 'pending', error = NULL, prompt = NULL WHERE runId = ? AND status IN ('failed','waiting')",
    ).run(runId);
    db.prepare("UPDATE runs SET status = 'running', error = NULL, finished = NULL WHERE id = ?").run(runId);
  });
  enqueue("agent-step", { runId }, { maxAttempts: STEP_ATTEMPTS });
}
