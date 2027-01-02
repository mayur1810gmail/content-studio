import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Trend, TrendBrief, TrendSource, TrendSourceKind } from "../shared/types.ts";
import { createTask, latestTask } from "./agents/tasks.ts";
import { todayLocal } from "./context.ts";
import { db, now, transaction } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";
import { extractJson } from "./lib/json.ts";
import { notify } from "./notifications.ts";
import { renderPrompt } from "./prompts.ts";
import { matchVoice } from "./voices.ts";
import { onIdeaAdded } from "./workflows.ts";

/**
 * Trends radar, from free public feeds only (no keys, no cost):
 * Google Trends daily RSS, Reddit RSS, YouTube channel feeds of
 * competitors, or any https RSS/Atom feed. Fetches only when you click
 * "Fetch now", or once a day if you switch that on. Only the feed address
 * is requested; nothing about you is sent (generic User-Agent).
 */

const KINDS: TrendSourceKind[] = ["google-trends", "reddit", "youtube-channel", "rss"];
const UA = "content-studio/1.0 (personal feed reader)";
const env = (k: string) => process.env[k]?.trim() || "";
const str = (v: unknown, max = 300) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

/** Built-in niche words (English, Hindi, Hinglish). Voices add their own keywords on top. */
export const NICHES: Record<string, string[]> = {
  horror: [
    "horror",
    "ghost",
    "haunted",
    "scary",
    "creepy",
    "paranormal",
    "spirit",
    "curse",
    "demon",
    "exorcis",
    "true crime",
    "mystery",
    "bhoot",
    "bhootiya",
    "chudail",
    "aatma",
    "daravni",
    "darr",
    "bhutiya",
    "भूत",
    "डर",
    "चुड़ैल",
    "आत्मा",
    "रहस्य",
  ],
  cats: ["cat", "cats", "kitten", "kitty", "meow", "feline", "purr", "pet", "billi", "billa", "बिल्ली", "पालतू"],
};

function nicheWords(): Record<string, string[]> {
  const out: Record<string, string[]> = { ...NICHES };
  for (const v of db.prepare("SELECT name, keywords FROM voices").all() as { name: string; keywords: string }[]) {
    const w = v.keywords
      .split(/[,\n]/)
      .map((x) => x.trim().toLowerCase())
      .filter((x) => x.length > 1);
    if (w.length) out[v.name] = [...new Set([...(out[v.name] ?? []), ...w])];
  }
  return out;
}

export function matchNiche(text: string, niche: string): { niche: string | null; hits: number } {
  const t = text.toLowerCase();
  const all = nicheWords();
  const pool = niche !== "any" && all[niche] ? { [niche]: all[niche] } : all;
  let best = { niche: null as string | null, hits: 0 };
  for (const [name, words] of Object.entries(pool)) {
    const hits = words.filter((w) => t.includes(w)).length;
    if (hits > best.hits) best = { niche: name, hits };
  }
  return best;
}

// ---- Sources ----

type SrcRow = Omit<TrendSource, "enabled"> & { enabled: number };
const toSource = (r: SrcRow): TrendSource => ({ ...r, enabled: !!r.enabled });
export const listSources = () =>
  (db.prepare("SELECT * FROM trend_sources ORDER BY id").all() as SrcRow[]).map(toSource);
function getSource(id: number): TrendSource {
  const r = db.prepare("SELECT * FROM trend_sources WHERE id = ?").get(id) as SrcRow | undefined;
  if (!r) throw new HttpError(404, "Source not found.");
  return toSource(r);
}

function cleanValue(kind: TrendSourceKind, raw: string): string {
  const v = raw.trim();
  if (kind === "google-trends") {
    const geo = (v || "IN").toUpperCase();
    if (!/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(geo)) throw new HttpError(400, "Country code like IN or US.");
    return geo;
  }
  if (kind === "reddit") {
    const sub = v.replace(/^(https?:\/\/(www\.)?reddit\.com)?\/?r\//i, "").replace(/\/.*$/, "");
    if (!/^[A-Za-z0-9_]{2,30}$/.test(sub)) throw new HttpError(400, "Subreddit name like nosleep.");
    return sub;
  }
  if (kind === "youtube-channel") {
    const m = v.match(/(UC[A-Za-z0-9_-]{22})/);
    if (!m)
      throw new HttpError(
        400,
        "Paste the channel ID (starts with UC, from the channel's About > Share > Copy channel ID).",
      );
    return m[1];
  }
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new HttpError(400, "Paste the full feed address (https://...).");
  }
  if (u.protocol !== "https:" && !testHost(u)) throw new HttpError(400, "Only https feeds are allowed.");
  if (u.username || u.password) throw new HttpError(400, "Feed addresses can't contain a password.");
  return u.toString();
}

export function saveSource(id: number | null, b: any): TrendSource {
  const kind = KINDS.includes(b?.kind) ? (b.kind as TrendSourceKind) : null;
  if (!kind) throw new HttpError(400, "Pick a source type.");
  const value = cleanValue(kind, str(b?.value, 500));
  const name =
    str(b?.name, 80) ||
    (kind === "google-trends" ? `Google Trends ${value}` : kind === "reddit" ? `r/${value}` : value);
  const niche = str(b?.niche, 60) || "any";
  const enabled = b?.enabled === false ? 0 : 1;
  if (id == null) {
    const r = db
      .prepare("INSERT INTO trend_sources (kind, name, value, niche, enabled) VALUES (?, ?, ?, ?, ?)")
      .run(kind, name, value, niche, enabled);
    return getSource(Number(r.lastInsertRowid));
  }
  getSource(id);
  db.prepare("UPDATE trend_sources SET kind = ?, name = ?, value = ?, niche = ?, enabled = ? WHERE id = ?").run(
    kind,
    name,
    value,
    niche,
    enabled,
    id,
  );
  return getSource(id);
}

export function deleteSource(id: number) {
  getSource(id);
  db.prepare("DELETE FROM trend_sources WHERE id = ?").run(id);
}

/** Starter sources (nothing is fetched until you click). */
export function addStarterSources() {
  if ((db.prepare("SELECT COUNT(*) AS n FROM trend_sources").get() as { n: number }).n) return listSources();
  const add = db.prepare("INSERT INTO trend_sources (kind, name, value, niche) VALUES (?, ?, ?, ?)");
  transaction(() => {
    add.run("google-trends", "Google Trends India", "IN", "any");
    add.run("reddit", "r/nosleep", "nosleep", "horror");
    add.run("reddit", "r/Thetruthishere", "Thetruthishere", "horror");
    add.run("reddit", "r/cats", "cats", "cats");
  });
  return listSources();
}

// ---- Safe fetching ----

function testHost(u: URL) {
  const allow = env("TRENDS_TEST_HOSTS")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  return allow.includes(u.host);
}

const PRIVATE_V4 = [
  [0x0a000000, 8],
  [0x7f000000, 8],
  [0xac100000, 12],
  [0xc0a80000, 16],
  [0xa9fe0000, 16],
  [0x00000000, 8],
  [0x64400000, 10],
  [0xe0000000, 4],
] as const;
export function isPrivateAddress(ip: string): boolean {
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (isIP(ip) === 4) {
    const n = ip.split(".").reduce((a, p) => (a << 8) + Number(p), 0) >>> 0;
    return PRIVATE_V4.some(([base, bits]) => n >>> (32 - bits) === base >>> (32 - bits));
  }
  const l = ip.toLowerCase();
  return l === "::1" || l === "::" || /^f[cd]/.test(l) || /^fe[89ab]/.test(l);
}

/** Fetches a public feed: https only, no private/LAN addresses, no redirects to them, 2 MB max. */
export async function fetchFeed(url: string, hops = 0): Promise<string> {
  const u = new URL(url);
  const test = testHost(u);
  if (!test) {
    if (u.protocol !== "https:") throw new HttpError(400, "Only https feeds are allowed.");
    const host = u.hostname.replace(/^\[|\]$/g, "");
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
    if (!addrs.length) throw new HttpError(502, `Could not find ${u.hostname}.`);
    if (addrs.some((a) => isPrivateAddress(a.address)))
      throw new HttpError(400, "That feed points to a private address.");
  }
  const r = await fetch(u, {
    headers: { "User-Agent": UA, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" },
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  }).catch((e) => {
    throw new HttpError(502, `Could not reach ${u.hostname} (${e.message}).`);
  });
  if (r.status >= 300 && r.status < 400) {
    const loc = r.headers.get("location");
    if (!loc || hops >= 3) throw new HttpError(502, `${u.hostname} redirected too many times.`);
    return fetchFeed(new URL(loc, u).toString(), hops + 1);
  }
  if (!r.ok) throw new HttpError(502, `${u.hostname} answered ${r.status}.`);
  const len = Number(r.headers.get("content-length") || 0);
  if (len > 2_000_000) throw new HttpError(502, "Feed is too big.");
  const text = await r.text();
  if (text.length > 2_000_000) throw new HttpError(502, "Feed is too big.");
  return text;
}

// ---- Tiny RSS/Atom reader (no packages) ----

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const tag = (block: string, name: string) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : "";
};
const attr = (block: string, name: string, a: string) => {
  const m = block.match(new RegExp(`<${name}\\b[^>]*\\b${a}="([^"]*)"`, "i"));
  return m ? decode(m[1]) : "";
};

export type FeedItem = {
  title: string;
  url: string;
  published: string | null;
  views: number | null;
  traffic: number | null;
};
export function parseFeed(xml: string): FeedItem[] {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
  return blocks.slice(0, 60).map((b) => {
    const link = tag(b, "link") || attr(b, "link", "href");
    const date = tag(b, "pubDate") || tag(b, "published") || tag(b, "updated");
    const t = date ? new Date(date) : null;
    const views = attr(b, "media:statistics", "views");
    const traffic = tag(b, "ht:approx_traffic").replace(/[^\d]/g, "");
    return {
      title: tag(b, "title").slice(0, 300),
      url: link.slice(0, 1000),
      published: t && !Number.isNaN(t.getTime()) ? t.toISOString().slice(0, 19).replace("T", " ") : null,
      views: views ? Number(views) : null,
      traffic: traffic ? Number(traffic) : null,
    };
  });
}

function feedUrl(s: TrendSource) {
  switch (s.kind) {
    case "google-trends":
      return `${env("TRENDS_GOOGLE_BASE") || "https://trends.google.com"}/trending/rss?geo=${encodeURIComponent(s.value)}`;
    case "reddit":
      return `${env("REDDIT_BASE") || "https://www.reddit.com"}/r/${encodeURIComponent(s.value)}/top/.rss?t=day`;
    case "youtube-channel":
      return `${env("YOUTUBE_FEED_BASE") || "https://www.youtube.com"}/feeds/videos.xml?channel_id=${encodeURIComponent(s.value)}`;
    default:
      return s.value;
  }
}

const daysSince = (utc: string | null) =>
  utc ? Math.max(0.25, (Date.now() - new Date(`${utc.replace(" ", "T")}Z`).getTime()) / 86_400_000) : null;

export function scoreItem(s: Pick<TrendSource, "kind" | "niche">, it: FeedItem) {
  const m = matchNiche(it.title, s.niche);
  const age = daysSince(it.published);
  const perDay = it.views != null && age ? Math.round(it.views / age) : null;
  const fresh = age == null ? 0.5 : Math.max(0, 2 - age / 3);
  const reach = perDay != null ? Math.log10(perDay + 1) : it.traffic != null ? Math.log10(it.traffic + 1) / 1.5 : 0;
  // A niche source counts as on-topic even if the title has no keyword.
  const topical = m.hits ? Math.min(3, m.hits) * 2 : s.niche !== "any" ? 2 : 0;
  return {
    niche: m.niche ?? (s.niche !== "any" ? s.niche : null),
    perDay,
    score: Math.round((topical + fresh + reach) * 10) / 10,
  };
}

export async function fetchSource(id: number) {
  const s = getSource(id);
  try {
    const items = parseFeed(await fetchFeed(feedUrl(s))).filter((i) => i.title && i.url);
    let added = 0;
    const up = db.prepare(
      `INSERT INTO trends (sourceId, title, url, published, views, score, niche) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(sourceId, url) DO UPDATE SET views = excluded.views, score = excluded.score, fetched = datetime('now')`,
    );
    transaction(() => {
      for (const it of items) {
        const sc = scoreItem(s, it);
        const before = db.prepare("SELECT 1 FROM trends WHERE sourceId = ? AND url = ?").get(s.id, it.url);
        up.run(s.id, it.title, it.url, it.published, it.views ?? it.traffic, sc.score, sc.niche);
        if (!before) added++;
      }
    });
    db.prepare("UPDATE trend_sources SET lastFetched = ?, error = NULL WHERE id = ?").run(now(), s.id);
    return { added, total: items.length };
  } catch (e) {
    db.prepare("UPDATE trend_sources SET lastFetched = ?, error = ? WHERE id = ?").run(
      now(),
      (e as Error).message,
      s.id,
    );
    throw e;
  }
}

export async function fetchAll() {
  const out = { added: 0, sources: 0, errors: [] as string[] };
  for (const s of listSources().filter((x) => x.enabled)) {
    try {
      out.added += (await fetchSource(s.id)).added;
      out.sources++;
    } catch (e) {
      out.errors.push(`${s.name}: ${(e as Error).message}`);
    }
  }
  // Old, untouched items go away after 2 weeks.
  db.prepare("DELETE FROM trends WHERE status = 'new' AND fetched < datetime('now', '-14 days')").run();
  return out;
}

// ---- Listing, saving as ideas ----

export function listTrends(q: { status?: string; niche?: string; sourceId?: string; mine?: string } = {}): Trend[] {
  const where = ["1=1"];
  const args: (string | number)[] = [];
  where.push(q.status && q.status !== "all" ? "t.status = ?" : "t.status != 'dismissed'");
  if (q.status && q.status !== "all") args.push(q.status);
  if (q.niche && q.niche !== "all") {
    where.push("t.niche = ?");
    args.push(q.niche);
  } else if (q.mine === "1") where.push("t.niche IS NOT NULL");
  if (q.sourceId) {
    where.push("t.sourceId = ?");
    args.push(Number(q.sourceId));
  }
  const rows = db
    .prepare(
      `SELECT t.*, s.name AS source, s.kind FROM trends t JOIN trend_sources s ON s.id = t.sourceId
       WHERE ${where.join(" AND ")} ORDER BY t.score DESC, t.id DESC LIMIT 200`,
    )
    .all(...args) as (Omit<Trend, "perDay"> & { kind: TrendSourceKind })[];
  return rows.map((r) => {
    const age = daysSince(r.published);
    return { ...r, perDay: r.kind === "youtube-channel" && r.views != null && age ? Math.round(r.views / age) : null };
  });
}

/** Competitors: each YouTube channel's best videos of the last 30 days by views per day. */
export function competitors() {
  return listSources()
    .filter((s) => s.kind === "youtube-channel")
    .map((s) => {
      const vids = listTrends({ sourceId: String(s.id), status: "all" })
        .filter((t) => (daysSince(t.published) ?? 99) <= 30)
        .sort((a, b) => (b.perDay ?? 0) - (a.perDay ?? 0));
      const avg = vids.length ? Math.round(vids.reduce((a, v) => a + (v.perDay ?? 0), 0) / vids.length) : 0;
      return { source: s, videos: vids.slice(0, 5), avgPerDay: avg, count: vids.length };
    });
}

export function addIdea(text: string, source: string, voiceHint?: string) {
  const voiceId = matchVoice(`${text} ${voiceHint ?? ""}`);
  const r = db
    .prepare("INSERT INTO ideas (text, source, voiceId) VALUES (?, ?, ?)")
    .run(text.slice(0, 500), source, voiceId);
  const id = Number(r.lastInsertRowid);
  onIdeaAdded(id);
  return id;
}

export function updateTrend(id: number, b: any) {
  const t = db.prepare("SELECT * FROM trends WHERE id = ?").get(id) as Trend | undefined;
  if (!t) throw new HttpError(404, "Trend not found.");
  if (b.status === "saved" && !t.ideaId) {
    const ideaId = addIdea(str(b.text, 500) || t.title, "trend", t.niche ?? "");
    db.prepare("UPDATE trends SET status = 'saved', ideaId = ? WHERE id = ?").run(ideaId, id);
    return { ideaId };
  }
  if (["new", "dismissed"].includes(b.status))
    db.prepare("UPDATE trends SET status = ? WHERE id = ?").run(b.status, id);
  return { ok: true };
}

// ---- Trend brief (AI turns trends into ideas for your channels) ----

export function createTrendBrief(provider?: string) {
  const top = listTrends({ mine: "1" })
    .filter((t) => t.status === "new")
    .slice(0, 25);
  const list = top.length
    ? top
    : listTrends()
        .filter((t) => t.status === "new")
        .slice(0, 25);
  if (!list.length) throw new HttpError(400, "Fetch some trends first.");
  const voices = db.prepare("SELECT name, niche, language FROM voices").all() as {
    name: string;
    niche: string;
    language: string;
  }[];
  const r = db.prepare("INSERT INTO trend_briefs DEFAULT VALUES").run();
  const id = Number(r.lastInsertRowid);
  const taskId = createTask(
    "trend-brief",
    id,
    renderPrompt("trend-brief", {
      today: todayLocal(),
      channels: voices.length
        ? voices.map((v) => `- ${v.name}: ${v.niche} (${v.language})`).join("\n")
        : "- Horror stories (Hindi/Hinglish)\n- Pet cat Mishti",
      trends: list
        .map(
          (t) => `- [${t.source}] ${t.title}${t.perDay ? ` (${t.perDay} views/day)` : t.views ? ` (${t.views})` : ""}`,
        )
        .join("\n"),
    }),
    { provider },
  );
  return { id, taskId };
}

export function applyTrendBrief(id: number, reply: string) {
  const j = extractJson(reply, "object") as any;
  const ideas = (Array.isArray(j?.ideas) ? j.ideas : [])
    .map((x: any) => ({ text: str(x?.text, 500), why: str(x?.why, 300), channel: str(x?.channel, 80) }))
    .filter((x: { text: string }) => x.text)
    .slice(0, 12);
  if (!ideas.length) throw new HttpError(400, 'Reply needs {"summary":"","ideas":[{"text":"","why":""}]}.');
  transaction(() => {
    for (const i of ideas) addIdea(i.text, "trend-brief", i.channel);
    db.prepare("UPDATE trend_briefs SET summary = ?, ideas = ? WHERE id = ?").run(
      str(j.summary, 2000) || null,
      JSON.stringify(ideas),
      id,
    );
  });
  notify({
    kind: "trends",
    title: `${ideas.length} new ideas from trends`,
    body: "They're in the Ideas inbox.",
    link: "#ideas",
  });
}

export function listBriefs(): TrendBrief[] {
  return (
    db.prepare("SELECT * FROM trend_briefs ORDER BY id DESC LIMIT 10").all() as (Omit<TrendBrief, "ideas" | "task"> & {
      ideas: string;
    })[]
  ).map((b) => {
    let ideas: TrendBrief["ideas"] = [];
    try {
      ideas = JSON.parse(b.ideas);
    } catch {}
    return { ...b, ideas, task: latestTask("trend-brief", b.id) };
  });
}

// ---- Optional daily fetch (off by default) ----

type Daily = { enabled: boolean; time: string; lastRun: string | null };
export function trendSettings(): Daily {
  const r = db.prepare("SELECT value FROM settings WHERE key = 'trendsDaily'").get() as { value: string } | undefined;
  return { enabled: false, time: "08:00", lastRun: null, ...(r ? JSON.parse(r.value) : {}) };
}
export function saveTrendSettings(b: Partial<Daily>) {
  const cur = trendSettings();
  const next: Daily = {
    enabled: b.enabled !== undefined ? !!b.enabled : cur.enabled,
    time: typeof b.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time) ? b.time : cur.time,
    lastRun: b.lastRun !== undefined ? b.lastRun : cur.lastRun,
  };
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('trendsDaily', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(JSON.stringify(next));
  return next;
}

export function trendsDue() {
  const s = trendSettings();
  if (!s.enabled) return false;
  const today = todayLocal();
  if (s.lastRun === today || new Date().toTimeString().slice(0, 5) < s.time) return false;
  saveTrendSettings({ lastRun: today });
  fetchAll().then(
    (r) =>
      r.added &&
      notify({
        key: `trends:${today}`,
        kind: "trends",
        title: `${r.added} new trends today`,
        body: "Open Trends to save the good ones as ideas.",
        link: "#trends",
      }),
    (e) => console.warn("Daily trends failed:", e.message),
  );
  return true;
}
