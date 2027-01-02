import type {
  Asset,
  ConnectionPlatform,
  Draft,
  Job,
  Publication,
  PublishTarget,
  QueueItem,
} from "../../shared/types.ts";
import { recordMetrics } from "../analytics.ts";
import { assetPath, getAsset } from "../assets.ts";
import { todayLocal } from "../context.ts";
import { db, now } from "../db/index.ts";
import { updateDraft } from "../drafts.ts";
import { enqueue } from "../jobs/queue.ts";
import { HttpError } from "../lib/http.ts";
import { env, listConnections, secretsOf, settingsOf } from "./connections.ts";
import {
  facebookPost,
  instagramReel,
  instagramStats,
  linkedinPost,
  youtubeStats,
  youtubeUpload,
  type Posted,
} from "./platforms.ts";

/**
 * Publishing with the platforms' official APIs.
 *
 * Safety: nothing is ever posted unless .env says ALLOW_PUBLISHING=yes.
 * "Publish now" also needs an explicit confirmation from the app, only
 * approved drafts can go out, a draft is never posted twice, and
 * auto-publishing at the scheduled time is off per account until switched on.
 */

export const publishingAllowed = () => env("ALLOW_PUBLISHING").toLowerCase() === "yes";

export const TARGET_OF: Record<string, PublishTarget> = {
  "YouTube Short": "youtube",
  "Instagram Post": "instagram",
  Facebook: "facebook",
  LinkedIn: "linkedin",
  "X Thread": "x-intent",
};
const CONNECTION_OF: Record<PublishTarget, ConnectionPlatform | null> = {
  youtube: "youtube",
  instagram: "meta",
  facebook: "meta",
  linkedin: "linkedin",
  "x-intent": null,
};
const NEEDS_VIDEO: PublishTarget[] = ["youtube", "instagram"];
const LABEL: Record<PublishTarget, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  "x-intent": "X",
};

type DraftRow = Draft & {
  assetId: number | null;
  url: string | null;
  idea: string;
  date: string | null;
  time: string | null;
};

const draftRow = (id: number) =>
  db
    .prepare(
      `SELECT d.*, i.text AS idea, s.date, s.time FROM drafts d
       JOIN ideas i ON i.id = d.ideaId LEFT JOIN schedule s ON s.draftId = d.id WHERE d.id = ?`,
    )
    .get(id) as DraftRow | undefined;

const latestPublication = (draftId: number) =>
  (db.prepare("SELECT * FROM publications WHERE draftId = ? ORDER BY id DESC LIMIT 1").get(draftId) as
    Publication | undefined) ?? null;

/**
 * The video or image that will be posted: the one chosen, or (only where a
 * video is required) the latest finished render for the idea.
 */
function mediaFor(d: DraftRow): { asset: Asset; auto: boolean } | null {
  if (d.assetId) {
    const a = getAsset(d.assetId);
    return a ? { asset: a, auto: false } : null;
  }
  const target = TARGET_OF[d.platform];
  if (!target || !NEEDS_VIDEO.includes(target)) return null;
  const r = db
    .prepare(
      `SELECT r.assetId FROM renders r JOIN scripts s ON s.id = r.scriptId
       WHERE s.ideaId = ? AND r.status = 'done' AND r.assetId IS NOT NULL ORDER BY r.id DESC LIMIT 1`,
    )
    .get(d.ideaId) as { assetId: number } | undefined;
  const a = r ? getAsset(r.assetId) : undefined;
  return a ? { asset: a, auto: true } : null;
}

const connected = (p: ConnectionPlatform) => !!db.prepare("SELECT 1 FROM connections WHERE platform = ?").get(p);

function problemFor(d: DraftRow, target: PublishTarget | null, media: ReturnType<typeof mediaFor>): string | null {
  if (!target) return "No official API for this format: post it yourself.";
  if (target === "x-intent") return null;
  const conn = CONNECTION_OF[target]!;
  if (!connected(conn)) return `Connect ${LABEL[target]} first.`;
  if (target === "instagram" && !secretsOf("meta").igUserId) return "Add your Instagram account ID to the connection.";
  if (NEEDS_VIDEO.includes(target) && media?.asset.kind !== "video")
    return "Needs a video: make one in Videos, or pick one here.";
  if (!d.body.trim()) return "The text is empty.";
  return null;
}

function toItem(d: DraftRow): QueueItem {
  const target = TARGET_OF[d.platform] ?? null;
  const media = mediaFor(d);
  return {
    draftId: d.id,
    platform: d.platform,
    title: d.title,
    body: d.body,
    idea: d.idea,
    status: d.status,
    date: d.date,
    time: d.time,
    target,
    media: media ? { id: media.asset.id, name: media.asset.name, kind: media.asset.kind, auto: media.auto } : null,
    needsMedia: !!target && NEEDS_VIDEO.includes(target),
    problem: problemFor(d, target, media),
    publication: latestPublication(d.id),
    url: d.url,
  };
}

/** Everything not rejected: to approve, ready to go, and recently posted. */
export function queue(): QueueItem[] {
  const rows = db
    .prepare(
      `SELECT d.*, i.text AS idea, s.date, s.time FROM drafts d
       JOIN ideas i ON i.id = d.ideaId LEFT JOIN schedule s ON s.draftId = d.id
       WHERE d.status IN ('draft','approved')
          OR (d.status = 'posted' AND d.posted >= datetime('now', '-60 days'))
       ORDER BY COALESCE(s.date, '9999'), COALESCE(s.time, '99'), d.id`,
    )
    .all() as DraftRow[];
  return rows.map(toItem);
}

/** Pick the video / image for a draft (null = automatic). */
export function setMedia(draftId: number, assetId: number | null) {
  const d = draftRow(draftId);
  if (!d) throw new HttpError(404, "Draft not found.");
  if (assetId !== null) {
    const a = getAsset(assetId);
    if (!a || a.kind === "audio") throw new HttpError(400, "Choose a video or image from the library.");
  }
  db.prepare("UPDATE drafts SET assetId = ? WHERE id = ?").run(assetId, draftId);
}

/** Queue a publish job. Manual ones must be confirmed in the app. */
export function publish(draftId: number, opts: { confirm?: unknown; privacy?: unknown; source?: "manual" | "auto" }) {
  const source = opts.source ?? "manual";
  if (!publishingAllowed())
    throw new HttpError(400, "Publishing is off. Set ALLOW_PUBLISHING=yes in .env to post from the app.");
  if (source === "manual" && opts.confirm !== true) throw new HttpError(400, "Confirm in the app before publishing.");
  const d = draftRow(draftId);
  if (!d) throw new HttpError(404, "Draft not found.");
  const item = toItem(d);
  if (item.target === "x-intent") throw new HttpError(400, "X posts open in X for you to post (the X API is paid).");
  if (item.problem) throw new HttpError(400, item.problem);
  if (d.status !== "approved") throw new HttpError(400, "Approve the draft first. Only approved drafts are published.");
  const last = item.publication;
  if (last && (last.status === "published" || last.status === "queued" || last.status === "publishing"))
    throw new HttpError(400, last.status === "published" ? "Already published." : "Already being published.");
  let privacy: string | undefined;
  if (item.target === "youtube") {
    privacy = opts.privacy === undefined ? settingsOf("youtube").privacy : String(opts.privacy);
    if (!["private", "unlisted", "public"].includes(privacy))
      throw new HttpError(400, "privacy must be private, unlisted or public.");
  }
  const r = db
    .prepare("INSERT INTO publications (draftId, target, source, options) VALUES (?, ?, ?, ?)")
    .run(draftId, item.target!, source, JSON.stringify({ privacy, assetId: item.media?.id ?? null }));
  const id = Number(r.lastInsertRowid);
  // One attempt only: retrying a half-finished upload could post twice. Failed ones can be retried by hand.
  enqueue("publish", { publicationId: id }, { maxAttempts: 1 });
  return id;
}

/** Job handler. */
export async function runPublication(id: number, _job?: Job) {
  const p = db.prepare("SELECT * FROM publications WHERE id = ?").get(id) as
    (Publication & { options: string }) | undefined;
  if (!p || p.status !== "queued") return { skipped: p?.status ?? "missing" };
  if (!publishingAllowed()) {
    db.prepare("UPDATE publications SET status = 'failed', error = ?, finished = ? WHERE id = ?").run(
      "Publishing was switched off.",
      now(),
      id,
    );
    return { skipped: "off" };
  }
  db.prepare("UPDATE publications SET status = 'publishing' WHERE id = ?").run(id);
  const d = draftRow(p.draftId)!;
  const opts = JSON.parse(p.options) as { privacy?: string; assetId?: number | null };
  const asset = opts.assetId ? getAsset(opts.assetId) : undefined;
  const text = d.body.trim();
  try {
    let out: Posted;
    if (p.target === "youtube") {
      out = await youtubeUpload(assetPath(asset!), {
        title: (d.title && d.title !== "Demo" ? d.title : d.idea).slice(0, 100),
        description: text,
        privacy: opts.privacy ?? "private",
        tags: (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.slice(1)).slice(0, 15),
      });
    } else if (p.target === "instagram") {
      out = await instagramReel(assetPath(asset!), text);
    } else if (p.target === "facebook") {
      out = await facebookPost(text, asset ? { file: assetPath(asset), mime: asset.mime ?? "video/mp4" } : undefined);
    } else if (p.target === "linkedin") {
      out = await linkedinPost(text);
    } else throw new HttpError(400, "This format can't be published automatically.");
    db.prepare(
      "UPDATE publications SET status = 'published', remoteId = ?, url = ?, error = NULL, finished = ? WHERE id = ?",
    ).run(out.remoteId, out.url, now(), id);
    updateDraft(d.id, { status: "posted" });
    db.prepare("UPDATE drafts SET url = ? WHERE id = ?").run(out.url, d.id);
    return out;
  } catch (e) {
    const message = (e as Error).message;
    db.prepare("UPDATE publications SET status = 'failed', error = ?, finished = ? WHERE id = ?").run(
      message,
      now(),
      id,
    );
    throw new HttpError(502, message); // permanent: never retried automatically
  }
}

/**
 * Scheduler: approved drafts whose date and time have come, on accounts
 * with auto-publish on. A failed automatic attempt is not repeated.
 */
export function autoPublishDue(): number[] {
  if (!publishingAllowed()) return [];
  const on = listConnections()
    .filter((c) => c.connected && c.settings.autoPublish)
    .map((c) => c.platform);
  if (!on.length) return [];
  const today = todayLocal();
  const hhmm = new Date().toTimeString().slice(0, 5);
  const rows = db
    .prepare(
      `SELECT d.*, i.text AS idea, s.date, s.time FROM drafts d
       JOIN ideas i ON i.id = d.ideaId JOIN schedule s ON s.draftId = d.id
       WHERE d.status = 'approved' AND (s.date < ? OR (s.date = ? AND COALESCE(s.time, '09:00') <= ?))
         AND NOT EXISTS (SELECT 1 FROM publications p WHERE p.draftId = d.id)`,
    )
    .all(today, today, hhmm) as DraftRow[];
  const started: number[] = [];
  for (const d of rows) {
    const target = TARGET_OF[d.platform];
    const conn = target ? CONNECTION_OF[target] : null;
    if (!conn || !on.includes(conn)) continue;
    if (toItem(d).problem) continue;
    try {
      started.push(publish(d.id, { source: "auto" }));
    } catch (e) {
      console.warn(`Auto-publish skipped draft ${d.id}: ${(e as Error).message}`);
    }
  }
  return started;
}

/** Pull views, likes and comments for posts published by the app (free, read-only). */
export async function syncStats(): Promise<{ updated: number; errors: string[] }> {
  const rows = db
    .prepare(
      `SELECT p.* FROM publications p JOIN drafts d ON d.id = p.draftId
       WHERE p.status = 'published' AND p.target IN ('youtube','instagram') AND d.status = 'posted'
         AND p.finished >= datetime('now', '-90 days')`,
    )
    .all() as Publication[];
  let updated = 0;
  const errors: string[] = [];
  for (const p of rows) {
    try {
      const stats = p.target === "youtube" ? await youtubeStats(p.remoteId!) : await instagramStats(p.remoteId!);
      if (stats && Object.keys(stats).length) {
        recordMetrics(p.draftId, stats);
        updated++;
      }
    } catch (e) {
      errors.push(`${LABEL[p.target]}: ${(e as Error).message}`);
    }
  }
  return { updated, errors: [...new Set(errors)] };
}

export const publicationsFor = (draftId: number) =>
  db.prepare("SELECT * FROM publications WHERE draftId = ? ORDER BY id DESC").all(draftId) as Publication[];
