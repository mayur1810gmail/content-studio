import type { Job } from "../../shared/types.ts";
import { db } from "../db/index.ts";

let notify: () => void = () => {};
/** The worker registers here to wake up as soon as a job is queued. */
export const onEnqueue = (fn: () => void) => {
  notify = fn;
};

export function enqueue(
  type: string,
  payload: object = {},
  opts: { delaySeconds?: number; maxAttempts?: number } = {},
) {
  const r = db
    .prepare(
      `INSERT INTO jobs (type, payload, maxAttempts, runAt)
       VALUES (?, ?, ?, datetime('now', '+' || ? || ' seconds'))`,
    )
    .run(type, JSON.stringify(payload), opts.maxAttempts ?? 3, opts.delaySeconds ?? 0);
  // Deferred so the worker never runs inside the caller's transaction.
  setImmediate(() => notify());
  return Number(r.lastInsertRowid);
}

export const getJob = (id: number) => db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Job | undefined;

/** Atomically takes the next due job, marking it running. */
export function claimNext(): Job | undefined {
  return db
    .prepare(
      `UPDATE jobs SET status = 'running', attempts = attempts + 1, started = datetime('now'), error = NULL
       WHERE id = (SELECT id FROM jobs WHERE status = 'queued' AND runAt <= datetime('now') ORDER BY runAt, id LIMIT 1)
       RETURNING *`,
    )
    .get() as Job | undefined;
}

export function complete(id: number, result: unknown) {
  db.prepare("UPDATE jobs SET status = 'done', result = ?, finished = datetime('now') WHERE id = ?").run(
    JSON.stringify(result ?? null),
    id,
  );
}

/** Requeues with exponential backoff (30s, 60s, 120s…) until attempts run out. */
export function fail(job: Job, message: string, retryable = true) {
  if (retryable && job.attempts < job.maxAttempts) {
    const delay = 30 * 2 ** (job.attempts - 1);
    db.prepare(
      `UPDATE jobs SET status = 'queued', error = ?, runAt = datetime('now', '+' || ? || ' seconds') WHERE id = ?`,
    ).run(message, delay, job.id);
  } else {
    db.prepare("UPDATE jobs SET status = 'failed', error = ?, finished = datetime('now') WHERE id = ?").run(
      message,
      job.id,
    );
  }
}

/** Jobs left 'running' by a crash or shutdown go back in the queue. */
export function recoverInterrupted() {
  return db.prepare("UPDATE jobs SET status = 'queued', runAt = datetime('now') WHERE status = 'running'").run()
    .changes;
}

export function retry(id: number) {
  return db
    .prepare(
      "UPDATE jobs SET status = 'queued', attempts = 0, error = NULL, runAt = datetime('now') WHERE id = ? AND status = 'failed'",
    )
    .run(id).changes;
}
