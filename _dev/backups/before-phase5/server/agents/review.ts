import type { Action, Insight, PeriodStats, Review, ReviewResult, WeeklySettings } from "../../shared/types.ts";
import { addDays, goalProgress, insights, lessonsText, periodStats, pipeline, posts, statsText } from "../analytics.ts";
import { channelsText, todayLabel, todayLocal } from "../context.ts";
import { db, transaction } from "../db/index.ts";
import { HttpError } from "../lib/http.ts";
import { extractJson } from "../lib/json.ts";
import { renderPrompt } from "../prompts.ts";
import { createTask, latestTask } from "./tasks.ts";

/**
 * Weekly review: the numbers for the last 7 days (and the 7 before), the
 * automatic insights, goals and last week's actions go to the analyst,
 * who replies with wins, problems, lessons, keep / change / stop and
 * next week's actions. Lessons feed back into scoring and research.
 */

type Row = {
  id: number;
  start: string;
  end: string;
  stats: string;
  insights: string;
  summary: string | null;
  result: string | null;
  created: string;
};

const actionsFor = (reviewId: number) =>
  db.prepare("SELECT * FROM actions WHERE reviewId = ? ORDER BY id").all(reviewId) as Action[];

function toReview(r: Row): Review {
  return {
    ...r,
    stats: JSON.parse(r.stats) as PeriodStats,
    insights: JSON.parse(r.insights) as Insight[],
    result: r.result ? (JSON.parse(r.result) as ReviewResult) : null,
    task: latestTask("review", r.id),
    actions: actionsFor(r.id),
  };
}

export function getReview(id: number): Review {
  const r = db.prepare("SELECT * FROM reviews WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Review not found.");
  return toReview(r);
}

export const listReviews = (): Review[] =>
  (db.prepare("SELECT * FROM reviews ORDER BY id DESC LIMIT 20").all() as Row[]).map((r) => {
    const { stats, ...rest } = toReview(r);
    return {
      ...rest,
      stats: { ...stats, byTag: [], byLanguage: [], byWeekday: [], top: [], bottom: [] } as PeriodStats,
    };
  });

function previousActionsText(): string {
  const last = db.prepare("SELECT id FROM reviews WHERE result IS NOT NULL ORDER BY id DESC LIMIT 1").get() as
    { id: number } | undefined;
  if (!last) return "None (first review).";
  const list = actionsFor(last.id);
  return list.length ? list.map((a) => `- [${a.done ? "done" : "not done"}] ${a.text}`).join("\n") : "None.";
}

export function startReview(): { reviewId: number; taskId: number } {
  const busy = db
    .prepare("SELECT 1 FROM ai_tasks WHERE kind = 'review' AND status IN ('queued','running','waiting')")
    .get();
  if (busy) throw new HttpError(400, "A weekly review is already in progress. Finish or delete it first.");

  const end = todayLocal();
  const start = addDays(end, -6);
  const cur = periodStats(start, end);
  const prev = periodStats(addDays(start, -7), addDays(start, -1));
  const found = insights(cur, prev, posts().filter((p) => p.views == null).length);
  const goals = goalProgress();
  const p = pipeline();

  return transaction(() => {
    const r = db
      .prepare("INSERT INTO reviews (start, end, stats, insights) VALUES (?, ?, ?, ?)")
      .run(start, end, JSON.stringify(cur), JSON.stringify(found));
    const reviewId = Number(r.lastInsertRowid);
    const prompt = renderPrompt("review", {
      today: todayLabel(),
      channels: channelsText(),
      stats: statsText(cur),
      previous: `${prev.posts} posts, ${prev.views} views, avg ${prev.avgViews ?? "?"} per post, engagement ${prev.engagement ?? "?"}%`,
      insights: found.map((i) => `- ${i.text}`).join("\n") || "- none",
      goals:
        goals.map((g) => `- ${g.goal}: ${g.current} of ${g.target} (${g.pct}%)`).join("\n") ||
        "- no measurable goals set",
      brands: `${p.open} open deals worth ₹${p.openValue}, ${p.won} won (₹${p.wonValue}), ${p.followUpsDue} follow-ups due`,
      actions: previousActionsText(),
      lessons: lessonsText(),
    });
    return { reviewId, taskId: createTask("review", reviewId, prompt) };
  });
}

const strings = (v: unknown, max = 8) =>
  (Array.isArray(v) ? v : [])
    .filter((x): x is string => typeof x === "string" && x.trim() !== "")
    .map((x) => x.trim().slice(0, 400))
    .slice(0, max);

/** Saves the analyst's reply (called by the task runner, inside a transaction). */
export function applyReview(reviewId: number, reply: string) {
  const j = extractJson(reply, "object");
  const result: ReviewResult = {
    summary: String(j.summary ?? "")
      .trim()
      .slice(0, 1500),
    wins: strings(j.wins),
    problems: strings(j.problems),
    lessons: strings(j.lessons),
    keep: strings(j.keep),
    change: strings(j.change),
    stop: strings(j.stop),
    ideas: (Array.isArray(j.ideas) ? j.ideas : [])
      .filter((i: any) => typeof i?.text === "string" && i.text.trim())
      .slice(0, 6)
      .map((i: any) => ({
        text: i.text.trim().slice(0, 500),
        language: typeof i.language === "string" ? i.language.slice(0, 20) : undefined,
        why: typeof i.why === "string" ? i.why.slice(0, 300) : undefined,
      })),
  };
  const actions = (Array.isArray(j.actions) ? j.actions : [])
    .map((a: any) => (typeof a === "string" ? { text: a } : a))
    .filter((a: any) => typeof a?.text === "string" && a.text.trim())
    .slice(0, 7);
  if (!result.summary && !result.lessons.length && !actions.length)
    throw new HttpError(400, "The reply had no summary, lessons or actions.");
  db.prepare("UPDATE reviews SET summary = ?, result = ? WHERE id = ?").run(
    result.summary,
    JSON.stringify(result),
    reviewId,
  );
  db.prepare("DELETE FROM actions WHERE reviewId = ?").run(reviewId);
  for (const a of actions)
    db.prepare("INSERT INTO actions (reviewId, text, why) VALUES (?, ?, ?)").run(
      reviewId,
      a.text.trim().slice(0, 300),
      typeof a.why === "string" ? a.why.slice(0, 300) : null,
    );
}

/** Open actions from the latest finished review (Today page). */
export function currentActions(): Action[] {
  const last = db.prepare("SELECT id FROM reviews WHERE result IS NOT NULL ORDER BY id DESC LIMIT 1").get() as
    { id: number } | undefined;
  return last ? actionsFor(last.id) : [];
}

// ---- Weekly schedule (off by default) ----

const DEFAULTS: WeeklySettings = { enabled: false, day: 0, time: "18:00", lastRun: null };

export function getWeeklySettings(): WeeklySettings {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'weekly'").get() as { value: string } | undefined;
  return { ...DEFAULTS, ...(row ? JSON.parse(row.value) : {}) };
}

export function saveWeeklySettings(change: Partial<WeeklySettings>): WeeklySettings {
  const next = { ...getWeeklySettings(), ...change };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(next.time)) throw new HttpError(400, "time must look like 18:00.");
  if (!Number.isInteger(next.day) || next.day < 0 || next.day > 6)
    throw new HttpError(400, "day must be 0 (Sunday) to 6.");
  next.enabled = Boolean(next.enabled);
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('weekly', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(JSON.stringify(next));
  return next;
}
