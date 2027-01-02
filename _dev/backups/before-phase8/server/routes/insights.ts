import { Router } from "express";
import { deletePitch, getPitch, pitchToScript, startPitch, updatePitch } from "../agents/pitch.ts";
import {
  currentActions,
  getReview,
  getWeeklySettings,
  listReviews,
  saveWeeklySettings,
  startReview,
} from "../agents/review.ts";
import { getTask, openTasks, retryTask, submitTaskReply } from "../agents/tasks.ts";
import { bestTimes, mediaKit, posts, recordFollowers, recordMetrics, report } from "../analytics.ts";
import { addEvent, brandDetail, recordPayment, requireBrand } from "../brands.ts";
import { db, transaction } from "../db/index.ts";
import { HttpError, idParam, route } from "../lib/http.ts";

/** Phase 4: analytics, weekly review, AI tasks and the brand CRM. Mounted at /api. */
export const insights = Router();

// ---- Analytics ----

insights.get(
  "/analytics",
  route((req, res) => {
    const days = Number(req.query.days ?? 7);
    if (![7, 14, 30, 90].includes(days)) throw new HttpError(400, "days must be 7, 14, 30 or 90.");
    res.json(report(days));
  }),
);

/** Average views by weekday and hour posted. */
insights.get(
  "/analytics/best-times",
  route((req, res) => {
    const days = Number(req.query.days ?? 90);
    if (![30, 90, 180, 365].includes(days)) throw new HttpError(400, "days must be 30, 90, 180 or 365.");
    res.json(bestTimes(days));
  }),
);

/** Every posted draft with its latest numbers (for entering numbers). */
insights.get(
  "/analytics/posts",
  route((_req, res) => {
    res.json(posts());
  }),
);

insights.put(
  "/drafts/:id/metrics",
  route((req, res) => {
    const id = idParam(req);
    const d = db.prepare("SELECT status FROM drafts WHERE id = ?").get(id) as { status: string } | undefined;
    if (!d) throw new HttpError(404, "Draft not found.");
    if (d.status !== "posted") throw new HttpError(400, "Mark it posted before entering numbers.");
    recordMetrics(id, req.body ?? {});
    res.json({ ok: true });
  }),
);

insights.put(
  "/channels/:id/followers",
  route((req, res) => {
    const { followers, date } = req.body ?? {};
    recordFollowers(idParam(req), Number(followers), date ? String(date) : undefined);
    res.json({ ok: true });
  }),
);

insights.get(
  "/channels/:id/history",
  route((req, res) => {
    res.json(
      db.prepare("SELECT date, followers FROM channel_stats WHERE channelId = ? ORDER BY date").all(idParam(req)),
    );
  }),
);

insights.get(
  "/media-kit",
  route((_req, res) => {
    res.json(mediaKit());
  }),
);

// ---- Weekly review ----

insights.post(
  "/reviews",
  route((_req, res) => {
    res.json(startReview());
  }),
);

insights.get(
  "/reviews",
  route((_req, res) => {
    res.json(listReviews());
  }),
);

insights.get(
  "/reviews/:id",
  route((req, res) => {
    res.json(getReview(idParam(req)));
  }),
);

insights.delete(
  "/reviews/:id",
  route((req, res) => {
    const id = idParam(req);
    transaction(() => {
      db.prepare("DELETE FROM ai_tasks WHERE kind = 'review' AND refId = ?").run(id);
      db.prepare("DELETE FROM reviews WHERE id = ?").run(id);
    });
    res.json({ ok: true });
  }),
);

insights.get(
  "/weekly",
  route((_req, res) => {
    res.json(getWeeklySettings());
  }),
);

insights.put(
  "/weekly",
  route((req, res) => {
    const { enabled, day, time } = req.body ?? {};
    res.json(
      saveWeeklySettings({
        ...(enabled !== undefined && { enabled: Boolean(enabled) }),
        ...(day !== undefined && { day: Number(day) }),
        ...(time !== undefined && { time: String(time) }),
      }),
    );
  }),
);

// ---- Actions (next week's to-dos from a review, or my own) ----

insights.get(
  "/actions",
  route((_req, res) => {
    const own = db.prepare("SELECT * FROM actions WHERE reviewId IS NULL AND done = 0 ORDER BY id").all();
    res.json([...currentActions(), ...(own as [])]);
  }),
);

insights.post(
  "/actions",
  route((req, res) => {
    const text = String(req.body?.text ?? "")
      .trim()
      .slice(0, 300);
    if (!text) throw new HttpError(400, "Write the action first.");
    const r = db.prepare("INSERT INTO actions (text) VALUES (?)").run(text);
    res.json({ id: Number(r.lastInsertRowid) });
  }),
);

insights.patch(
  "/actions/:id",
  route((req, res) => {
    const r = db.prepare("UPDATE actions SET done = ? WHERE id = ?").run(req.body?.done ? 1 : 0, idParam(req));
    if (!r.changes) throw new HttpError(404, "Action not found.");
    res.json({ ok: true });
  }),
);

insights.delete(
  "/actions/:id",
  route((req, res) => {
    db.prepare("DELETE FROM actions WHERE id = ?").run(idParam(req));
    res.json({ ok: true });
  }),
);

// ---- AI tasks (review, pitch) ----

insights.get(
  "/tasks/open",
  route((_req, res) => {
    res.json(openTasks());
  }),
);

insights.get(
  "/tasks/:id",
  route((req, res) => {
    const t = getTask(idParam(req));
    if (!t) throw new HttpError(404, "Task not found.");
    res.json(t);
  }),
);

insights.post(
  "/tasks/:id/reply",
  route((req, res) => {
    submitTaskReply(idParam(req), String(req.body?.reply ?? ""));
    res.json({ ok: true });
  }),
);

insights.post(
  "/tasks/:id/retry",
  route((req, res) => {
    retryTask(idParam(req));
    res.json({ ok: true });
  }),
);

// ---- Brand CRM ----

insights.get(
  "/brands/:id/detail",
  route((req, res) => {
    res.json(brandDetail(idParam(req)));
  }),
);

insights.post(
  "/brands/:id/events",
  route((req, res) => {
    const { kind, text, date } = req.body ?? {};
    res.json({
      id: addEvent(idParam(req), String(kind ?? "note"), String(text ?? ""), date ? String(date) : undefined),
    });
  }),
);

insights.delete(
  "/brand-events/:id",
  route((req, res) => {
    db.prepare("DELETE FROM brand_events WHERE id = ?").run(idParam(req));
    res.json({ ok: true });
  }),
);

insights.post(
  "/brands/:id/payments",
  route((req, res) => {
    res.json({ id: recordPayment(idParam(req), req.body ?? {}) });
  }),
);

insights.post(
  "/brands/:id/pitches",
  route((req, res) => {
    const id = idParam(req);
    requireBrand(id);
    res.json(startPitch(id, String(req.body?.brief ?? "")));
  }),
);

insights.get(
  "/pitches/:id",
  route((req, res) => {
    res.json(getPitch(idParam(req)));
  }),
);

insights.patch(
  "/pitches/:id",
  route((req, res) => {
    updatePitch(idParam(req), req.body ?? {});
    res.json({ ok: true });
  }),
);

insights.post(
  "/pitches/:id/script",
  route((req, res) => {
    res.json({ scriptId: pitchToScript(idParam(req)) });
  }),
);

insights.delete(
  "/pitches/:id",
  route((req, res) => {
    deletePitch(idParam(req));
    res.json({ ok: true });
  }),
);
