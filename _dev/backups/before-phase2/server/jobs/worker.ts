import { handlers, isPermanent } from "./handlers.ts";
import { claimNext, complete, fail, recoverInterrupted } from "./queue.ts";

/**
 * Local worker: runs one job at a time while the server is up.
 * Polls the jobs table; nothing runs while the laptop is off.
 */
export function startWorker(intervalMs = 2000) {
  const recovered = recoverInterrupted();
  if (recovered) console.log(`Requeued ${recovered} interrupted job(s).`);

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
          complete(job.id, await handler(JSON.parse(job.payload)));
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
  kick = tick;
  tick();
  return { stop: () => clearInterval(timer) };
}

let kick: () => void = () => {};
/** Start processing now instead of waiting for the next poll. */
export const kickWorker = () => kick();
