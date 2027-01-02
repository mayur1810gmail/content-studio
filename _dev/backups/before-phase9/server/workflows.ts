import type { Workflow, WorkflowRun, WorkflowStep, WorkflowStepType, WorkflowTrigger } from "../shared/types.ts";
import { pickIdeas } from "./agents/daily.ts";
import { startRun } from "./agents/chain.ts";
import { createTask, onTaskFinished } from "./agents/tasks.ts";
import { approveScript, createAd, getAd } from "./ads.ts";
import { todayLocal } from "./context.ts";
import { db, now } from "./db/index.ts";
import { requireIdea } from "./drafts.ts";
import { enqueue } from "./jobs/queue.ts";
import { HttpError } from "./lib/http.ts";
import { draftsPrompt } from "./prompts.ts";
import { createPost } from "./posts.ts";
import { createRepurpose } from "./repurpose.ts";
import { scheduleIdea } from "./slots.ts";

/**
 * Phase 7: workflows (custom automations, n8n-style but simple). A workflow
 * is a trigger plus an ordered list of steps. Each run keeps a small context
 * (ideaId, adId, postId…) that later steps use. A step that needs the AI or
 * you waits, and the run carries on by itself when that is done.
 *
 * Safety: no step publishes, approves or spends money. AI steps use the
 * engine picked in the app (paid engines stay locked without ALLOW_PAID_AI).
 */

export const STEP_TYPES: Record<
  WorkflowStepType,
  {
    label: string;
    help: string;
    options: { key: string; label: string; kind: "text" | "number" | "select" | "bool"; choices?: string[] }[];
  }
> = {
  "new-idea": {
    label: "Add an idea",
    help: "Starts the run with this idea text.",
    options: [{ key: "text", label: "Idea", kind: "text" }],
  },
  "pick-idea": {
    label: "Pick the best idea",
    help: "Highest-scored new idea that the team hasn't worked on.",
    options: [],
  },
  "write-drafts": { label: "Write drafts (quick)", help: "One AI call writes drafts for every platform.", options: [] },
  "agent-team": {
    label: "Run the agent team",
    help: "Research → script → scenes → captions → plan, one step at a time.",
    options: [],
  },
  "make-ad": {
    label: "Make an ad video plan",
    help: "Script and style guide for an ad about the idea. Optionally approve the script and plan the scenes too.",
    options: [
      { key: "product", label: "Product or brand", kind: "text" },
      { key: "seconds", label: "Length", kind: "select", choices: ["15", "30", "45", "60"] },
      { key: "format", label: "Format", kind: "select", choices: ["9:16", "16:9", "1:1"] },
      { key: "language", label: "Language", kind: "select", choices: ["English", "Hindi", "Hinglish"] },
      { key: "planScenes", label: "Also plan the scenes", kind: "bool" },
    ],
  },
  "make-post": {
    label: "Make a social post",
    help: "Plans a carousel (or single post / thread / story) about the idea.",
    options: [
      { key: "kind", label: "Type", kind: "select", choices: ["carousel", "single", "thread", "story"] },
      { key: "slides", label: "Slides", kind: "number" },
      { key: "language", label: "Language", kind: "select", choices: ["English", "Hindi", "Hinglish"] },
    ],
  },
  repurpose: {
    label: "Repurpose",
    help: "Turns the run's ad, post or idea into other formats (drafts).",
    options: [
      {
        key: "targets",
        label: "Formats (comma separated: short, reel, linkedin, xthread, carousel, newsletter, facebook, podcast)",
        kind: "text",
      },
      { key: "language", label: "Language", kind: "select", choices: ["same", "English", "Hindi", "Hinglish"] },
    ],
  },
  schedule: {
    label: "Schedule the drafts",
    help: "Puts the idea's unscheduled drafts on free days (at most 2 a day, at your best time).",
    options: [],
  },
  approve: {
    label: "(not allowed) Approve",
    help: "Workflows never approve: you always approve before anything is posted.",
    options: [],
  },
  note: {
    label: "Leave a note",
    help: "Writes a line in the run log (e.g. 'Ready for review').",
    options: [{ key: "text", label: "Note", kind: "text" }],
  },
};

type Row = {
  id: number;
  name: string;
  enabled: number;
  trigger: string;
  steps: string;
  lastRun: string | null;
  created: string;
};
type RunRow = Omit<WorkflowRun, "ctx" | "log"> & { ctx: string; log: string };
const parse = <T>(s: string | null, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};
const toWf = (r: Row): Workflow => ({
  id: r.id,
  name: r.name,
  enabled: !!r.enabled,
  trigger: parse<WorkflowTrigger>(r.trigger, { type: "manual" }),
  steps: parse<WorkflowStep[]>(r.steps, []),
  lastRun: r.lastRun,
  created: r.created,
});
const toRun = (r: RunRow): WorkflowRun => ({ ...r, ctx: parse(r.ctx, {}), log: parse(r.log, []) });

export const listWorkflows = () => (db.prepare("SELECT * FROM workflows ORDER BY id").all() as Row[]).map(toWf);
export function getWorkflow(id: number): Workflow {
  const r = db.prepare("SELECT * FROM workflows WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Workflow not found.");
  return toWf(r);
}
export const listRuns = (workflowId?: number) =>
  (
    (workflowId
      ? db.prepare("SELECT * FROM workflow_runs WHERE workflowId = ? ORDER BY id DESC LIMIT 30").all(workflowId)
      : db.prepare("SELECT * FROM workflow_runs ORDER BY id DESC LIMIT 30").all()) as RunRow[]
  ).map(toRun);
export function getWorkflowRun(id: number) {
  const r = db.prepare("SELECT * FROM workflow_runs WHERE id = ?").get(id) as RunRow | undefined;
  if (!r) throw new HttpError(404, "Run not found.");
  return toRun(r);
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanTrigger(x: any): WorkflowTrigger {
  switch (x?.type) {
    case "daily":
      return { type: "daily", time: TIME.test(x.time) ? x.time : "09:00" };
    case "weekly":
      return {
        type: "weekly",
        day: Number.isInteger(Number(x.day)) ? Math.min(6, Math.max(0, Number(x.day))) : 1,
        time: TIME.test(x.time) ? x.time : "09:00",
      };
    case "idea-added":
      return { type: "idea-added" };
    default:
      return { type: "manual" };
  }
}
function cleanSteps(x: unknown): WorkflowStep[] {
  const list = Array.isArray(x) ? x : [];
  if (!list.length || list.length > 12) throw new HttpError(400, "A workflow needs 1 to 12 steps.");
  return list.map((s: any, i) => {
    const type = s?.type as WorkflowStepType;
    if (!STEP_TYPES[type]) throw new HttpError(400, `Step ${i + 1}: unknown step.`);
    if (type === "approve")
      throw new HttpError(400, "Workflows can't approve posts: you always approve before anything is posted.");
    const options: WorkflowStep["options"] = {};
    for (const o of STEP_TYPES[type].options) {
      const v = s?.options?.[o.key];
      if (v === undefined || v === "") continue;
      options[o.key] =
        o.kind === "number" ? Number(v) : o.kind === "bool" ? v === true || v === "true" : String(v).slice(0, 500);
    }
    return { type, options };
  });
}

export function saveWorkflow(body: any, id?: number): Workflow {
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) throw new HttpError(400, "Name the workflow.");
  const trigger = cleanTrigger(body?.trigger);
  const steps = cleanSteps(body?.steps);
  const enabled = body?.enabled ? 1 : 0;
  if (id) {
    getWorkflow(id);
    db.prepare("UPDATE workflows SET name = ?, enabled = ?, trigger = ?, steps = ? WHERE id = ?").run(
      name,
      enabled,
      JSON.stringify(trigger),
      JSON.stringify(steps),
      id,
    );
    return getWorkflow(id);
  }
  const r = db
    .prepare("INSERT INTO workflows (name, enabled, trigger, steps) VALUES (?, ?, ?, ?)")
    .run(name, enabled, JSON.stringify(trigger), JSON.stringify(steps));
  return getWorkflow(Number(r.lastInsertRowid));
}

export function deleteWorkflow(id: number) {
  getWorkflow(id);
  db.prepare("DELETE FROM workflows WHERE id = ?").run(id);
}

/** Starts a run. ctx can carry an idea (e.g. the "idea added" trigger). */
export function startWorkflow(id: number, source = "manual", ctx: Record<string, unknown> = {}): number {
  const wf = getWorkflow(id);
  const busy = db
    .prepare("SELECT 1 FROM workflow_runs WHERE workflowId = ? AND status IN ('queued','running','waiting')")
    .get(id);
  if (busy) throw new HttpError(400, "This workflow is already running.");
  const r = db
    .prepare("INSERT INTO workflow_runs (workflowId, ctx, source, log) VALUES (?, ?, ?, ?)")
    .run(id, JSON.stringify(ctx), source, JSON.stringify([{ at: now(), text: `Started (${source}): ${wf.name}` }]));
  db.prepare("UPDATE workflows SET lastRun = ? WHERE id = ?").run(now(), id);
  const runId = Number(r.lastInsertRowid);
  enqueue("workflow-step", { runId }, { maxAttempts: 1 });
  return runId;
}

function update(run: WorkflowRun, fields: Partial<Record<keyof RunRow, unknown>>, line?: string) {
  const log = line ? [...run.log, { at: now(), text: line }].slice(-100) : run.log;
  const all = { ...fields, log: JSON.stringify(log) } as Record<string, unknown>;
  const keys = Object.keys(all);
  db.prepare(`UPDATE workflow_runs SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(
    ...keys.map((k) => (all[k] === undefined ? null : (all[k] as string | number | null))),
    run.id,
  );
}

type StepResult = { ctx?: Record<string, unknown>; line: string; wait?: { kind: "task" | "run"; id: number } };

const ideaText = (ctx: Record<string, unknown>) => {
  if (!ctx.ideaId) throw new HttpError(400, "No idea yet: start with 'Add an idea' or 'Pick the best idea'.");
  return requireIdea(Number(ctx.ideaId));
};

async function runStep(step: WorkflowStep, ctx: Record<string, unknown>): Promise<StepResult> {
  const o = step.options;
  switch (step.type) {
    case "new-idea": {
      const text = String(o.text ?? "").trim();
      if (!text) throw new HttpError(400, "The 'Add an idea' step has no text.");
      const id = Number(db.prepare("INSERT INTO ideas (text) VALUES (?)").run(text.slice(0, 2000)).lastInsertRowid);
      return { ctx: { ideaId: id }, line: `Idea added: ${text.slice(0, 60)}` };
    }
    case "pick-idea": {
      const [best] = pickIdeas(1);
      if (!best) throw new HttpError(400, "No new ideas to pick. Add some in Ideas.");
      return { ctx: { ideaId: best.id }, line: `Picked idea: ${best.text.slice(0, 60)}` };
    }
    case "write-drafts": {
      const idea = ideaText(ctx);
      const taskId = createTask("drafts", idea.id, draftsPrompt(idea));
      return { line: "Writing drafts for every platform…", wait: { kind: "task", id: taskId } };
    }
    case "agent-team": {
      const idea = ideaText(ctx);
      const runId = startRun(idea.id, "manual");
      return { ctx: { agentRunId: runId }, line: "Agent team started.", wait: { kind: "run", id: runId } };
    }
    case "make-ad": {
      const idea = ideaText(ctx);
      const ad = createAd({
        brief: {
          product: String(o.product || idea.text.slice(0, 80)),
          idea: idea.text,
          seconds: Number(o.seconds) || 30,
          format: String(o.format || "9:16"),
          language: String(o.language || idea.language || "English"),
        },
      });
      return {
        ctx: { adId: ad.id, planScenes: !!o.planScenes },
        line: `Ad started: ${ad.title}`,
        wait: { kind: "task", id: ad.task!.id },
      };
    }
    case "make-post": {
      const idea = ideaText(ctx);
      const p = createPost({
        brief: {
          topic: idea.text,
          kind: o.kind || "carousel",
          slides: o.slides || 6,
          language: o.language || idea.language || "English",
        },
        ideaId: idea.id,
      });
      return { ctx: { postId: p.id }, line: `Post planned: ${p.title}`, wait: { kind: "task", id: p.task!.id } };
    }
    case "repurpose": {
      const targets = String(o.targets || "short,linkedin,xthread")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const source = ctx.adId
        ? { kind: "ad", id: ctx.adId }
        : ctx.postId
          ? { kind: "post", id: ctx.postId }
          : { kind: "text", text: ideaText(ctx).text + "\n\n(Idea to expand into content.)" };
      const r = createRepurpose({ source, targets, language: o.language || "same" });
      return {
        ctx: { repurposeId: r.id, ideaId: ctx.ideaId ?? r.ideaId },
        line: `Repurposing into ${targets.join(", ")}…`,
        wait: { kind: "task", id: r.task!.id },
      };
    }
    case "schedule": {
      const idea = ideaText(ctx);
      const n = scheduleIdea(idea.id);
      return { line: n ? `Scheduled ${n} draft(s). Approve them before they can be posted.` : "Nothing to schedule." };
    }
    case "note":
      return { line: `Note: ${String(o.text ?? "").slice(0, 200)}` };
    default:
      throw new HttpError(400, "Workflows can't approve posts.");
  }
}

/** Job handler: runs the current step of a run. */
export async function runWorkflowStep(runId: number) {
  let run = getWorkflowRun(runId);
  if (run.status === "done" || run.status === "failed" || run.status === "waiting") return { skipped: run.status };
  const wf = getWorkflow(run.workflowId);
  if (run.step >= wf.steps.length) {
    update(run, { status: "done", finished: now() }, "Finished.");
    return { done: true };
  }
  update(run, { status: "running" });
  run = getWorkflowRun(runId);
  const step = wf.steps[run.step];
  try {
    const r = await runStep(step, run.ctx);
    const ctx = { ...run.ctx, ...(r.ctx ?? {}) };
    if (r.wait) {
      update(
        run,
        { status: "waiting", ctx: JSON.stringify(ctx), waitKind: r.wait.kind, waitId: r.wait.id },
        `Step ${run.step + 1}: ${r.line}`,
      );
      checkRun(getWorkflowRun(runId)); // an automatic engine may already be done
    } else {
      update(
        run,
        { status: "queued", ctx: JSON.stringify(ctx), step: run.step + 1 },
        `Step ${run.step + 1}: ${r.line}`,
      );
      enqueue("workflow-step", { runId }, { maxAttempts: 1 });
    }
    return { step: run.step };
  } catch (e) {
    update(
      run,
      { status: "failed", error: (e as Error).message.slice(0, 500), finished: now() },
      `Step ${run.step + 1} failed: ${(e as Error).message}`,
    );
    return { failed: (e as Error).message };
  }
}

/** Moves a waiting run on once its AI task or agent run has finished. */
function checkRun(run: WorkflowRun) {
  if (run.status !== "waiting" || !run.waitId) return;
  const row =
    run.waitKind === "run"
      ? (db.prepare("SELECT status, error FROM runs WHERE id = ?").get(run.waitId) as
          { status: string; error: string | null } | undefined)
      : (db.prepare("SELECT status, error FROM ai_tasks WHERE id = ?").get(run.waitId) as
          { status: string; error: string | null } | undefined);
  if (!row)
    return update(
      run,
      { status: "failed", error: "The step's work was deleted.", finished: now() },
      "Stopped: the step's work was deleted.",
    );
  if (row.status === "failed" && !/Retrying/.test(row.error ?? ""))
    return update(run, { status: "failed", error: row.error, finished: now() }, `Stopped: ${row.error}`);
  if (row.status !== "done") return;

  // "Make an ad" can go one step further: approve the script and plan the scenes.
  const ctx = run.ctx;
  if (run.waitKind === "task" && ctx.adId && ctx.planScenes && !ctx.scenesPlanned) {
    try {
      approveScript(Number(ctx.adId), {});
      const ad = getAd(Number(ctx.adId));
      update(
        run,
        { ctx: JSON.stringify({ ...ctx, scenesPlanned: true }), waitId: ad.task!.id },
        "Script approved by the workflow (you can still edit it); planning scenes…",
      );
      return;
    } catch (e) {
      return update(
        run,
        { status: "failed", error: (e as Error).message, finished: now() },
        `Stopped: ${(e as Error).message}`,
      );
    }
  }
  update(run, { status: "queued", step: run.step + 1, waitKind: null, waitId: null }, `Step ${run.step + 1} done.`);
  enqueue("workflow-step", { runId: run.id }, { maxAttempts: 1 });
}

export function checkWaitingRuns() {
  for (const r of db.prepare("SELECT * FROM workflow_runs WHERE status = 'waiting'").all() as RunRow[])
    checkRun(toRun(r));
}

/** now() is UTC; triggers compare local calendar days. */
const localDate = (utc: string) => new Date(utc.replace(" ", "T") + "Z").toLocaleDateString("en-CA");

/** Triggers: time-based ones, checked every few seconds while the app runs. */
function dueWorkflows() {
  const d = new Date();
  const today = todayLocal();
  const hhmm = d.toTimeString().slice(0, 5);
  for (const wf of listWorkflows()) {
    if (!wf.enabled) continue;
    const t = wf.trigger;
    if (t.type !== "daily" && t.type !== "weekly") continue;
    if (t.type === "weekly" && d.getDay() !== t.day) continue;
    if (hhmm < t.time || (wf.lastRun && localDate(wf.lastRun) === today)) continue;
    try {
      startWorkflow(wf.id, t.type);
    } catch {
      // already running: try again next check
    }
  }
}

/** "When an idea is added" workflows. */
export function onIdeaAdded(ideaId: number) {
  for (const wf of listWorkflows())
    if (wf.enabled && wf.trigger.type === "idea-added")
      try {
        startWorkflow(wf.id, "idea added", { ideaId });
      } catch {
        // already running
      }
}

export function startWorkflowTimer() {
  onTaskFinished(() => setImmediate(checkWaitingRuns));
  const ms = Math.max(200, Number(process.env.WORKFLOW_CHECK_MS) || 15000);
  setInterval(() => {
    try {
      checkWaitingRuns();
      dueWorkflows();
    } catch (e) {
      console.error("Workflow check failed:", (e as Error).message);
    }
  }, ms).unref();
}

/** A few ready-made workflows to start from (created disabled). */
export const TEMPLATES: { name: string; trigger: WorkflowTrigger; steps: WorkflowStep[] }[] = [
  {
    name: "Daily post from my best idea",
    trigger: { type: "daily", time: "09:00" },
    steps: [
      { type: "pick-idea", options: {} },
      { type: "write-drafts", options: {} },
      { type: "schedule", options: {} },
      { type: "note", options: { text: "Drafts ready: approve them in Publish." } },
    ],
  },
  {
    name: "Weekly carousel + repurpose",
    trigger: { type: "weekly", day: 1, time: "10:00" },
    steps: [
      { type: "pick-idea", options: {} },
      { type: "make-post", options: { kind: "carousel", slides: 6 } },
      { type: "repurpose", options: { targets: "linkedin,xthread,short", language: "same" } },
      { type: "schedule", options: {} },
    ],
  },
  {
    name: "New idea → full agent team",
    trigger: { type: "idea-added" },
    steps: [
      { type: "agent-team", options: {} },
      { type: "note", options: { text: "Agent team finished: check Studio." } },
    ],
  },
  {
    name: "Ad kit from an idea",
    trigger: { type: "manual" },
    steps: [
      { type: "pick-idea", options: {} },
      { type: "make-ad", options: { seconds: "30", format: "9:16", planScenes: true } },
      { type: "repurpose", options: { targets: "reel,linkedin,facebook" } },
    ],
  },
];
