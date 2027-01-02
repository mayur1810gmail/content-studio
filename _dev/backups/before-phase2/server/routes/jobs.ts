import { Router } from "express";
import { db } from "../db/index.ts";
import { getJob, retry } from "../jobs/queue.ts";
import { kickWorker } from "../jobs/worker.ts";
import { HttpError, idParam, route } from "../lib/http.ts";

export const jobs = Router();

jobs.get(
  "/",
  route((_req, res) => {
    res.json(db.prepare("SELECT * FROM jobs ORDER BY id DESC LIMIT 100").all());
  }),
);

jobs.get(
  "/:id",
  route((req, res) => {
    const job = getJob(idParam(req));
    if (!job) throw new HttpError(404, "Job not found.");
    res.json(job);
  }),
);

jobs.post(
  "/:id/retry",
  route((req, res) => {
    if (!retry(idParam(req))) throw new HttpError(400, "Only failed jobs can be retried.");
    kickWorker();
    res.json({ ok: true });
  }),
);
