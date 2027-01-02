import { Router } from "express";
import { DRAFT_STATUSES } from "../../shared/types.ts";
import { db, transaction } from "../db/index.ts";
import { recordMetrics } from "../analytics.ts";
import { updateDraft } from "../drafts.ts";
import { HttpError, idParam, route } from "../lib/http.ts";

export const drafts = Router();

/** Every draft with its idea text, scheduled date and latest recorded views. */
drafts.get(
  "/",
  route((_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT d.*, i.text AS idea, s.date AS date, s.time AS time,
             (SELECT m.views FROM metrics m WHERE m.draftId = d.id ORDER BY m.recorded DESC, m.id DESC LIMIT 1) AS views
           FROM drafts d
           JOIN ideas i ON i.id = d.ideaId
           LEFT JOIN schedule s ON s.draftId = d.id
           ORDER BY d.id DESC`,
        )
        .all(),
    );
  }),
);

drafts.patch(
  "/:id",
  route((req, res) => {
    const { title, body, status } = req.body ?? {};
    if (status !== undefined && !DRAFT_STATUSES.includes(status)) {
      throw new HttpError(400, `status must be one of: ${DRAFT_STATUSES.join(", ")}.`);
    }
    if ((title !== undefined && typeof title !== "string") || (body !== undefined && typeof body !== "string")) {
      throw new HttpError(400, "title and body must be text.");
    }
    updateDraft(idParam(req), { title, body, status });
    res.json({ ok: true });
  }),
);

/**
 * Schedule date and view count. An empty date removes the draft from the
 * calendar; views are recorded as today's metric.
 */
drafts.patch(
  "/:id/plan",
  route((req, res) => {
    const id = idParam(req);
    if (!db.prepare("SELECT 1 FROM drafts WHERE id = ?").get(id)) throw new HttpError(404, "Draft not found.");
    const { date, views, time } = req.body ?? {};
    if (time !== undefined && time !== "" && time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time))) {
      throw new HttpError(400, "time must look like 19:30.");
    }
    if (date !== undefined && date !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      throw new HttpError(400, "date must look like 2027-01-31.");
    }
    if (views !== undefined && !(Number.isInteger(views) && views >= 0)) {
      throw new HttpError(400, "views must be a whole number.");
    }
    transaction(() => {
      if (date === "" || date === null) db.prepare("DELETE FROM schedule WHERE draftId = ?").run(id);
      else if (date !== undefined) {
        db.prepare(
          "INSERT INTO schedule (draftId, date) VALUES (?, ?) ON CONFLICT(draftId) DO UPDATE SET date = excluded.date",
        ).run(id, date);
      }
      if (time !== undefined) {
        const r = db.prepare("UPDATE schedule SET time = ? WHERE draftId = ?").run(time || null, id);
        if (!r.changes && time) throw new HttpError(400, "Pick a date before a time.");
      }
      if (views !== undefined) recordMetrics(id, { views });
    });
    res.json({ ok: true });
  }),
);

drafts.get(
  "/:id/versions",
  route((req, res) => {
    res.json(db.prepare("SELECT * FROM versions WHERE draftId = ? ORDER BY id DESC").all(idParam(req)));
  }),
);
