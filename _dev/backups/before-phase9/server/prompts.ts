import { readFileSync } from "node:fs";
import type { Idea } from "../shared/types.ts";
import { voiceForIdea, voiceText } from "./voices.ts";

/**
 * Loads prompts/<name>.md and fills {{placeholders}}. Read on every call,
 * so you can edit a prompt without restarting the server.
 */
export function renderPrompt(name: string, vars: Record<string, string | null | undefined>): string {
  const template = readFileSync(`prompts/${name}.md`, "utf8");
  return template
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key]?.trim() ?? "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const draftsPrompt = (idea: Idea) =>
  renderPrompt("drafts", {
    voice: voiceText(voiceForIdea(idea)),
    text: idea.text,
    tone: idea.tone ?? "natural",
    language: idea.language ?? "English",
    format: idea.format ? `Brief: ${idea.format}` : "",
  });
