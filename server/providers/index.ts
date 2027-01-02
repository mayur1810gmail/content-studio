import type { ProviderInfo, ProviderName } from "../../shared/types.ts";
import { getSetting } from "../settings.ts";
import { anthropicApi } from "./anthropicApi.ts";
import { claudeCode } from "./claudeCode.ts";
import { gemini } from "./gemini.ts";
import { manual } from "./manual.ts";
import { openai } from "./openai.ts";
import type { AiProvider } from "./types.ts";

const providers: Record<ProviderName, AiProvider> = {
  manual,
  gemini,
  "claude-code": claudeCode,
  api: anthropicApi,
  openai,
};

/**
 * Providers that cost money (api, openai) or use up a Claude plan's usage
 * (claude-code). They only run when .env also says ALLOW_PAID_AI=yes;
 * otherwise the app falls back to the free manual provider. This stops a
 * stray setting, or the daily scheduler, from spending anything by accident.
 */
export const PAID: ProviderName[] = ["claude-code", "api", "openai"];

/** The engine chosen in the app (Automation → AI engine), else AI_PROVIDER in .env, else Gemini if a key is set. */
const requested = () =>
  (getSetting<string>("aiProvider", "") ||
    process.env.AI_PROVIDER ||
    (process.env.GEMINI_API_KEY ? "gemini" : "manual")) as ProviderName;
const paidAllowed = () => process.env.ALLOW_PAID_AI?.trim().toLowerCase() === "yes";

/** Why a provider can't be used right now, if it can't. */
export function blockFor(name: string): string | null {
  if (!providers[name as ProviderName]) return `Unknown AI engine "${name}". Using copy and paste.`;
  if (PAID.includes(name as ProviderName) && !paidAllowed())
    return `${providers[name as ProviderName].label} costs money or uses a paid plan, so it is locked. Using copy and paste. Set ALLOW_PAID_AI=yes in .env only if the account is yours.`;
  if (name === "gemini" && !process.env.GEMINI_API_KEY?.trim())
    return "Add GEMINI_API_KEY to .env to use Gemini. Using copy and paste.";
  if (name === "openai" && !process.env.OPENAI_API_KEY?.trim())
    return "Add OPENAI_API_KEY to .env to use OpenAI. Using copy and paste.";
  return null;
}

/** Why the requested provider isn't being used, if it isn't. */
export const providerBlock = (): string | null => (requested() === "manual" ? null : blockFor(requested()));

export function getProvider(): AiProvider {
  return providerBlock() ? manual : providers[requested()];
}

/** A specific engine (e.g. the one picked for an ad), falling back to copy and paste when locked. */
export function providerFor(name: string | undefined): { provider: AiProvider; blocked: string | null } {
  if (!name) return { provider: getProvider(), blocked: providerBlock() };
  if (name === "manual") return { provider: manual, blocked: null };
  const blocked = blockFor(name);
  return { provider: blocked ? manual : providers[name as ProviderName], blocked };
}

export const providerInfo = (): ProviderInfo => {
  const { name, label, automatic, canSearch } = getProvider();
  return { name, label, automatic, canSearch, blocked: providerBlock() };
};

/** Every engine and whether it can run now (for the engine picker). */
export const providerList = () =>
  (Object.keys(providers) as ProviderName[]).map((name) => ({
    name,
    label: providers[name].label,
    paid: PAID.includes(name),
    blocked: name === "manual" ? null : blockFor(name),
  }));
