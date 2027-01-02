import type { ProviderName } from "../../shared/types.ts";

/** Anything that can turn a prompt into a text reply. Swap engines via AI_PROVIDER in .env. */
export interface AiProvider {
  name: ProviderName;
  label: string;
  /** False for the manual provider: the user copies the prompt out and pastes the reply back. */
  automatic: boolean;
  complete(prompt: string): Promise<string>;
}
