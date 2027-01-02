import { Router } from "express";
import { getRun, latestRun, resumeRun, startRun, submitReply } from "../agents/chain.ts";
import { getDailySettings, pickIdeas, saveDailySettings } from "../agents/daily.ts";
import { applyScores, scorePrompt } from "../agents/scoring.ts";
import { db } from "../db/index.ts";
import { enqueue } from "../jobs/queue.ts";
import { HttpError, idParam, route } from "../lib/http.ts";
import { getProvider } from "../providers/index.ts";

/** Agent team, idea scoring and daily drafts. Mounted at /api. */
export const agents = Router();

// ---- Agent team runs ----

agents.post(
  "/ideas/:id/run",
  route((req, res) => {
    res.json({ runId: startRun(idParam(req)) });
  }),
);

agents.get(
  "/ideas/:id/run",
  route((req, res) => {
    res.json(latestRun(idParam(req)));
  }),
);

/** Recent runs with their steps (Automation page). Prompts and outputs left out to keep it small. */
agents.get(
  "/runs",
  route((_req, res) => {
    const runs = db
      .prepare("SELECT r.*, i.text AS idea FROM runs r JOIN ideas i ON i.id = r.ideaId ORDER BY r.id DESC LIMIT 30")
      .all() as { id: number }[];
    const steps = db.prepare(
      "SELECT id, runId, position, role, status, summary, error, provider, started, finished FROM steps WHERE runId = ? ORDER BY position",
    );
    res.json(runs.map((r) => ({ ...r, steps: steps.all(r.id) })));
  }),
);

agents.get(
  "/runs/:id",
  route((req, res) => {
    const run = getRun(idParam(req));
    if (!run) throw new HttpError(404, "Run not found.");
    res.json(run);
  }),
);

agents.post(
  "/runs/:id/resume",
  route((req, res) => {
    resumeRun(idParam(req));
    res.json({ ok: true });
  }),
);

agents.post(
  "/steps/:id/reply",
  route((req, res) => {
    submitReply(idParam(req), String(req.body?.reply ?? ""));
    res.json({ ok: true });
  }),
);

// ---- Idea scoring ----

agents.post(
  "/scoring",
  route((_req, res) => {
    if (!getProvider().automatic) throw new HttpError(400, "No automatic AI provider. Use copy and paste to score.");
    res.json({ jobId: enqueue("score-ideas", {}, { maxAttempts: 2 }) });
  }),
);

agents.get(
  "/scoring/prompt",
  route((_req, res) => {
    res.json(scorePrompt()); // null when every idea is scored
  }),
);

agents.post(
  "/scoring/reply",
  route((req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || !ids.every(Number.isInteger)) throw new HttpError(400, "Missing idea ids.");
    res.json({ scored: applyScores(String(req.body?.reply ?? ""), ids) });
  }),
);

// ---- Daily drafts ----

agents.get(
  "/daily",
  route((_req, res) => {
    const settings = getDailySettings();
    res.json({ settings, next: pickIdeas(settings.count) });
  }),
);

agents.put(
  "/daily",
  route((req, res) => {
    const { enabled, time, count } = req.body ?? {};
    res.json(
      saveDailySettings({
        ...(enabled !== undefined && { enabled: Boolean(enabled) }),
        ...(time !== undefined && { time: String(time) }),
        ...(count !== undefined && { count: Number(count) }),
      }),
    );
  }),
);

agents.post(
  "/daily/run",
  route((_req, res) => {
    res.json({ jobId: enqueue("daily", { source: "manual" }, { maxAttempts: 1 }) });
  }),
);
