import { rmSync } from "node:fs";
import type { Express } from "express";
import { db } from "./db.ts";
export function extra(app: Express) {
  app.get("/api/drafts", (_q, res) => { res.json(db.prepare("SELECT d.*, i.text AS idea FROM drafts d JOIN ideas i ON i.id=d.ideaId ORDER BY d.id DESC").all()); });
  app.patch("/api/drafts/:id/plan", (req, res) => {
    db.prepare("UPDATE drafts SET date=COALESCE(?,date), views=COALESCE(?,views) WHERE id=?").run(req.body.date ?? null, req.body.views ?? null, Number(req.params.id));
    res.json({ ok: true });
  });
  app.get("/api/records/:type", (req, res) => { res.json(db.prepare("SELECT * FROM records WHERE type=? ORDER BY id DESC").all(req.params.type).map((r: any) => ({ ...JSON.parse(r.data), id: r.id }))); });
  app.post("/api/records/:type", (req, res) => { db.prepare("INSERT INTO records (type,data) VALUES (?,?)").run(req.params.type, JSON.stringify(req.body)); res.json({ ok: true }); });
  app.delete("/api/records/:type/:id", (req, res) => { db.prepare("DELETE FROM records WHERE type=? AND id=?").run(req.params.type, Number(req.params.id)); res.json({ ok: true }); });
}
export function removeIdea(app: Express) {
  app.delete("/api/ideas/:id", (req, res) => {
    const id = Number(req.params.id);
    for (const a of db.prepare("SELECT file FROM assets WHERE ideaId=?").all(id) as any[]) rmSync(`data/assets/${a.file}`, { force: true });
    for (const t of ["assets", "drafts"]) db.prepare(`DELETE FROM ${t} WHERE ideaId=?`).run(id);
    db.prepare("DELETE FROM ideas WHERE id=?").run(id);
    res.json({ ok: true });
  });
}
