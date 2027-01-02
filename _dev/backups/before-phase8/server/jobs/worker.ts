import { handlers, isPermanent } from "./handlers.ts";
import { claimNext, complete, fail, onEnqueue, recoverInterrupted } from "./queue.ts";

/**
 * Local worker: runs one job at a time while the process is up.
 * Polls the jobs table and wakes immediately when a job is queued.
 * Nothing runs while the laptop is off.
 *
 * `recover` requeues jobs left 'running' by a crash. Only the server does
 * this; the daily command must not steal jobs the server is running.
 */
export function startWorker({ intervalMs = 2000, recover = true } = {}) {
  if (recover) {
    const recovered = recoverInterrupted();
    if (recovered) console.log(`Requeued ${recovered} interrupted job(s).`);
  }

  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      for (let job = claimNext(); job; job = claimNext()) {
        const handler = handlers[job.type];
        if (!handler) {
          fail(job, `No handler for job type "${job.type}".`, false);
          continue;
        }
        try {
          complete(job.id, await handler(JSON.parse(job.payload), job));
          console.log(`Job ${job.id} (${job.type}) done.`);
        } catch (e) {
          const message = (e as Error).message;
          fail(job, message, !isPermanent(e));
          console.warn(`Job ${job.id} (${job.type}) attempt ${job.attempts} failed: ${message}`);
        }
      }
    } finally {
      busy = false;
    }
  };

  const timer = setInterval(tick, intervalMs);
  onEnqueue(tick);
  tick();
  return { stop: () => clearInterval(timer) };
}
