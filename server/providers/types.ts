import type { ProviderName } from "../../shared/types.ts";

export type CompleteOptions = {
  /** Allow web search (researcher). Providers without it just answer from knowledge. */
  web?: boolean;
  /** Ask for a JSON-only reply where the provider supports it. */
  json?: boolean;
};

/** Anything that can turn a prompt into a text reply. Swap engines via AI_PROVIDER in .env. */
export interface AiProvider {
  name: ProviderName;
  label: string;
  /** False for the manual provider: the user copies the prompt out and pastes the reply back. */
  automatic: boolean;
  /** Whether `web: true` actually searches the web. */
  canSearch: boolean;
  complete(prompt: string, opts?: CompleteOptions): Promise<string>;
}
