import express, { Router } from "express";
import { ASSET_KINDS, type Asset } from "../../shared/types.ts";
import { MIME, deleteAsset, getAsset, saveBytes, usage } from "../assets.ts";
import { db } from "../db/index.ts";
import { HttpError, idParam, route } from "../lib/http.ts";

/** Asset library: images, audio and video with their source and licence. */
export const assets = Router();

const text = (v: unknown, max = 300) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

assets.get(
  "/",
  route((req, res) => {
    const kind = String(req.query.kind ?? "");
    const rows = (
      ASSET_KINDS.includes(kind as Asset["kind"])
        ? db.prepare("SELECT * FROM assets WHERE kind = ? ORDER BY id DESC").all(kind)
        : db.prepare("SELECT * FROM assets ORDER BY id DESC").all()
    ) as Asset[];
    const used = usage();
    res.json(rows.map((a) => ({ ...a, usedBy: used.get(a.id) ?? [] })));
  }),
);

/** Upload: raw file body with its Content-Type; details in the query string. */
assets.post(
  "/",
  express.raw({ type: Object.keys(MIME), limit: "300mb" }),
  route((req, res) => {
    const ideaId = req.query.ideaId ? Number(req.query.ideaId) : null;
    if (ideaId !== null && !Number.isInteger(ideaId)) throw new HttpError(400, "Invalid ideaId.");
    const id = saveBytes(req.body, req.headers["content-type"], {
      ideaId,
      name: text(req.query.name, 120),
      source: text(req.query.source),
      licence: text(req.query.licence),
    });
    res.json({ id });
  }),
);

assets.patch(
  "/:id",
  route((req, res) => {
    const id = idParam(req);
    if (!getAsset(id)) throw new HttpError(404, "Asset not found.");
    const b = req.body ?? {};
    for (const field of ["name", "source", "licence", "notes"] as const) {
      if (field in b)
        db.prepare(`UPDATE assets SET ${field} = ? WHERE id = ?`).run(
          text(b[field], field === "notes" ? 1000 : 300),
          id,
        );
    }
    res.json({ ok: true });
  }),
);

assets.delete(
  "/:id",
  route((req, res) => {
    deleteAsset(idParam(req));
    res.json({ ok: true });
  }),
);
