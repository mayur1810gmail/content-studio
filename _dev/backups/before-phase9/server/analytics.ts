import {
  type BestTimes,
  GOAL_METRICS,
  type AnalyticsReport,
  type FollowerGrowth,
  type GoalMetric,
  type GoalProgress,
  type Insight,
  type PeriodStats,
  type Pipeline,
  type PostStat,
  type StatGroup,
} from "../shared/types.ts";
import { todayLocal } from "./context.ts";
import { db } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";

/**
 * Analytics from the numbers entered on the Analytics page. Posts count in
 * the period they were posted; their numbers are the latest ones entered.
 * Everything here is plain arithmetic: no AI, free.
 */

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type Row = Omit<PostStat, "tags"> & { tags: string };

/** Posted drafts (local posted date between start and end) with their latest metrics. */
export function posts(start = "0000-01-01", end = "9999-12-31"): PostStat[] {
  const rows = db
    .prepare(
      `WITH latest AS (
         SELECT m.*, ROW_NUMBER() OVER (PARTITION BY draftId ORDER BY recorded DESC, id DESC) AS rn FROM metrics m
       )
       SELECT d.id, d.platform, d.title, i.text AS idea, i.tags, i.language, i.score,
              date(COALESCE(d.posted, d.updated), 'localtime') AS posted,
              l.views, l.likes, l.comments, l.shares, l.saves, l.retention
       FROM drafts d
       JOIN ideas i ON i.id = d.ideaId
       LEFT JOIN latest l ON l.draftId = d.id AND l.rn = 1
       WHERE d.status = 'posted' AND date(COALESCE(d.posted, d.updated), 'localtime') BETWEEN ? AND ?
       ORDER BY d.posted DESC`,
    )
    .all(start, end) as Row[];
  return rows.map((r) => ({ ...r, tags: parseTags(r.tags) }));
}

const parseTags = (raw: string | null): string[] => {
  try {
    const list = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? list.filter((t) => typeof t === "string") : [];
  } catch {
    return [];
  }
};

const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;
const sum = (list: PostStat[], key: keyof PostStat) => list.reduce((n, p) => n + (Number(p[key]) || 0), 0);

function group(key: string, list: PostStat[]): StatGroup {
  const measured = list.filter((p) => p.views != null);
  const views = sum(measured, "views");
  const interactions =
    sum(measured, "likes") + sum(measured, "comments") + sum(measured, "shares") + sum(measured, "saves");
  const withRetention = measured.filter((p) => p.retention != null);
  return {
    key,
    posts: list.length,
    measured: measured.length,
    views,
    avgViews: measured.length ? Math.round(views / measured.length) : null,
    engagement: views ? round((interactions / views) * 100, 2) : null,
    avgRetention: withRetention.length ? round(sum(withRetention, "retention") / withRetention.length) : null,
  };
}

function groupBy(list: PostStat[], keys: (p: PostStat) => string[]): StatGroup[] {
  const map = new Map<string, PostStat[]>();
  for (const p of list) for (const k of keys(p)) map.set(k, [...(map.get(k) ?? []), p]);
  return [...map].map(([k, l]) => group(k, l)).sort((a, b) => (b.avgViews ?? -1) - (a.avgViews ?? -1));
}

function followerGrowth(start: string, end: string): FollowerGrowth[] {
  const channels = db.prepare("SELECT id, name, platform FROM channels ORDER BY id").all() as {
    id: number;
    name: string;
    platform: string | null;
  }[];
  const at = db.prepare(
    "SELECT followers FROM channel_stats WHERE channelId = ? AND date <= ? ORDER BY date DESC LIMIT 1",
  );
  const first = db.prepare(
    "SELECT followers FROM channel_stats WHERE channelId = ? AND date BETWEEN ? AND ? ORDER BY date LIMIT 1",
  );
  return channels.map((c) => {
    const s =
      (at.get(c.id, addDays(start, -1)) as { followers: number } | undefined) ??
      (first.get(c.id, start, end) as { followers: number } | undefined);
    const e = at.get(c.id, end) as { followers: number } | undefined;
    return {
      channelId: c.id,
      name: c.name,
      platform: c.platform,
      start: s?.followers ?? null,
      end: e?.followers ?? null,
      growth: s && e ? e.followers - s.followers : null,
    };
  });
}

export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};

export function periodStats(start: string, end: string): PeriodStats {
  const list = posts(start, end);
  const all = group("all", list);
  const measured = list.filter((p) => p.views != null).sort((a, b) => b.views! - a.views!);
  const money = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'income' THEN amount END), 0) AS income,
              COALESCE(SUM(CASE WHEN kind = 'expense' THEN amount END), 0) AS expense
       FROM transactions WHERE date BETWEEN ? AND ?`,
    )
    .get(start, end) as { income: number; expense: number };
  const scheduled = (
    db.prepare("SELECT COUNT(*) AS n FROM schedule WHERE date BETWEEN ? AND ?").get(start, end) as { n: number }
  ).n;
  return {
    start,
    end,
    posts: list.length,
    measured: all.measured,
    views: all.views,
    likes: sum(measured, "likes"),
    comments: sum(measured, "comments"),
    shares: sum(measured, "shares"),
    saves: sum(measured, "saves"),
    avgViews: all.avgViews,
    engagement: all.engagement,
    avgRetention: all.avgRetention,
    scheduled,
    byPlatform: groupBy(list, (p) => [p.platform]),
    byTag: groupBy(list, (p) => p.tags),
    byLanguage: groupBy(list, (p) => [p.language ?? "not set"]),
    byWeekday: groupBy(list, (p) => (p.posted ? [WEEKDAYS[new Date(`${p.posted}T12:00:00`).getDay()]] : [])),
    top: measured.slice(0, 5),
    bottom: measured.length > 5 ? measured.slice(-3).reverse() : [],
    followers: followerGrowth(start, end),
    income: money.income,
    expense: money.expense,
    scoreCheck: {
      high: group(
        "score 70+",
        list.filter((p) => p.score != null && p.score >= 70),
      ),
      low: group(
        "score under 70",
        list.filter((p) => p.score != null && p.score < 70),
      ),
    },
  };
}

export function pipeline(): Pipeline {
  const r = db
    .prepare(
      `SELECT
         COUNT(CASE WHEN COALESCE(stage,'lead') NOT IN ('won','lost') THEN 1 END) AS open,
         COALESCE(SUM(CASE WHEN COALESCE(stage,'lead') NOT IN ('won','lost') THEN value END), 0) AS openValue,
         COUNT(CASE WHEN stage = 'won' THEN 1 END) AS won,
         COALESCE(SUM(CASE WHEN stage = 'won' THEN value END), 0) AS wonValue,
         COUNT(CASE WHEN followUp IS NOT NULL AND followUp <= ? AND COALESCE(stage,'') NOT IN ('won','lost') THEN 1 END) AS followUpsDue
       FROM brands`,
    )
    .get(todayLocal()) as Pipeline;
  return r;
}

/** Current value of each goal metric. */
export function metricValue(metric: GoalMetric): number {
  const today = todayLocal();
  switch (metric) {
    case "followers":
      return (
        db
          .prepare(
            `SELECT COALESCE(SUM(followers), 0) AS n FROM (
               SELECT (SELECT followers FROM channel_stats s WHERE s.channelId = c.id ORDER BY date DESC LIMIT 1) AS followers
               FROM channels c)`,
          )
          .get() as { n: number }
      ).n;
    case "views-30d":
      return periodStats(addDays(today, -29), today).views;
    case "posts-7d":
      return posts(addDays(today, -6), today).length;
    case "income-month":
      return (
        db
          .prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM transactions WHERE kind = 'income' AND date >= ?")
          .get(today.slice(0, 8) + "01") as { n: number }
      ).n;
    case "brands-won":
      return (db.prepare("SELECT COUNT(*) AS n FROM brands WHERE stage = 'won'").get() as { n: number }).n;
  }
}

export function goalProgress(): GoalProgress[] {
  const rows = db
    .prepare(
      "SELECT id, goal, metric, target FROM goals WHERE metric IS NOT NULL AND target > 0 AND COALESCE(status,'') <> 'done'",
    )
    .all() as { id: number; goal: string; metric: string; target: number }[];
  return rows
    .filter((g) => g.metric in GOAL_METRICS)
    .map((g) => {
      const current = metricValue(g.metric as GoalMetric);
      return {
        ...g,
        metric: g.metric as GoalMetric,
        current,
        pct: Math.min(100, Math.round((current / g.target) * 100)),
      };
    });
}

const pct = (a: number, b: number) => Math.round(((a - b) / b) * 100);
const times = (a: number, b: number) => round(a / b);

/** Plain-language findings from the numbers. Only claims with enough posts behind them. */
export function insights(cur: PeriodStats, prev: PeriodStats, missing: number): Insight[] {
  const out: Insight[] = [];
  const MIN = 2; // posts per group before comparing

  if (!cur.posts) out.push({ tone: "todo", text: "Nothing was posted in this period. Posting is the first lever." });
  if (cur.scheduled > cur.posts)
    out.push({
      tone: "bad",
      text: `Posted ${cur.posts} of ${cur.scheduled} scheduled posts. Plan fewer, or batch-make on the weekend.`,
    });
  if (missing)
    out.push({
      tone: "todo",
      text: `${missing} posted item(s) have no numbers yet. Enter them below so the review can learn.`,
    });

  if (cur.measured && prev.measured && prev.views) {
    const change = pct(cur.views, prev.views);
    if (Math.abs(change) >= 10)
      out.push({
        tone: change > 0 ? "good" : "bad",
        text: `Views ${change > 0 ? "up" : "down"} ${Math.abs(change)}% on the previous period (${cur.views} vs ${prev.views}).`,
      });
  }

  const compare = (groups: StatGroup[], label: string) => {
    const ok = groups.filter((g) => g.measured >= MIN && g.avgViews);
    if (ok.length < 2) return;
    const best = ok[0];
    const worst = ok[ok.length - 1];
    if (best.avgViews! >= worst.avgViews! * 1.3)
      out.push({
        tone: "good",
        text: `${label} "${best.key}" averages ${best.avgViews} views, ${times(best.avgViews!, worst.avgViews!)}× "${worst.key}" (${worst.avgViews}). Do more ${best.key}.`,
      });
  };
  compare(cur.byPlatform, "Platform");
  compare(cur.byTag, "Tag");
  compare(cur.byLanguage, "Language");
  compare(cur.byWeekday, "Day");

  const eng = cur.byPlatform
    .filter((g) => g.measured >= MIN && g.engagement != null)
    .sort((a, b) => b.engagement! - a.engagement!);
  if (eng.length >= 2 && eng[0].engagement! > eng[eng.length - 1].engagement! * 1.5)
    out.push({
      tone: "info",
      text: `Most engaged audience: ${eng[0].key} (${eng[0].engagement}% interactions per view). Good place to ask questions and build community.`,
    });

  if (cur.avgRetention != null) {
    if (cur.avgRetention < 35)
      out.push({
        tone: "bad",
        text: `Average retention is ${cur.avgRetention}%. People leave early: make the first 2 seconds stronger and cut the intro.`,
      });
    else if (cur.avgRetention >= 60)
      out.push({
        tone: "good",
        text: `Average retention is ${cur.avgRetention}%. Stories hold attention; try slightly longer videos.`,
      });
  }

  const { high, low } = cur.scoreCheck;
  if (high.measured >= 3 && low.measured >= 3 && high.avgViews != null && low.avgViews != null) {
    if (high.avgViews < low.avgViews)
      out.push({
        tone: "info",
        text: `High-scored ideas got fewer views (${high.avgViews}) than low-scored ones (${low.avgViews}). The scoring is still learning: trust results over scores.`,
      });
    else
      out.push({
        tone: "good",
        text: `Idea scores match results: 70+ ideas average ${high.avgViews} views vs ${low.avgViews}.`,
      });
  }

  for (const f of cur.followers)
    if (f.growth)
      out.push({
        tone: f.growth > 0 ? "good" : "bad",
        text: `${f.name}: ${f.growth > 0 ? "+" : ""}${f.growth} followers (${f.end} now).`,
      });

  if (cur.top[0]?.views)
    out.push({
      tone: "info",
      text: `Best post: ${cur.top[0].platform} "${cur.top[0].idea.slice(0, 60)}" with ${cur.top[0].views} views. Make a follow-up or part 2.`,
    });

  const p = pipeline();
  if (p.followUpsDue) out.push({ tone: "todo", text: `${p.followUpsDue} brand follow-up(s) are due. See Brands.` });
  if (cur.expense > cur.income && cur.expense > 0)
    out.push({ tone: "info", text: `Spent ₹${cur.expense} and earned ₹${cur.income} in this period.` });
  return out;
}

export function report(days = 7): AnalyticsReport {
  const today = todayLocal();
  const start = addDays(today, -(days - 1));
  const current = periodStats(start, today);
  const previous = periodStats(addDays(start, -days), addDays(start, -1));
  const missing = posts().filter((p) => p.views == null);
  return {
    days,
    current,
    previous,
    insights: insights(current, previous, missing.length),
    goals: goalProgress(),
    pipeline: pipeline(),
    missing,
  };
}

/** Numbers for brand pitches: followers, reach and what works, last 30 days. */
export function mediaKit() {
  const today = todayLocal();
  const s = periodStats(addDays(today, -29), today);
  const channels = db.prepare("SELECT id, name, platform, handle, link, niche FROM channels ORDER BY id").all() as {
    id: number;
    name: string;
    platform: string | null;
    handle: string | null;
    link: string | null;
    niche: string | null;
  }[];
  const followers = new Map(s.followers.map((f) => [f.channelId, f.end]));
  const lines = [
    "Channels:",
    ...(channels.length
      ? channels.map(
          (c) =>
            `- ${c.name}${c.platform ? ` (${c.platform})` : ""}${c.handle ? ` ${c.handle}` : ""}: ${followers.get(c.id) ?? "?"} followers${c.niche ? `, ${c.niche}` : ""}${c.link ? `, ${c.link}` : ""}`,
        )
      : ["- not listed yet"]),
    `Last 30 days: ${s.posts} posts, ${s.views} views, ${s.avgViews ?? "?"} average views per post`,
    `Engagement: ${s.engagement ?? "?"}% interactions per view${s.avgRetention != null ? `; average retention ${s.avgRetention}%` : ""}`,
    `Strongest topics: ${
      s.byTag
        .slice(0, 4)
        .map((t) => t.key)
        .join(", ") || "not enough data yet"
    }`,
    `Languages: ${s.byLanguage.map((l) => l.key).join(", ") || "Hindi, English, Hinglish"}`,
    ...(s.top.length
      ? ["Top posts:", ...s.top.slice(0, 3).map((p) => `- ${p.platform}: "${p.idea.slice(0, 70)}" (${p.views} views)`)]
      : []),
  ];
  return { text: lines.join("\n"), stats: s };
}

/** Lessons from the latest weekly reviews, for the analyst and researcher prompts. */
export function lessonsText(): string {
  const rows = db.prepare("SELECT result FROM reviews WHERE result IS NOT NULL ORDER BY id DESC LIMIT 3").all() as {
    result: string;
  }[];
  const lessons = rows.flatMap((r) => {
    try {
      return (JSON.parse(r.result).lessons ?? []) as string[];
    } catch {
      return [];
    }
  });
  return lessons.length
    ? [...new Set(lessons)]
        .slice(0, 8)
        .map((l) => `- ${l}`)
        .join("\n")
    : "No weekly review yet.";
}

/** Readable stats for the review prompt. */
export function statsText(s: PeriodStats): string {
  const g = (list: StatGroup[]) =>
    list.length
      ? list
          .map(
            (x) =>
              `  - ${x.key}: ${x.posts} posts, avg ${x.avgViews ?? "?"} views, ${x.engagement ?? "?"}% engagement${x.avgRetention != null ? `, ${x.avgRetention}% retention` : ""}`,
          )
          .join("\n")
      : "  - no data";
  const post = (p: PostStat) =>
    `  - ${p.platform} (${p.posted}): "${p.idea.slice(0, 80)}" [${p.tags.join(", ")}] ${p.views} views, ${p.likes ?? 0} likes, ${p.comments ?? 0} comments${p.retention != null ? `, ${p.retention}% retention` : ""}`;
  return [
    `Period ${s.start} to ${s.end}: ${s.posts} posts (${s.scheduled} were scheduled), ${s.measured} with numbers.`,
    `Views ${s.views}, avg ${s.avgViews ?? "?"} per post, engagement ${s.engagement ?? "?"}%, retention ${s.avgRetention ?? "?"}%.`,
    `By platform:\n${g(s.byPlatform)}`,
    `By tag:\n${g(s.byTag)}`,
    `By language:\n${g(s.byLanguage)}`,
    `By weekday:\n${g(s.byWeekday)}`,
    `Top posts:\n${s.top.map(post).join("\n") || "  - none"}`,
    `Weakest posts:\n${s.bottom.map(post).join("\n") || "  - none"}`,
    `Followers:\n${s.followers.map((f) => `  - ${f.name}: ${f.end ?? "?"} (${f.growth != null ? (f.growth >= 0 ? "+" : "") + f.growth : "no change recorded"})`).join("\n") || "  - no accounts"}`,
    `Money: income ₹${s.income}, spend ₹${s.expense}.`,
  ].join("\n");
}

const METRIC_FIELDS = ["views", "likes", "comments", "shares", "saves", "retention"] as const;
export type MetricInput = Partial<Record<(typeof METRIC_FIELDS)[number], number | null>>;

/**
 * Records today's numbers for a posted draft. Fields not given keep their
 * last known value, so entering only views doesn't wipe likes.
 */
export function recordMetrics(draftId: number, input: Record<string, unknown>) {
  const values: MetricInput = {};
  for (const f of METRIC_FIELDS) {
    if (!(f in input)) continue;
    const raw = input[f];
    if (raw === null || raw === "") {
      values[f] = null;
      continue;
    }
    const n = Number(raw);
    const ok = f === "retention" ? Number.isFinite(n) && n >= 0 && n <= 100 : Number.isInteger(n) && n >= 0;
    if (!ok)
      throw new HttpError(400, f === "retention" ? "retention must be 0–100 (%)." : `${f} must be a whole number.`);
    values[f] = n;
  }
  if (!Object.keys(values).length) throw new HttpError(400, "Enter at least one number.");
  const last = (db
    .prepare("SELECT * FROM metrics WHERE draftId = ? ORDER BY recorded DESC, id DESC LIMIT 1")
    .get(draftId) ?? {}) as Record<string, number | null>;
  const row = Object.fromEntries(METRIC_FIELDS.map((f) => [f, f in values ? values[f]! : (last[f] ?? null)]));
  const today = db
    .prepare("SELECT id FROM metrics WHERE draftId = ? AND recorded = date('now','localtime')")
    .get(draftId) as { id: number } | undefined;
  if (today)
    db.prepare(`UPDATE metrics SET ${METRIC_FIELDS.map((f) => `${f} = ?`).join(", ")} WHERE id = ?`).run(
      ...METRIC_FIELDS.map((f) => row[f]),
      today.id,
    );
  else
    db.prepare(
      `INSERT INTO metrics (draftId, recorded, ${METRIC_FIELDS.join(", ")}) VALUES (?, date('now','localtime'), ${METRIC_FIELDS.map(() => "?").join(", ")})`,
    ).run(draftId, ...METRIC_FIELDS.map((f) => row[f]));
}

/** Saves a follower count for an account (one per day) and keeps channels.followers current. */
export function recordFollowers(channelId: number, followers: number, date = todayLocal()) {
  if (!Number.isInteger(followers) || followers < 0) throw new HttpError(400, "followers must be a whole number.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "date must look like 2027-01-31.");
  if (!db.prepare("SELECT 1 FROM channels WHERE id = ?").get(channelId)) throw new HttpError(404, "Account not found.");
  db.prepare(
    `INSERT INTO channel_stats (channelId, date, followers) VALUES (?, ?, ?)
     ON CONFLICT(channelId, date) DO UPDATE SET followers = excluded.followers`,
  ).run(channelId, date, followers);
  const latest = db
    .prepare("SELECT followers FROM channel_stats WHERE channelId = ? ORDER BY date DESC LIMIT 1")
    .get(channelId) as {
    followers: number;
  };
  db.prepare("UPDATE channels SET followers = ? WHERE id = ?").run(latest.followers, channelId);
}

/**
 * When posts did best: average views by weekday and hour posted (local time),
 * over the last `days` days. Only posts with numbers count. Used for the
 * Analytics heatmap and the Calendar's "good day" hint.
 */
export function bestTimes(days = 90): BestTimes {
  const rows = db
    .prepare(
      `WITH latest AS (
         SELECT m.draftId, m.views, ROW_NUMBER() OVER (PARTITION BY draftId ORDER BY recorded DESC, id DESC) AS rn FROM metrics m
       )
       SELECT CAST(strftime('%w', d.posted, 'localtime') AS INTEGER) AS weekday,
              CAST(strftime('%H', d.posted, 'localtime') AS INTEGER) AS hour,
              COUNT(*) AS posts, AVG(l.views) AS avgViews
       FROM drafts d JOIN latest l ON l.draftId = d.id AND l.rn = 1
       WHERE d.status = 'posted' AND d.posted IS NOT NULL AND l.views IS NOT NULL
         AND date(d.posted, 'localtime') >= date('now', 'localtime', ?)
       GROUP BY weekday, hour`,
    )
    .all(`-${days} days`) as { weekday: number; hour: number; posts: number; avgViews: number }[];
  const cells = rows.map((r) => ({ ...r, avgViews: Math.round(r.avgViews) }));
  const byDay = WEEKDAYS.map((_, w) => {
    const list = cells.filter((c) => c.weekday === w);
    const posts = list.reduce((n, c) => n + c.posts, 0);
    return {
      weekday: w,
      posts,
      avgViews: posts ? Math.round(list.reduce((n, c) => n + c.avgViews * c.posts, 0) / posts) : null,
    };
  });
  // Only call a day "best" once there is something to compare against.
  const ranked = byDay.filter((d) => d.avgViews !== null && d.posts >= 1).sort((a, b) => b.avgViews! - a.avgViews!);
  const top = cells.filter((c) => c.posts >= 1).sort((a, b) => b.avgViews - a.avgViews)[0];
  return {
    days,
    measured: cells.reduce((n, c) => n + c.posts, 0),
    cells,
    byDay,
    bestDay: ranked.length >= 2 ? ranked[0].weekday : null,
    bestSlot: top && cells.length >= 3 ? { weekday: top.weekday, hour: top.hour } : null,
  };
}
