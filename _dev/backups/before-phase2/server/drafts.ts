import type { Draft, DraftInput, Idea } from "../shared/types.ts";
import { db, now, transaction } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";

export const getIdea = (id: number) => db.prepare("SELECT * FROM ideas WHERE id = ?").get(id) as Idea | undefined;

export function requireIdea(id: number): Idea {
  const idea = getIdea(id);
  if (!idea) throw new HttpError(404, "Idea not found.");
  return idea;
}

/** Extracts the JSON array of drafts from a model reply, tolerating text around it. */
export function parseReply(reply: string): DraftInput[] {
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  if (start < 0 || end < start)
    throw new HttpError(400, "Could not find the drafts in that reply. Paste the whole answer.");
  // Models sometimes put raw newlines inside JSON strings; escape them.
  const json = reply.slice(start, end + 1).replace(/"(?:\\.|[^"\\])*"/g, (m) => m.replace(/\r?\n/g, "\\n"));
  let list: unknown;
  try {
    list = JSON.parse(json);
  } catch {
    throw new HttpError(400, "Could not read that reply. Paste the whole answer.");
  }
  if (!Array.isArray(list) || !list.length || !list.every((d) => d?.platform && d?.body)) {
    throw new HttpError(400, "The reply is missing platforms or text.");
  }
  return list.map((d) => ({ platform: String(d.platform), title: String(d.title ?? ""), body: String(d.body) }));
}

/** Saves the current title/body of a draft as a version before it changes. */
function snapshot(d: Draft) {
  db.prepare("INSERT INTO versions (draftId, title, body) VALUES (?, ?, ?)").run(d.id, d.title, d.body);
}

/**
 * Saves generated content for an idea. Approved or posted drafts are left
 * alone; an existing open draft for the same platform is updated (its old
 * text kept as a version) instead of deleted.
 */
export function saveGenerated(ideaId: number, items: DraftInput[]) {
  return transaction(() => {
    const result = { created: 0, updated: 0, skipped: [] as string[] };
    const find = db.prepare("SELECT * FROM drafts WHERE ideaId = ? AND platform = ? ORDER BY id DESC LIMIT 1");
    for (const item of items) {
      const existing = find.get(ideaId, item.platform) as Draft | undefined;
      if (existing && (existing.status === "approved" || existing.status === "posted")) {
        result.skipped.push(item.platform);
      } else if (existing) {
        snapshot(existing);
        db.prepare("UPDATE drafts SET title = ?, body = ?, status = 'draft', updated = ? WHERE id = ?").run(
          item.title,
          item.body,
          now(),
          existing.id,
        );
        result.updated++;
      } else {
        db.prepare("INSERT INTO drafts (ideaId, platform, title, body) VALUES (?, ?, ?, ?)").run(
          ideaId,
          item.platform,
          item.title,
          item.body,
        );
        result.created++;
      }
    }
    db.prepare("UPDATE ideas SET status = 'drafted' WHERE id = ? AND status = 'new'").run(ideaId);
    return result;
  });
}

export function updateDraft(id: number, change: { title?: string; body?: string; status?: string }) {
  return transaction(() => {
    const d = db.prepare("SELECT * FROM drafts WHERE id = ?").get(id) as Draft | undefined;
    if (!d) throw new HttpError(404, "Draft not found.");
    const title = change.title ?? d.title;
    const body = change.body ?? d.body;
    if (title !== d.title || body !== d.body) snapshot(d);
    db.prepare("UPDATE drafts SET title = ?, body = ?, status = ?, updated = ? WHERE id = ?").run(
      title,
      body,
      change.status ?? d.status,
      now(),
      id,
    );
  });
}
