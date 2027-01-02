import type { GrowthPlatform, GrowthReport, GrowthRun, GrowthSegment, PastPost } from "../shared/types.ts";
import { latestTask, createTask } from "./agents/tasks.ts";
import { todayLocal } from "./context.ts";
import { db, transaction } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";
import { extractJson } from "./lib/json.ts";
import { notify } from "./notifications.ts";
import { renderPrompt } from "./prompts.ts";
import { accessToken, base, call, graphVersion, secretsOf } from "./publish/connections.ts";
import { addIdea, matchNiche } from "./trends.ts";

/**
 * Growth: learn from every post you've made, including ones from before
 * this app. Past posts come from a CSV export (YouTube Studio, Meta
 * Business Suite), pasted rows, or — once an account is connected — the
 * official APIs (read-only). The analysis is plain arithmetic (free); the
 * "what to post next" ideas are one AI task that uses it.
 */

const PLATFORMS: GrowthPlatform[] = ["youtube", "instagram", "facebook", "linkedin"];
const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[,\s%]/g, ""));
  return Number.isFinite(n) ? n : null;
};

// ---- storing ----

type Incoming = Partial<Omit<PastPost, "id" | "imported" | "updated">> & {
  platform: GrowthPlatform;
  externalId: string;
};

function upsert(p: Incoming) {
  db.prepare(
    `INSERT INTO past_posts (platform, externalId, title, caption, url, format, published, durationSec,
       views, likes, comments, shares, saves, reach, avgViewPct, subsGained, source)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(platform, externalId) DO UPDATE SET
       title = COALESCE(excluded.title, title), caption = COALESCE(excluded.caption, caption),
       url = COALESCE(excluded.url, url), format = excluded.format,
       published = COALESCE(excluded.published, published), durationSec = COALESCE(excluded.durationSec, durationSec),
       views = COALESCE(excluded.views, views), likes = COALESCE(excluded.likes, likes),
       comments = COALESCE(excluded.comments, comments), shares = COALESCE(excluded.shares, shares),
       saves = COALESCE(excluded.saves, saves), reach = COALESCE(excluded.reach, reach),
       avgViewPct = COALESCE(excluded.avgViewPct, avgViewPct), subsGained = COALESCE(excluded.subsGained, subsGained),
       updated = datetime('now')`,
  ).run(
    p.platform,
    p.externalId.slice(0, 200),
    p.title?.slice(0, 300) || null,
    p.caption?.slice(0, 3000) || null,
    p.url?.slice(0, 500) || null,
    p.format || "post",
    p.published || null,
    p.durationSec ?? null,
    p.views ?? null,
    p.likes ?? null,
    p.comments ?? null,
    p.shares ?? null,
    p.saves ?? null,
    p.reach ?? null,
    p.avgViewPct ?? null,
    p.subsGained ?? null,
    p.source ?? "csv",
  );
}

export function listPast(q: { platform?: string; sort?: string; limit?: number } = {}): PastPost[] {
  const where = q.platform && PLATFORMS.includes(q.platform as GrowthPlatform) ? "WHERE platform = ?" : "";
  const order = q.sort === "views" ? "views DESC NULLS LAST" : "published DESC NULLS LAST";
  const args = where ? [q.platform] : [];
  return db
    .prepare(`SELECT * FROM past_posts ${where} ORDER BY ${order} LIMIT ?`)
    .all(...(args as string[]), Math.min(2000, q.limit ?? 500)) as PastPost[];
}

export function deletePast(id: number) {
  db.prepare("DELETE FROM past_posts WHERE id = ?").run(id);
}
export function clearPast(platform: string) {
  if (!PLATFORMS.includes(platform as GrowthPlatform)) throw new HttpError(400, "Unknown platform.");
  return Number(db.prepare("DELETE FROM past_posts WHERE platform = ?").run(platform).changes);
}

// ---- CSV import (YouTube Studio / Meta Business Suite exports, or your own sheet) ----

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const t = text.replace(/^\uFEFF/, "");
  const delim = (t.split("\n")[0].match(/\t/g)?.length ?? 0) > (t.split("\n")[0].match(/,/g)?.length ?? 0) ? "\t" : ",";
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') ((cell += '"'), i++);
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) (row.push(cell), (cell = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

// Header names seen in the real exports, lower-cased. First match wins.
const COLS: Record<string, string[]> = {
  id: ["content", "video id", "post id", "media id", "id"],
  title: ["video title", "title", "post title"],
  caption: ["description", "caption", "post text", "message", "text"],
  url: ["permalink", "url", "link", "post link", "video url"],
  published: ["video publish time", "publish time", "published", "date posted", "posted", "date", "created"],
  duration: ["duration (sec)", "duration", "length (sec)", "length"],
  views: ["views", "plays", "video views", "impressions (views)"],
  likes: ["likes", "reactions", "like count"],
  comments: ["comments added", "comments", "comment count"],
  shares: ["shares", "share count"],
  saves: ["saves", "saved"],
  reach: ["reach", "accounts reached", "impressions"],
  avgViewPct: ["average percentage viewed (%)", "average percentage viewed", "avg % viewed", "retention"],
  subs: ["subscribers", "subscribers gained", "follows", "new followers"],
  type: ["post type", "type", "content type", "format"],
};

function toDate(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  // "Jan 5, 2025", "2025-01-05", "01/05/2025 10:00", ISO…
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace("T", " ");
}

function toSeconds(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const parts = s.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return null;
  return parts.reduce((a, n) => a * 60 + n, 0);
}

export function formatOf(platform: GrowthPlatform, type: string, duration: number | null): string {
  const t = type.toLowerCase();
  if (/reel/.test(t)) return "reel";
  if (/short/.test(t)) return "short";
  if (/carousel|album/.test(t)) return "carousel";
  if (/story/.test(t)) return "story";
  if (/live/.test(t)) return "live";
  if (platform === "youtube") return duration !== null && duration <= 180 ? "short" : "video";
  if (/video/.test(t)) return platform === "instagram" ? "reel" : "video";
  if (/image|photo/.test(t)) return "photo";
  return "post";
}

export function importCsv(platform: unknown, text: unknown) {
  if (!PLATFORMS.includes(platform as GrowthPlatform)) throw new HttpError(400, "Pick a platform.");
  const p = platform as GrowthPlatform;
  if (typeof text !== "string" || !text.trim()) throw new HttpError(400, "Paste the CSV or choose the file.");
  if (text.length > 5_000_000) throw new HttpError(400, "That file is too big (5 MB at most).");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new HttpError(400, "The CSV needs a header row and at least one post.");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (k: string) => {
    for (const name of COLS[k]) {
      const i = head.indexOf(name);
      if (i >= 0) return i;
    }
    return -1;
  };
  const at = Object.fromEntries(Object.keys(COLS).map((k) => [k, col(k)])) as Record<string, number>;
  if (at.views < 0 && at.likes < 0)
    throw new HttpError(400, "Couldn't find a Views or Likes column. Check the header row.");
  if (at.title < 0 && at.caption < 0 && at.id < 0)
    throw new HttpError(400, "Couldn't find a title, caption or ID column.");
  let added = 0,
    skipped = 0;
  transaction(() => {
    for (const r of rows.slice(1)) {
      const get = (k: string) => (at[k] >= 0 ? (r[at[k]] ?? "").trim() : "");
      const title = get("title");
      const caption = get("caption");
      if (/^total$/i.test(get("id")) || /^total$/i.test(title)) {
        skipped++;
        continue;
      }
      const duration = toSeconds(get("duration"));
      const published = toDate(get("published"));
      const externalId =
        get("id") ||
        get("url") ||
        `csv:${(title || caption).slice(0, 80)}|${published ?? ""}`.toLowerCase().replace(/\s+/g, " ");
      if (!externalId || externalId === "csv:|") {
        skipped++;
        continue;
      }
      let url = get("url");
      if (!url && p === "youtube" && /^[\w-]{11}$/.test(get("id")))
        url = `https://www.youtube.com/watch?v=${get("id")}`;
      upsert({
        platform: p,
        externalId,
        title: title || caption.split("\n")[0].slice(0, 150),
        caption: caption || null,
        url: url || null,
        format: formatOf(p, get("type"), duration),
        published,
        durationSec: duration,
        views: num(get("views")),
        likes: num(get("likes")),
        comments: num(get("comments")),
        shares: num(get("shares")),
        saves: num(get("saves")),
        reach: num(get("reach")),
        avgViewPct: num(get("avgViewPct")),
        subsGained: num(get("subs")),
        source: "csv",
      });
      added++;
    }
  });
  return {
    added,
    skipped,
    columns: Object.entries(at)
      .filter(([, i]) => i >= 0)
      .map(([k]) => k),
  };
}

// ---- API import (read-only; needs the account connected) ----

const MAX_IMPORT = 1000;

function checkNext(next: string, origin: string) {
  // Only follow paging links back to the same service (never anywhere else).
  try {
    return new URL(next).origin === new URL(origin).origin ? next : null;
  } catch {
    return null;
  }
}

function isoDuration(d: string): number | null {
  const m = d?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  return (Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

export async function importYoutube(limit = 300) {
  const { token } = await accessToken("youtube");
  const api = `${base("YOUTUBE_API_BASE", "https://www.googleapis.com")}/youtube/v3`;
  const h = { headers: { Authorization: `Bearer ${token}` } };
  const ch = await call("YouTube", `${api}/channels?part=contentDetails&mine=true`, h);
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new HttpError(502, "YouTube didn't return your uploads list.");
  const ids: string[] = [];
  let page = "";
  const cap = Math.min(MAX_IMPORT, Math.max(1, limit));
  while (ids.length < cap) {
    const j = await call(
      "YouTube",
      `${api}/playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(uploads)}${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
      h,
    );
    for (const it of j.items ?? []) if (it.contentDetails?.videoId) ids.push(it.contentDetails.videoId);
    page = j.nextPageToken ?? "";
    if (!page) break;
  }
  let added = 0;
  for (let i = 0; i < Math.min(ids.length, cap); i += 50) {
    const batch = ids.slice(i, i + 50);
    const j = await call(
      "YouTube",
      `${api}/videos?part=snippet,contentDetails,statistics&id=${batch.map(encodeURIComponent).join(",")}`,
      h,
    );
    transaction(() => {
      for (const v of j.items ?? []) {
        const dur = isoDuration(v.contentDetails?.duration ?? "");
        upsert({
          platform: "youtube",
          externalId: v.id,
          title: str(v.snippet?.title, 300),
          caption: str(v.snippet?.description, 3000) || null,
          url: `https://www.youtube.com/watch?v=${v.id}`,
          format: formatOf("youtube", "", dur),
          published: v.snippet?.publishedAt ? toDate(v.snippet.publishedAt) : null,
          durationSec: dur,
          views: num(v.statistics?.viewCount),
          likes: num(v.statistics?.likeCount),
          comments: num(v.statistics?.commentCount),
          source: "api",
        });
        added++;
      }
    });
  }
  return { added };
}

export async function importInstagram(limit = 300, withInsights = true) {
  const s = secretsOf("meta");
  if (!s.igUserId) throw new HttpError(400, "Add your Instagram account ID on the Publish page first.");
  const graph = `${base("GRAPH_API_BASE", "https://graph.facebook.com")}/${graphVersion()}`;
  const t = encodeURIComponent(s.token);
  const fields = "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count";
  let url: string | null =
    `${graph}/${encodeURIComponent(s.igUserId)}/media?fields=${fields}&limit=50&access_token=${t}`;
  const cap = Math.min(MAX_IMPORT, Math.max(1, limit));
  const items: any[] = [];
  while (url && items.length < cap) {
    const j = await call("Instagram", url);
    items.push(...(j.data ?? []));
    url = j.paging?.next ? checkNext(j.paging.next, graph) : null;
  }
  let added = 0,
    insights = 0;
  for (const m of items.slice(0, cap)) {
    const row: Incoming = {
      platform: "instagram",
      externalId: m.id,
      title: str(m.caption, 150).split("\n")[0] || null,
      caption: str(m.caption, 3000) || null,
      url: m.permalink ?? null,
      format: formatOf("instagram", `${m.media_product_type ?? ""} ${m.media_type ?? ""}`, null),
      published: m.timestamp ? toDate(m.timestamp) : null,
      likes: num(m.like_count),
      comments: num(m.comments_count),
      source: "api",
    };
    if (withInsights) {
      // Needs the insights permission; posts still import without it.
      const ins = await call(
        "Instagram",
        `${graph}/${encodeURIComponent(m.id)}/insights?metric=views,reach,saved,shares&access_token=${t}`,
      ).catch(() => null);
      for (const x of ins?.data ?? []) {
        const v = num(x.values?.[0]?.value ?? x.total_value?.value);
        if (x.name === "views") row.views = v;
        if (x.name === "reach") row.reach = v;
        if (x.name === "saved") row.saves = v;
        if (x.name === "shares") row.shares = v;
      }
      if (ins) insights++;
    }
    upsert(row);
    added++;
  }
  return { added, insights };
}

// ---- analysis (free, arithmetic) ----

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function languageOf(text: string): string {
  if (/[\u0900-\u097F]/.test(text)) return "Hindi";
  const w = text.toLowerCase();
  const hinglish =
    /\b(hai|hain|kya|kaise|nahi|mera|meri|tera|bhai|yaar|raat|kahani|sach|dekho|kyun|wala|wali|aur|mujhe|ghar|bhoot|billi|pyaar)\b/g;
  return (w.match(hinglish)?.length ?? 0) >= 2 ? "Hinglish" : "English";
}

export function hookOf(title: string): string {
  const t = title.trim();
  if (!t) return "none";
  if (/\?\s*$|^(why|what|how|who|kya|kaise|kyun|kaun)\b/i.test(t)) return "question";
  if (/^(pov|when|that moment)\b/i.test(t)) return "POV";
  if (/\d/.test(t)) return "number";
  if (/\b(true story|real|sach|caught on|based on)\b/i.test(t)) return "true story";
  if (/\.\.\.|…/.test(t)) return "cliffhanger";
  if (/\b(never|don't|mat|warning|stop)\b/i.test(t)) return "warning";
  if (/\b[A-Z]{4,}\b/.test(t)) return "shout";
  return "statement";
}

const lengthBucket = (s: number | null) =>
  s === null ? null : s <= 30 ? "≤30s" : s <= 60 ? "31–60s" : s <= 180 ? "1–3 min" : s <= 600 ? "3–10 min" : "10+ min";
const titleBucket = (t: string) => {
  const n = t.trim().length;
  return n === 0 ? null : n <= 30 ? "short title (≤30)" : n <= 60 ? "medium title (31–60)" : "long title (60+)";
};
const engagement = (p: PastPost) => {
  const v = p.views || p.reach;
  if (!v) return null;
  return ((p.likes ?? 0) + (p.comments ?? 0) + (p.shares ?? 0) + (p.saves ?? 0)) / v;
};

function localParts(published: string | null) {
  if (!published) return null;
  const d = new Date(published.replace(" ", "T") + "Z");
  return { weekday: WEEKDAYS[d.getDay()], hour: d.getHours(), month: d.toLocaleDateString("en-CA").slice(0, 7) };
}

const STOP = new Set(
  "the a an and or of to in on for with is it this that my your i you me we at by from be are was how what why who hai ka ki ke ko se me mein aur ye yeh wo is se part new video shorts short reel #shorts".split(
    " ",
  ),
);
const words = (t: string) =>
  [
    ...new Set(
      t
        .toLowerCase()
        .replace(/https?:\S+/g, " ")
        .match(/[#\p{L}\p{N}]{3,}/gu) ?? [],
    ),
  ].filter((w) => !STOP.has(w));

export function analyse(platform?: string): GrowthReport {
  const all = listPast({ platform, limit: 2000 });
  const posts = all.filter((p) => (p.views ?? p.reach ?? p.likes) !== null);
  const metric = (p: PastPost) => p.views ?? p.reach ?? (p.likes !== null ? p.likes * 20 : 0);
  const overall = median(posts.map(metric)) ?? 0;
  const byPlatform = PLATFORMS.map((pl) => ({
    platform: pl,
    posts: all.filter((p) => p.platform === pl).length,
  })).filter((x) => x.posts);

  const seg = (name: string, key: (p: PastPost) => string | null): GrowthSegment[] => {
    const map = new Map<string, PastPost[]>();
    for (const p of posts) {
      const k = key(p);
      if (k) map.set(k, [...(map.get(k) ?? []), p]);
    }
    return [...map]
      .map(([k, list]) => {
        const med = median(list.map(metric)) ?? 0;
        const eng = median(list.map(engagement).filter((x): x is number => x !== null));
        return {
          group: name,
          key: k,
          posts: list.length,
          medianViews: med,
          lift: overall ? Math.round((med / overall) * 100) / 100 : null,
          engagement: eng === null ? null : Math.round(eng * 10000) / 100,
        };
      })
      .sort((a, b) => b.medianViews - a.medianViews);
  };

  const text = (p: PastPost) => `${p.title ?? ""} ${p.caption ?? ""}`;
  const segments: Record<string, GrowthSegment[]> = {
    format: seg("format", (p) => p.format),
    topic: seg("topic", (p) => matchNiche(text(p), "any").niche ?? "other"),
    language: seg("language", (p) => languageOf(text(p))),
    hook: seg("hook", (p) => hookOf(p.title ?? "")),
    length: seg("length", (p) => lengthBucket(p.durationSec)),
    title: seg("title", (p) => titleBucket(p.title ?? "")),
    weekday: seg("weekday", (p) => localParts(p.published)?.weekday ?? null),
    hour: seg("hour", (p) => {
      const h = localParts(p.published)?.hour;
      return h === undefined ? null : `${String(h).padStart(2, "0")}:00`;
    }),
  };
  if (!platform) segments.platform = seg("platform", (p) => p.platform);

  // Month by month: posts and median views.
  const months = new Map<string, PastPost[]>();
  for (const p of posts) {
    const m = localParts(p.published)?.month;
    if (m) months.set(m, [...(months.get(m) ?? []), p]);
  }
  const timeline = [...months]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-18)
    .map(([month, list]) => ({ month, posts: list.length, medianViews: median(list.map(metric)) ?? 0 }));
  const recent = timeline.slice(-3);
  const before = timeline.slice(-6, -3);
  const avg = (l: typeof timeline) => (l.length ? l.reduce((n, x) => n + x.medianViews, 0) / l.length : 0);
  const trend =
    recent.length && before.length && avg(before)
      ? Math.round(((avg(recent) - avg(before)) / avg(before)) * 100)
      : null;

  // Words that show up more in the top quarter than the bottom quarter.
  const sorted = [...posts].sort((a, b) => metric(b) - metric(a));
  const q = Math.max(1, Math.floor(sorted.length / 4));
  const top = sorted.slice(0, q);
  const bottom = sorted.slice(-q);
  const count = (list: PastPost[]) => {
    const m = new Map<string, number>();
    for (const p of list) for (const w of words(p.title ?? p.caption ?? "")) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  };
  const tc = count(top);
  const bc = count(bottom);
  const winningWords = [...tc]
    .filter(([, n]) => n >= 2)
    .map(([w, n]) => ({ word: w, top: n, bottom: bc.get(w) ?? 0 }))
    .filter((x) => x.top > x.bottom)
    .sort((a, b) => b.top - b.bottom - (a.top - a.bottom))
    .slice(0, 12);

  const best = (g: GrowthSegment[]) => g.find((s) => s.posts >= 3 && (s.lift ?? 0) >= 1.15);
  const worst = (g: GrowthSegment[]) => [...g].reverse().find((s) => s.posts >= 3 && (s.lift ?? 1) <= 0.75);
  const tips: string[] = [];
  const name: Record<string, string> = {
    format: "Format",
    topic: "Topic",
    language: "Language",
    hook: "Title style",
    length: "Length",
    title: "Title length",
    weekday: "Day",
    hour: "Time",
    platform: "Platform",
  };
  for (const [g, list] of Object.entries(segments)) {
    const b = best(list);
    if (b) tips.push(`${name[g]}: "${b.key}" gets ${b.lift}× your usual views (${b.posts} posts). Do more of it.`);
    const w = worst(list);
    if (w && w.key !== b?.key)
      tips.push(
        `${name[g]}: "${w.key}" gets only ${w.lift}× your usual views (${w.posts} posts). Change it or do less.`,
      );
  }
  if (trend !== null)
    tips.unshift(
      trend >= 0
        ? `Your last 3 months are up ${trend}% on the 3 before. Keep the pattern.`
        : `Your last 3 months are down ${-trend}% on the 3 before. Look at what changed.`,
    );
  const perWeek = recent.length
    ? Math.round((recent.reduce((n, x) => n + x.posts, 0) / recent.length / 4.3) * 10) / 10
    : null;

  return {
    platform: (platform as GrowthPlatform) ?? null,
    total: all.length,
    measured: posts.length,
    medianViews: overall,
    byPlatform,
    timeline,
    trend,
    perWeek,
    segments,
    winningWords,
    top: sorted.slice(0, 10),
    weak: sorted.length >= 8 ? sorted.slice(-5).reverse() : [],
    tips: tips.slice(0, 12),
    run: latestRun(),
  };
}

function latestRun(): GrowthRun | null {
  const r = db.prepare("SELECT * FROM growth_reports ORDER BY id DESC LIMIT 1").get() as
    { id: number; platform: string | null; summary: string | null; ideas: string; created: string } | undefined;
  if (!r) return null;
  let ideas: GrowthRun["ideas"] = [];
  try {
    ideas = JSON.parse(r.ideas);
  } catch {
    // keep empty
  }
  return {
    id: r.id,
    platform: r.platform,
    summary: r.summary,
    ideas,
    created: r.created,
    task: latestTask("next-content", r.id),
  };
}

// ---- next content (one AI task) ----

export function suggestNext(platform: string | undefined, count: unknown, provider?: string) {
  const rep = analyse(platform);
  if (rep.measured < 5) throw new HttpError(400, "Import at least 5 past posts with numbers first.");
  const n = Math.min(12, Math.max(3, Number(count) || 6));
  const line = (p: PastPost) =>
    `- [${p.platform} ${p.format}${p.durationSec ? ` ${p.durationSec}s` : ""}] "${(p.title ?? p.caption ?? "").slice(0, 120)}" — ${p.views ?? p.reach ?? "?"} views, ${p.likes ?? 0} likes, ${p.comments ?? 0} comments${p.published ? `, ${p.published.slice(0, 10)}` : ""}`;
  const segText = Object.entries(rep.segments)
    .map(
      ([g, l]) =>
        `${g}: ` +
        l
          .filter((s) => s.posts >= 2)
          .slice(0, 6)
          .map((s) => `${s.key} ${s.lift ?? "?"}× (${s.posts})`)
          .join(", "),
    )
    .join("\n");
  const voices = db.prepare("SELECT name, niche, language FROM voices").all() as {
    name: string;
    niche: string;
    language: string;
  }[];
  const r = db.prepare("INSERT INTO growth_reports (platform) VALUES (?)").run(platform || null);
  const id = Number(r.lastInsertRowid);
  const taskId = createTask(
    "next-content",
    id,
    renderPrompt("next-content", {
      today: todayLocal(),
      platform: platform || "all platforms",
      count: String(n),
      channels: voices.length
        ? voices.map((v) => `- ${v.name}: ${v.niche} (${v.language})`).join("\n")
        : "- Horror stories (Hindi / English / Hinglish)\n- Pet cat Mishti",
      summary: `${rep.total} posts, median ${rep.medianViews} views${rep.trend !== null ? `, last 3 months ${rep.trend >= 0 ? "+" : ""}${rep.trend}%` : ""}${rep.perWeek !== null ? `, about ${rep.perWeek} posts a week lately` : ""}.`,
      segments: segText,
      words: rep.winningWords.map((w) => w.word).join(", ") || "(not enough posts yet)",
      top: rep.top.map(line).join("\n"),
      weak: rep.weak.map(line).join("\n") || "(not enough posts yet)",
      tips: rep.tips.map((t) => `- ${t}`).join("\n"),
    }),
    { provider },
  );
  return { id, taskId };
}

export function applyNextContent(id: number, reply: string) {
  const j = extractJson(reply, "object") as any;
  const ideas = (Array.isArray(j?.ideas) ? j.ideas : [])
    .map((x: any) => ({
      text: str(x?.text, 500),
      why: str(x?.why, 300),
      format: str(x?.format, 60),
      hook: str(x?.hook, 200),
      channel: str(x?.channel, 80),
    }))
    .filter((x: { text: string }) => x.text)
    .slice(0, 12);
  if (!ideas.length) throw new HttpError(400, 'Reply needs {"summary":"","ideas":[{"text":"","why":""}]}.');
  transaction(() => {
    for (const i of ideas)
      addIdea(i.hook ? `${i.text} — hook: ${i.hook}` : i.text, "growth", `${i.channel} ${i.format}`);
    db.prepare("UPDATE growth_reports SET summary = ?, ideas = ? WHERE id = ?").run(
      str(j.summary, 2000) || null,
      JSON.stringify(ideas),
      id,
    );
  });
  notify({
    kind: "growth",
    title: `${ideas.length} next-content ideas`,
    body: "Based on what worked in your past posts. They're in the Ideas inbox.",
    link: "#ideas",
  });
}
