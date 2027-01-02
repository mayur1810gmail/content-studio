import type { Idea } from "../../shared/types.ts";
import { lessonsText } from "../analytics.ts";
import { channelsText, performanceText } from "../context.ts";
import { db, transaction } from "../db/index.ts";
import { HttpError } from "../lib/http.ts";
import { extractJson } from "../lib/json.ts";
import { renderPrompt } from "../prompts.ts";
import { getProvider } from "../providers/index.ts";

const BATCH = 20;

/** Ideas not yet scored, oldest first. */
const unscored = () =>
  db
    .prepare("SELECT * FROM ideas WHERE score IS NULL AND status IN ('new','scored') ORDER BY id LIMIT ?")
    .all(BATCH) as Idea[];

/** The analyst's prompt for the next batch of unscored ideas, or null when all are scored. */
export function scorePrompt(): { prompt: string; ids: number[] } | null {
  const ideas = unscored();
  if (!ideas.length) return null;
  const list = ideas
    .map((i) => `- id ${i.id}: ${i.text}${i.language ? ` (${i.language}${i.tone ? `, ${i.tone}` : ""})` : ""}`)
    .join("\n");
  return {
    ids: ideas.map((i) => i.id),
    prompt: renderPrompt("score", {
      ideas: list,
      performance: performanceText(),
      channels: channelsText(),
      lessons: lessonsText(),
    }),
  };
}

/** Saves scores from the analyst's reply. Only ids in `ids` are accepted. */
export function applyScores(reply: string, ids: number[]): number {
  const list = extractJson(reply, "array");
  if (!Array.isArray(list)) throw new HttpError(400, "Expected a list of scores.");
  const allowed = new Set(ids);
  let n = 0;
  transaction(() => {
    for (const item of list) {
      const id = Number(item?.id);
      const score = Math.round(Number(item?.score));
      if (!allowed.has(id) || !Number.isFinite(score)) continue;
      const tags = (Array.isArray(item.tags) ? item.tags : [])
        .filter((t: unknown) => typeof t === "string" && t.trim())
        .map((t: string) => t.trim().toLowerCase().slice(0, 30))
        .slice(0, 4);
      db.prepare(
        `UPDATE ideas SET score = ?, tags = ?, scoreReason = ?,
         status = CASE WHEN status = 'new' THEN 'scored' ELSE status END WHERE id = ?`,
      ).run(Math.min(100, Math.max(0, score)), JSON.stringify(tags), String(item.reason ?? "").slice(0, 300), id);
      n++;
    }
  });
  if (!n) throw new HttpError(400, "The reply had no scores for these ideas.");
  return n;
}

/** Scores every unscored idea with the automatic provider, batch by batch. */
export async function scoreIdeas(): Promise<{ scored: number }> {
  const provider = getProvider();
  if (!provider.automatic) throw new HttpError(400, "Scoring needs an automatic AI provider, or use copy and paste.");
  let scored = 0;
  for (let batch = scorePrompt(); batch; batch = scorePrompt()) {
    scored += applyScores(await provider.complete(batch.prompt, { json: true }), batch.ids);
  }
  return { scored };
}
