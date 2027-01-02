import { requireIdea, parseReply, saveGenerated } from "../drafts.ts";
import { HttpError } from "../lib/http.ts";
import { draftsPrompt } from "../prompts.ts";
import { getProvider } from "../providers/index.ts";

export type Handler = (payload: any) => Promise<unknown>;

/** Job type -> work. Add new background work (research, voice, publishing…) here. */
export const handlers: Record<string, Handler> = {
  "generate-drafts": async ({ ideaId }: { ideaId: number }) => {
    const idea = requireIdea(ideaId);
    const provider = getProvider();
    const reply = await provider.complete(draftsPrompt(idea));
    return { provider: provider.name, ...saveGenerated(idea.id, parseReply(reply)) };
  },
};

/** Errors that will not fix themselves on retry (bad input, missing idea, manual provider). */
export const isPermanent = (e: unknown) => e instanceof HttpError;
