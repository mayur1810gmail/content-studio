import { Router } from "express";
import { db, transaction } from "../db/index.ts";
import { HttpError, idParam, route } from "./http.ts";

type FieldType = "text" | "number" | "date";
type Spec = {
  table: string;
  fields: Record<string, FieldType>;
  required: string[];
  orderBy: string;
  /** Extra validation on the cleaned row; throw HttpError to reject. */
  check?: (row: Record<string, unknown>) => void;
  /** Runs after a create or update, in the same transaction. */
  after?: (id: number, row: Record<string, string | number | null>) => void;
};

/**
 * Plain list/create/update/delete routes for a simple table.
 * Table and field names come from code, never from the request.
 */
export function crud(spec: Spec) {
  const router = Router();
  const names = Object.keys(spec.fields);

  const clean = (body: Record<string, unknown>, partial: boolean) => {
    const row: Record<string, string | number | null> = {};
    for (const name of names) {
      if (!(name in body)) continue;
      const raw = body[name];
      if (raw === null || raw === undefined || String(raw).trim() === "") {
        row[name] = null;
      } else if (spec.fields[name] === "number") {
        const n = Number(raw);
        if (!Number.isFinite(n)) throw new HttpError(400, `${name} must be a number.`);
        row[name] = n;
      } else {
        row[name] = String(raw).trim();
      }
    }
    for (const name of spec.required) {
      if ((!partial || name in row) && row[name] == null) throw new HttpError(400, `${name} is required.`);
    }
    spec.check?.(row);
    return row;
  };

  router.get(
    "/",
    route((_req, res) => {
      res.json(db.prepare(`SELECT * FROM ${spec.table} ORDER BY ${spec.orderBy}`).all());
    }),
  );

  router.post(
    "/",
    route((req, res) => {
      const row = clean(req.body ?? {}, false);
      const cols = Object.keys(row);
      const id = transaction(() => {
        const r = db
          .prepare(`INSERT INTO ${spec.table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
          .run(...Object.values(row));
        const newId = Number(r.lastInsertRowid);
        spec.after?.(newId, row);
        return newId;
      });
      res.json({ id });
    }),
  );

  router.patch(
    "/:id",
    route((req, res) => {
      const row = clean(req.body ?? {}, true);
      const cols = Object.keys(row);
      if (!cols.length) throw new HttpError(400, "Nothing to update.");
      const id = idParam(req);
      transaction(() => {
        const r = db
          .prepare(`UPDATE ${spec.table} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
          .run(...Object.values(row), id);
        if (!r.changes) throw new HttpError(404, "Not found.");
        spec.after?.(id, row);
      });
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/:id",
    route((req, res) => {
      db.prepare(`DELETE FROM ${spec.table} WHERE id = ?`).run(idParam(req));
      res.json({ ok: true });
    }),
  );

  return router;
}
