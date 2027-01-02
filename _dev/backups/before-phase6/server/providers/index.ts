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

/**
 * Providers that cost money (api) or use up a Claude plan's usage (claude-code).
 * They only run when .env also says ALLOW_PAID_AI=yes; otherwise the app
 * falls back to the free manual provider. This stops a stray AI_PROVIDER
 * line, or the daily scheduler, from spending anything by accident.
 */
const PAID: ProviderName[] = ["claude-code", "api"];

const requested = () => (process.env.AI_PROVIDER || (process.env.GEMINI_API_KEY ? "gemini" : "manual")) as ProviderName;
const paidAllowed = () => process.env.ALLOW_PAID_AI?.trim().toLowerCase() === "yes";

/** Why the requested provider isn't being used, if it isn't. */
export function providerBlock(): string | null {
  const name = requested();
  if (!providers[name]) return `Unknown AI_PROVIDER "${name}". Using copy and paste.`;
  if (PAID.includes(name) && !paidAllowed())
    return `AI_PROVIDER=${name} costs money or uses a Claude plan, so it is locked. Using copy and paste. Set ALLOW_PAID_AI=yes in .env only if the plan/account is yours.`;
  return null;
}

export function getProvider(): AiProvider {
  return providerBlock() ? manual : providers[requested()];
}

export const providerInfo = (): ProviderInfo => {
  const { name, label, automatic, canSearch } = getProvider();
  return { name, label, automatic, canSearch, blocked: providerBlock() };
};
