import { rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import express, { Router } from "express";
import { IDEA_STATUSES } from "../../shared/types.ts";
import { db, transaction } from "../db/index.ts";
import { parseReply, requireIdea, saveGenerated } from "../drafts.ts";
import { enqueue } from "../jobs/queue.ts";
import { HttpError, idParam, route } from "../lib/http.ts";
import { draftsPrompt } from "../prompts.ts";
import { getProvider } from "../providers/index.ts";
import { matchVoice } from "../voices.ts";
import { onIdeaAdded } from "../workflows.ts";

export const ideas = Router();

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

ideas.get(
  "/",
  route((_req, res) => {
    res.json(db.prepare("SELECT * FROM ideas ORDER BY id DESC").all());
  }),
);

ideas.post(
  "/",
  route((req, res) => {
    const text = str(req.body?.text);
    if (!text) throw new HttpError(400, "Type an idea first.");
    const r = db
      .prepare("INSERT INTO ideas (text, language, tone, format, voiceId) VALUES (?, ?, ?, ?, ?)")
      .run(
        text,
        str(req.body.language),
        str(req.body.tone),
        str(req.body.format),
        Number(req.body.voiceId) || matchVoice(text),
      );
    onIdeaAdded(Number(r.lastInsertRowid));
    res.json({ id: Number(r.lastInsertRowid) });
  }),
);

/** Idea inbox: paste many ideas at once, one per line. */
ideas.post(
  "/bulk",
  route((req, res) => {
    const lines = String(req.body?.text ?? "")
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
      .filter((l) => l.length > 2)
      .slice(0, 100);
    if (!lines.length) throw new HttpError(400, "Paste at least one idea, one per line.");
    const add = db.prepare("INSERT INTO ideas (text, language, tone, voiceId) VALUES (?, ?, ?, ?)");
    const voice = Number(req.body.voiceId) || null;
    transaction(() =>
      lines.forEach((l) => add.run(l, str(req.body.language), str(req.body.tone), voice ?? matchVoice(l))),
    );
    res.json({ added: lines.length });
  }),
);

/** Edit text, score, tags or status (e.g. archive). */
ideas.patch(
  "/:id",
  route((req, res) => {
    const id = idParam(req);
    requireIdea(id);
    const { text, score, tags, status, voiceId } = req.body ?? {};
    if (voiceId !== undefined) db.prepare("UPDATE ideas SET voiceId = ? WHERE id = ?").run(Number(voiceId) || null, id);
    if (status !== undefined && !IDEA_STATUSES.includes(status)) {
      throw new HttpError(400, `status must be one of: ${IDEA_STATUSES.join(", ")}.`);
    }
    if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => typeof t === "string"))) {
      throw new HttpError(400, "tags must be a list of words.");
    }
    if (score !== undefined && score !== null && !(Number.isInteger(score) && score >= 0 && score <= 100)) {
      throw new HttpError(400, "score must be a whole number from 0 to 100.");
    }
    db.prepare(
      `UPDATE ideas SET text = COALESCE(?, text), score = CASE WHEN ? THEN ? ELSE score END,
       tags = COALESCE(?, tags), status = COALESCE(?, status) WHERE id = ?`,
    ).run(str(text), score !== undefined ? 1 : 0, score ?? null, tags ? JSON.stringify(tags) : null, str(status), id);
    res.json({ ok: true });
  }),
);

ideas.delete(
  "/:id",
  route((req, res) => {
    const id = idParam(req);
    const files = db.prepare("SELECT file FROM assets WHERE ideaId = ?").all(id) as { file: string }[];
    transaction(() => {
      db.prepare("DELETE FROM assets WHERE ideaId = ?").run(id);
      db.prepare("DELETE FROM ideas WHERE id = ?").run(id); // drafts, versions, schedule, metrics cascade
    });
    for (const f of files) rmSync(`data/assets/${f.file}`, { force: true });
    res.json({ ok: true });
  }),
);

ideas.get(
  "/:id/prompt",
  route((req, res) => {
    res.json({ prompt: draftsPrompt(requireIdea(idParam(req))) });
  }),
);

ideas.get(
  "/:id/drafts",
  route((req, res) => {
    res.json(db.prepare("SELECT * FROM drafts WHERE ideaId = ? ORDER BY id").all(idParam(req)));
  }),
);

/** Manual provider: save a reply pasted from a chat. */
ideas.post(
  "/:id/drafts",
  route((req, res) => {
    const idea = requireIdea(idParam(req));
    res.json(saveGenerated(idea.id, parseReply(String(req.body?.reply ?? ""))));
  }),
);

/** Automatic providers: queue a background job. Poll /api/jobs/:jobId for the result. */
ideas.post(
  "/:id/generate",
  route((req, res) => {
    const idea = requireIdea(idParam(req));
    if (!getProvider().automatic) {
      throw new HttpError(400, "No automatic AI provider is set. Use copy and paste, or set AI_PROVIDER in .env.");
    }
    const jobId = enqueue("generate-drafts", { ideaId: idea.id }, { maxAttempts: 2 });
    res.json({ jobId });
  }),
);

ideas.get(
  "/:id/assets",
  route((req, res) => {
    res.json(db.prepare("SELECT * FROM assets WHERE ideaId = ? ORDER BY id").all(idParam(req)));
  }),
);

const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

ideas.post(
  "/:id/assets",
  express.raw({ type: Object.keys(IMAGE_TYPES), limit: "15mb" }),
  route((req, res) => {
    const idea = requireIdea(idParam(req));
    const ext = IMAGE_TYPES[String(req.headers["content-type"])];
    if (!ext || !Buffer.isBuffer(req.body) || !req.body.length)
      throw new HttpError(400, "Use a PNG, JPG or WebP image.");
    const file = `${randomUUID()}.${ext}`;
    writeFileSync(`data/assets/${file}`, req.body);
    db.prepare("INSERT INTO assets (ideaId, file, kind, created) VALUES (?, ?, 'image', CURRENT_TIMESTAMP)").run(
      idea.id,
      file,
    );
    res.json({ ok: true });
  }),
);
