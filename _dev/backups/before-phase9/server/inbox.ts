import { createHash } from "node:crypto";
import type { Comment, CommentFlag } from "../shared/types.ts";
import { createTask } from "./agents/tasks.ts";
import { addEvent } from "./brands.ts";
import { db, transaction } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";
import { extractJson } from "./lib/json.ts";
import { notify } from "./notifications.ts";
import { renderPrompt } from "./prompts.ts";
import { accessToken, base, call, graphVersion, secretsOf } from "./publish/connections.ts";
import { publishingAllowed } from "./publish/index.ts";
import { matchVoice, voiceText } from "./voices.ts";

/**
 * Comments inbox. Comments come in by paste (always works, offline) or by
 * "Fetch comments" for accounts you connected (read-only official APIs,
 * only when you click). The AI suggests replies in the channel's voice;
 * nothing is sent until you approve it, and sending through an API also
 * needs ALLOW_PUBLISHING=yes plus a confirm. Otherwise you copy the reply
 * and mark it sent.
 */

export const INBOX_PLATFORMS = ["youtube", "instagram", "facebook", "linkedin", "other"] as const;
const FLAGS: Exclude<CommentFlag, null>[] = ["brand", "question", "praise", "negative", "spam"];
const str = (v: unknown, max = 4000) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

/** Free first guess, before any AI. */
export function guessFlag(text: string): CommentFlag {
  const t = text.toLowerCase();
  if (
    /(collab|sponsor|brand deal|paid promo|partnership|business (email|enquiry|inquiry)|promote (our|my)|rate card|barter)/.test(
      t,
    )
  )
    return "brand";
  if (/(https?:\/\/|www\.|t\.me\/|whatsapp me|dm for|free followers)/.test(t)) return "spam";
  if (/\?|\b(kaise|kab|kya|kahan|how|when|where|which|what)\b/.test(t)) return "question";
  return null;
}

type Row = Comment;
export function listComments(filter: { status?: string; platform?: string; flag?: string } = {}): Comment[] {
  const where: string[] = [];
  const args: string[] = [];
  if (filter.status && filter.status !== "all") {
    where.push("c.status = ?");
    args.push(filter.status);
  }
  if (filter.platform && filter.platform !== "all") {
    where.push("c.platform = ?");
    args.push(filter.platform);
  }
  if (filter.flag && filter.flag !== "all") {
    where.push("c.flag = ?");
    args.push(filter.flag);
  }
  return db
    .prepare(
      `SELECT c.*, d.title AS post FROM comments c LEFT JOIN drafts d ON d.id = c.draftId
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY (c.flag = 'brand') DESC, c.status = 'new' DESC, COALESCE(c.published, c.created) DESC LIMIT 300`,
    )
    .all(...args) as Row[];
}

export function getComment(id: number): Comment {
  const c = db.prepare("SELECT * FROM comments WHERE id = ?").get(id) as Row | undefined;
  if (!c) throw new HttpError(404, "Comment not found.");
  return c;
}

export const inboxCounts = () =>
  db
    .prepare(
      `SELECT COUNT(*) FILTER (WHERE status = 'new') AS new,
         COUNT(*) FILTER (WHERE status = 'new' AND flag = 'brand') AS brand,
         COUNT(*) FILTER (WHERE replyState IN ('suggested','approved')) AS toSend
       FROM comments`,
    )
    .get() as { new: number; brand: number; toSend: number };

type Incoming = {
  externalId?: string | null;
  author?: string;
  text: string;
  published?: string | null;
  postRef?: string | null;
};

/** Saves new comments, skips ones already saved. Returns how many were new. */
function save(platform: string, items: Incoming[], draftId: number | null): number {
  const ins = db.prepare(
    `INSERT INTO comments (platform, externalId, draftId, postRef, author, text, published, flag)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(platform, externalId) DO NOTHING`,
  );
  let added = 0;
  let brands = 0;
  transaction(() => {
    for (const it of items) {
      const text = str(it.text);
      if (!text) continue;
      const author = str(it.author, 120);
      const ext =
        it.externalId || `manual:${createHash("sha1").update(`${author}\n${text}`).digest("hex").slice(0, 16)}`;
      const flag = guessFlag(text);
      const r = ins.run(platform, ext, draftId, it.postRef ?? null, author, text, it.published ?? null, flag);
      if (r.changes) {
        added++;
        if (flag === "brand") brands++;
      }
    }
  });
  if (brands)
    notify({
      kind: "brand",
      title: `${brands} possible brand deal${brands > 1 ? "s" : ""} in comments`,
      body: "Check the inbox and add them to Brands.",
      link: "#inbox",
    });
  return added;
}

/**
 * Paste comments: one per line as "Name: comment", or a JSON list of
 * {author, text}. Blank lines and lines without text are skipped.
 */
export function importComments(b: any) {
  const platform = INBOX_PLATFORMS.includes(b?.platform) ? b.platform : "other";
  const draftId = Number(b?.draftId) || null;
  if (draftId && !db.prepare("SELECT 1 FROM drafts WHERE id = ?").get(draftId))
    throw new HttpError(404, "Post not found.");
  const raw = str(b?.text, 200_000);
  if (!raw) throw new HttpError(400, "Paste some comments first.");
  let items: Incoming[];
  if (/^\s*\[/.test(raw)) {
    const list = extractJson(raw, "array") as any[];
    items = list.map((x) => ({
      author: x?.author ?? x?.name ?? "",
      text: x?.text ?? x?.comment ?? "",
      externalId: x?.id ? String(x.id) : null,
    }));
  } else {
    items = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const m = l.match(/^@?([^:]{1,60}):\s+(.+)$/);
        return m ? { author: m[1].trim(), text: m[2] } : { author: "", text: l };
      });
  }
  items = items.slice(0, 500);
  return { added: save(platform, items, draftId), total: items.length };
}

// ---- Fetch from connected accounts (read-only, on click) ----

const graph = () => `${base("GRAPH_API_BASE", "https://graph.facebook.com")}/${graphVersion()}`;

async function fetchYouTube(videoId: string): Promise<Incoming[]> {
  const { token } = await accessToken("youtube");
  const j = await call(
    "YouTube",
    `${base("YOUTUBE_API_BASE", "https://www.googleapis.com")}/youtube/v3/commentThreads?part=snippet&maxResults=50&order=time&videoId=${encodeURIComponent(videoId)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return (j.items ?? []).map((t: any) => {
    const s = t.snippet?.topLevelComment?.snippet ?? {};
    return {
      externalId: String(t.id),
      author: s.authorDisplayName ?? "",
      text: s.textOriginal ?? s.textDisplay ?? "",
      published: s.publishedAt ?? null,
      postRef: videoId,
    };
  });
}

async function fetchInstagram(mediaId: string): Promise<Incoming[]> {
  const t = encodeURIComponent(secretsOf("meta").token);
  const j = await call(
    "Instagram",
    `${graph()}/${mediaId}/comments?fields=id,text,username,timestamp&limit=50&access_token=${t}`,
  );
  return (j.data ?? []).map((c: any) => ({
    externalId: String(c.id),
    author: c.username ?? "",
    text: c.text ?? "",
    published: c.timestamp ?? null,
    postRef: mediaId,
  }));
}

async function fetchFacebook(postId: string): Promise<Incoming[]> {
  const t = encodeURIComponent(secretsOf("meta").token);
  const j = await call(
    "Facebook",
    `${graph()}/${postId}/comments?fields=id,message,from,created_time&limit=50&access_token=${t}`,
  );
  return (j.data ?? []).map((c: any) => ({
    externalId: String(c.id),
    author: c.from?.name ?? "",
    text: c.message ?? "",
    published: c.created_time ?? null,
    postRef: postId,
  }));
}

/** Fetches comments on posts the app published (YouTube, Instagram, Facebook). */
export async function syncComments() {
  const pubs = db
    .prepare(
      `SELECT draftId, target, remoteId FROM publications WHERE status = 'published' AND remoteId IS NOT NULL
       AND target IN ('youtube','instagram','facebook') ORDER BY id DESC LIMIT 30`,
    )
    .all() as { draftId: number; target: "youtube" | "instagram" | "facebook"; remoteId: string }[];
  if (!pubs.length) throw new HttpError(400, "No published posts to fetch comments for yet. Paste comments instead.");
  let added = 0;
  const errors: string[] = [];
  for (const p of pubs) {
    try {
      const items =
        p.target === "youtube"
          ? await fetchYouTube(p.remoteId)
          : p.target === "instagram"
            ? await fetchInstagram(p.remoteId)
            : await fetchFacebook(p.remoteId);
      added += save(p.target, items, p.draftId);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return { added, checked: pubs.length, errors: [...new Set(errors)].slice(0, 5) };
}

// ---- AI reply suggestions ----

export function suggestReplies(b: any, provider?: string) {
  const ids: number[] = Array.isArray(b?.ids) ? b.ids.map(Number).filter(Boolean).slice(0, 30) : [];
  const rows = (
    ids.length
      ? db.prepare(`SELECT * FROM comments WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids)
      : db.prepare("SELECT * FROM comments WHERE status = 'new' AND replyState = 'none' ORDER BY id LIMIT 30").all()
  ) as Row[];
  if (!rows.length) throw new HttpError(400, "No new comments to reply to.");
  // The voice of the posts they commented on, else a keyword match.
  const fromPost = rows
    .map((r) =>
      r.draftId
        ? (db
            .prepare("SELECT i.voiceId FROM drafts d JOIN ideas i ON i.id = d.ideaId WHERE d.id = ?")
            .get(r.draftId) as { voiceId: number | null } | undefined)
        : undefined,
    )
    .find((x) => x?.voiceId)?.voiceId;
  const voiceId = Number(b?.voiceId) || fromPost || matchVoice(rows.map((r) => r.text).join("\n"));
  const list = rows
    .map((r) => {
      const post = r.draftId
        ? (db.prepare("SELECT title FROM drafts WHERE id = ?").get(r.draftId) as { title: string } | undefined)
        : undefined;
      return `- id ${r.id} [${r.platform}]${post ? ` on "${post.title}"` : ""} ${r.author || "someone"}: ${r.text.replace(/\s+/g, " ").slice(0, 500)}`;
    })
    .join("\n");
  const taskId = createTask(
    "replies",
    rows[0].id,
    renderPrompt("replies", { voice: voiceText(voiceId), comments: list }),
    { provider },
  );
  return { taskId, count: rows.length };
}

export function applyReplies(_refId: number, reply: string) {
  const list = extractJson(reply, "array") as any[];
  const upd = db.prepare(
    `UPDATE comments SET reply = ?, replyState = CASE WHEN replyState IN ('sent') THEN replyState ELSE 'suggested' END,
     flag = COALESCE(?, flag) WHERE id = ?`,
  );
  let n = 0;
  let brands = 0;
  transaction(() => {
    for (const x of list) {
      const id = Number(x?.id);
      if (!id) continue;
      const flag = FLAGS.includes(x?.flag) ? x.flag : null;
      const before = db.prepare("SELECT flag FROM comments WHERE id = ?").get(id) as
        { flag: string | null } | undefined;
      if (!before) continue;
      const text = str(x?.reply, 1500);
      const r = upd.run(text || null, flag, id);
      if (r.changes) n++;
      if (flag === "brand" && before.flag !== "brand") brands++;
      if (flag === "spam" && !text) db.prepare("UPDATE comments SET replyState = 'none' WHERE id = ?").run(id);
    }
  });
  if (!n) throw new HttpError(400, 'Reply needs [{"id":1,"reply":"","flag":""}] with ids from the list.');
  if (brands)
    notify({ kind: "brand", title: "AI spotted a possible brand deal", body: "See the inbox.", link: "#inbox" });
}

export function updateComment(id: number, b: any): Comment {
  const c = getComment(id);
  if (b.reply !== undefined) {
    const text = str(b.reply, 1500);
    db.prepare("UPDATE comments SET reply = ?, replyState = ? WHERE id = ?").run(
      text || null,
      text ? (c.replyState === "sent" ? "sent" : "approved") : "none",
      id,
    );
  }
  if (b.approve) {
    if (!getComment(id).reply) throw new HttpError(400, "Write a reply first.");
    db.prepare("UPDATE comments SET replyState = 'approved' WHERE id = ? AND replyState != 'sent'").run(id);
  }
  if (b.status !== undefined) {
    if (!["new", "replied", "ignored"].includes(b.status)) throw new HttpError(400, "Unknown status.");
    db.prepare("UPDATE comments SET status = ? WHERE id = ?").run(b.status, id);
  }
  if (b.flag !== undefined)
    db.prepare("UPDATE comments SET flag = ? WHERE id = ?").run(FLAGS.includes(b.flag) ? b.flag : null, id);
  if (b.markSent) {
    if (!getComment(id).reply) throw new HttpError(400, "Write a reply first.");
    db.prepare("UPDATE comments SET replyState = 'sent', status = 'replied', replyError = NULL WHERE id = ?").run(id);
  }
  return getComment(id);
}

export const canSendVia = (platform: string) => ["youtube", "instagram", "facebook"].includes(platform);

/** Posts an approved reply through the platform's API. Needs ALLOW_PUBLISHING=yes and a confirm. */
export async function sendReply(id: number, confirmed: boolean) {
  const c = getComment(id);
  if (!c.reply || c.replyState === "none") throw new HttpError(400, "Write and approve a reply first.");
  if (c.replyState === "sent") throw new HttpError(409, "This reply was already sent.");
  if (c.replyState !== "approved") throw new HttpError(400, "Approve the reply first.");
  if (!canSendVia(c.platform) || !c.externalId || c.externalId.startsWith("manual:"))
    throw new HttpError(400, "This comment was pasted in, so copy the reply and post it yourself, then mark it sent.");
  if (!publishingAllowed())
    throw new HttpError(
      400,
      "Sending is off. Set ALLOW_PUBLISHING=yes in .env to reply from the app, or copy the reply.",
    );
  if (!confirmed) throw new HttpError(400, "This posts on your account. Confirm it in the app first.");
  try {
    if (c.platform === "youtube") {
      const { token } = await accessToken("youtube");
      await call(
        "YouTube",
        `${base("YOUTUBE_API_BASE", "https://www.googleapis.com")}/youtube/v3/comments?part=snippet`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ snippet: { parentId: c.externalId, textOriginal: c.reply } }),
        },
      );
    } else {
      const token = secretsOf("meta").token;
      const path = c.platform === "instagram" ? "replies" : "comments";
      await call(c.platform === "instagram" ? "Instagram" : "Facebook", `${graph()}/${c.externalId}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ message: c.reply, access_token: token }).toString(),
      });
    }
  } catch (e) {
    db.prepare("UPDATE comments SET replyState = 'failed', replyError = ? WHERE id = ?").run((e as Error).message, id);
    throw e;
  }
  db.prepare("UPDATE comments SET replyState = 'sent', status = 'replied', replyError = NULL WHERE id = ?").run(id);
  return getComment(id);
}

/** Turns a brand comment into a lead in Brands, with the comment on its timeline. */
export function commentToBrand(id: number, b: any) {
  const c = getComment(id);
  if (c.brandId) return { brandId: c.brandId };
  const name = str(b?.name, 120) || c.author || `Lead from ${c.platform}`;
  const brandId = transaction(() => {
    const r = db
      .prepare("INSERT INTO brands (name, contact, stage, notes) VALUES (?, ?, 'lead', ?)")
      .run(name, `${c.platform} comment${c.author ? ` by ${c.author}` : ""}`, c.text.slice(0, 1000));
    const bid = Number(r.lastInsertRowid);
    addEvent(bid, "note", `Comment on ${c.platform}: ${c.text}`);
    db.prepare("UPDATE comments SET brandId = ?, flag = 'brand' WHERE id = ?").run(bid, id);
    return bid;
  });
  return { brandId };
}

export function deleteComment(id: number) {
  getComment(id);
  db.prepare("DELETE FROM comments WHERE id = ?").run(id);
}
