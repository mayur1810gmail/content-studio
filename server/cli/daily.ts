/**
 * npm run daily: score new ideas and run the agent team on the best ones,
 * then wait here until the drafts are ready. Works with or without the
 * server running (both can share the job queue safely).
 */
import "../env.ts";
import type { Job, Run } from "../../shared/types.ts";
import { db } from "../db/index.ts";
import { enqueue, getJob } from "../jobs/queue.ts";
import { startWorker } from "../jobs/worker.ts";
import { providerBlock, providerInfo } from "../providers/index.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const provider = providerInfo();
  console.log(`AI provider: ${provider.label}`);
  const block = providerBlock();
  if (block) console.warn(block);

  // recover: false, so a server that is also running keeps its own jobs.
  const worker = startWorker({ intervalMs: 1000, recover: false });
  const jobId = enqueue("daily", { source: "manual" }, { maxAttempts: 1 });

  let job: Job | undefined;
  while ((job = getJob(jobId)) && (job.status === "queued" || job.status === "running")) await sleep(1000);
  if (!job || job.status === "failed") throw new Error(job?.error ?? "The daily job disappeared.");

  const result = JSON.parse(job.result ?? "{}") as {
    scored: number;
    scoreError?: string;
    runIds: number[];
    ideas: string[];
  };
  if (result.scored) console.log(`Scored ${result.scored} new idea(s).`);
  if (result.scoreError) console.warn(`Scoring skipped: ${result.scoreError}`);
  if (!result.runIds.length) {
    console.log("No unused ideas to work on. Add ideas in the Ideas page.");
    worker.stop();
    return;
  }
  result.ideas.forEach((t) => console.log(`• Team started on: ${t}`));

  // Wait until every run is done, failed, or waiting for a pasted reply.
  const placeholders = result.runIds.map(() => "?").join(",");
  for (;;) {
    const runs = db.prepare(`SELECT * FROM runs WHERE id IN (${placeholders})`).all(...result.runIds) as Run[];
    if (runs.every((r) => r.status !== "running")) {
      for (const r of runs) console.log(`Run ${r.id}: ${r.status}${r.error ? ` (${r.error})` : ""}`);
      if (runs.some((r) => r.status === "waiting"))
        console.log("Open Studio to copy each step's request and paste the reply.");
      if (runs.some((r) => r.status === "done")) console.log("Drafts are ready for review in Studio / Today.");
      break;
    }
    await sleep(2000);
  }
  worker.stop();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
