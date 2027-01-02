import type { DailySettings } from "../../shared/types.ts";
import { todayLocal } from "../context.ts";
import { db } from "../db/index.ts";
import { HttpError } from "../lib/http.ts";
import { getProvider } from "../providers/index.ts";
import { startRun } from "./chain.ts";
import { scoreIdeas } from "./scoring.ts";

const DEFAULTS: DailySettings = { enabled: false, time: "08:00", count: 2, lastRun: null };

export function getDailySettings(): DailySettings {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'daily'").get() as { value: string } | undefined;
  return { ...DEFAULTS, ...(row ? JSON.parse(row.value) : {}) };
}

export function saveDailySettings(change: Partial<DailySettings>): DailySettings {
  const next = { ...getDailySettings(), ...change };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(next.time)) throw new HttpError(400, "time must look like 08:00.");
  if (!Number.isInteger(next.count) || next.count < 1 || next.count > 10)
    throw new HttpError(400, "count must be 1 to 10.");
  next.enabled = Boolean(next.enabled);
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('daily', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(JSON.stringify(next));
  return next;
}

/** Ideas the daily run would pick: best score first, never run before. */
export function pickIdeas(count: number) {
  return db
    .prepare(
      `SELECT id, text FROM ideas i
       WHERE status IN ('new','scored') AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.ideaId = i.id)
       ORDER BY score DESC NULLS LAST, id ASC LIMIT ?`,
    )
    .all(count) as { id: number; text: string }[];
}

/**
 * Daily drafts: score new ideas, then start the agent team on the best ones.
 * With the manual provider, scoring is skipped and the runs wait for pasted replies.
 */
export async function runDaily(source: "daily" | "manual" = "daily") {
  const settings = getDailySettings();
  let scored = 0;
  let scoreError: string | undefined;
  if (getProvider().automatic) {
    try {
      scored = (await scoreIdeas()).scored;
    } catch (e) {
      scoreError = (e as Error).message; // picking still works on unscored ideas
    }
  }
  const ideas = pickIdeas(settings.count);
  const runIds = ideas.map((i) => startRun(i.id, "daily"));
  saveDailySettings({ lastRun: todayLocal() });
  return { scored, scoreError, runIds, ideas: ideas.map((i) => i.text) };
}
