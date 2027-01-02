import { extra, removeIdea } from "./extra.ts";
try { process.loadEnvFile(); } catch {}
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import express from "express";
import { db } from "./db.ts";
import { buildPrompt, parseReply, gemini } from "./provider.ts";
import type { Idea } from "../shared/types.ts";

const app = express();
app.use(express.json({ limit: "1mb" }));
const idea = (id: string) => db.prepare("SELECT * FROM ideas WHERE id=?").get(Number(id)) as unknown as Idea | undefined;

app.get("/api/ideas", (_q, res) => { res.json(db.prepare("SELECT * FROM ideas ORDER BY id DESC").all()); });
app.post("/api/ideas", (req, res) => {
  const { text, language, format } = req.body;
  if (!text?.trim()) { res.status(400).json({ error: "Type an idea first." }); return; }
  const r = db.prepare("INSERT INTO ideas (text,language,format) VALUES (?,?,?)").run(text.trim(), language, format);
  res.json({ id: Number(r.lastInsertRowid) });
});
app.get("/api/ideas/:id/prompt", (req, res) => {
  const i = idea(req.params.id);
  if (!i) { res.sendStatus(404); return; }
  res.json({ prompt: buildPrompt(i) });
});
app.get("/api/ideas/:id/drafts", (req, res) => { res.json(db.prepare("SELECT * FROM drafts WHERE ideaId=?").all(Number(req.params.id))); });
app.post("/api/ideas/:id/drafts", (req, res) => {
  if (!idea(req.params.id)) { res.sendStatus(404); return; }
  try {
    const add = db.prepare("INSERT INTO drafts (ideaId,platform,title,body) VALUES (?,?,?,?)");
    const list = parseReply(String(req.body.reply));
    db.prepare("DELETE FROM drafts WHERE ideaId=? AND status=?").run(Number(req.params.id), "draft");
    for (const d of list) add.run(Number(req.params.id), d.platform, d.title, d.body);
    res.json({ ok: true });
  } catch { res.status(400).json({ error: "Could not read that reply. Paste the whole answer." }); }
});
app.patch("/api/drafts/:id", (req, res) => {
  const { body, status } = req.body;
  db.prepare("UPDATE drafts SET body=COALESCE(?,body), status=COALESCE(?,status) WHERE id=?").run(body ?? null, status ?? null, Number(req.params.id));
  res.json({ ok: true });
});
app.use("/api/files", express.static("data/assets"));
app.get("/api/ideas/:id/assets", (req, res) => { res.json(db.prepare("SELECT * FROM assets WHERE ideaId=?").all(Number(req.params.id))); });
app.post("/api/ideas/:id/assets", express.raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: "15mb" }), (req, res) => {
  if (!idea(req.params.id) || !Buffer.isBuffer(req.body)) { res.status(400).json({ error: "Use a PNG, JPG or WebP image." }); return; }
  mkdirSync("data/assets", { recursive: true });
  const file = `${randomUUID()}.${String(req.headers["content-type"]).split("/")[1]}`;
  writeFileSync(`data/assets/${file}`, req.body);
  db.prepare("INSERT INTO assets (ideaId,file) VALUES (?,?)").run(Number(req.params.id), file);
  res.json({ ok: true });
});
app.post("/api/ideas/:id/generate", async (req, res) => {
  const i = idea(req.params.id);
  if (!i) { res.sendStatus(404); return; }
  try {
    const list = parseReply(await gemini(buildPrompt(i)));
    db.prepare("DELETE FROM drafts WHERE ideaId=? AND status=?").run(i.id, "draft");
    const add = db.prepare("INSERT INTO drafts (ideaId,platform,title,body) VALUES (?,?,?,?)");
    for (const d of list) add.run(i.id, d.platform, d.title, d.body);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: (e as Error).message }); }
});
extra(app);
removeIdea(app);
app.listen(3001, "127.0.0.1", () => console.log("API on http://127.0.0.1:3001"));
