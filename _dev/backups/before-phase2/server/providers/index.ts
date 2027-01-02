import type { ProviderInfo, ProviderName } from "../../shared/types.ts";
import { anthropicApi } from "./anthropicApi.ts";
import { claudeCode } from "./claudeCode.ts";
import { gemini } from "./gemini.ts";
import { manual } from "./manual.ts";
import type { AiProvider } from "./types.ts";

const providers: Record<ProviderName, AiProvider> = {
  manual,
  gemini,
  "claude-code": claudeCode,
  api: anthropicApi,
};

/** AI_PROVIDER from .env; defaults to Gemini when its key is set, otherwise manual. */
export function getProvider(): AiProvider {
  const name = (process.env.AI_PROVIDER || (process.env.GEMINI_API_KEY ? "gemini" : "manual")) as ProviderName;
  const p = providers[name];
  if (!p) throw new Error(`Unknown AI_PROVIDER "${name}". Use one of: ${Object.keys(providers).join(", ")}.`);
  return p;
}

export const providerInfo = (): ProviderInfo => {
  const { name, label, automatic } = getProvider();
  return { name, label, automatic };
};
