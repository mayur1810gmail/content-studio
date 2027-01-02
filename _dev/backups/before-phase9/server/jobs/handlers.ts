import type { Job } from "../../shared/types.ts";
import { runNextStep } from "../agents/chain.ts";
import { runDaily } from "../agents/daily.ts";
import { scoreIdeas } from "../agents/scoring.ts";
import { startReview } from "../agents/review.ts";
import { runTask } from "../agents/tasks.ts";
import { checkClip } from "../adMedia.ts";
import { parseReply, requireIdea, saveGenerated } from "../drafts.ts";
import { HttpError } from "../lib/http.ts";
import { renderVideo } from "../media/render.ts";
import { runPublication } from "../publish/index.ts";
import { draftsPrompt } from "../prompts.ts";
import { getProvider } from "../providers/index.ts";
import { runWorkflowStep } from "../workflows.ts";

export type Handler = (payload: any, job: Job) => Promise<unknown>;

/** Job type -> work. Add new background work (voice, video, publishing…) here. */
export const handlers: Record<string, Handler> = {
  /** Quick one-prompt generation of all platforms (no research or script step). */
  "generate-drafts": async ({ ideaId }: { ideaId: number }) => {
    const idea = requireIdea(ideaId);
    const provider = getProvider();
    const reply = await provider.complete(draftsPrompt(idea), { json: true });
    return { provider: provider.name, ...saveGenerated(idea.id, parseReply(reply)) };
  },
  /** One step of the agent team; queues the next step itself. */
  "agent-step": ({ runId }: { runId: number }, job) => runNextStep(runId, job),
  "score-ideas": () => scoreIdeas(),
  /** Assemble an MP4 from a video script (ffmpeg, local and free). */
  "render-video": ({ renderId }: { renderId: number }) => renderVideo(renderId),
  /** Post an approved draft with the platform's official API (one attempt, never retried). */
  publish: ({ publicationId }: { publicationId: number }, job) => runPublication(publicationId, job),
  /** One-off AI work (weekly review, brand pitch). */
  "ai-task": ({ taskId }: { taskId: number }, job) => runTask(taskId, job),
  /** Phase 6: checks a paid Kling clip; queues the next check itself. */
  "ad-clip": ({ clipId }: { clipId: number }) => checkClip(clipId),
  /** Scheduled weekly review: creates the review and its AI task. */
  "weekly-review": async () => startReview(),
  /** Phase 7: one step of a workflow run; queues the next step itself. */
  "workflow-step": ({ runId }: { runId: number }) => runWorkflowStep(runId),
  daily: ({ source }: { source?: "daily" | "manual" }) => runDaily(source ?? "daily"),
};

/** Errors that will not fix themselves on retry (bad input, missing idea, manual provider). */
export const isPermanent = (e: unknown) => e instanceof HttpError;
