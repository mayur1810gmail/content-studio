import { PITCH_STATUSES, type Pitch, type SampleAd } from "../../shared/types.ts";
import { mediaKit } from "../analytics.ts";
import { addEvent, requireBrand } from "../brands.ts";
import { channelsText, todayLabel, todayLocal } from "../context.ts";
import { db, transaction } from "../db/index.ts";
import { HttpError } from "../lib/http.ts";
import { extractJson } from "../lib/json.ts";
import { renderPrompt } from "../prompts.ts";
import { createTask, latestTask } from "./tasks.ts";

/**
 * Brand pitch: the writer gets the brand, my brief and the media kit
 * (real numbers) and returns an email, a short DM and a sample ad idea.
 * The sample ad can become a video script in one click.
 */

type Row = Omit<Pitch, "sampleAd" | "task"> & { sampleAd: string | null };

const toPitch = (r: Row): Pitch => ({
  ...r,
  sampleAd: r.sampleAd ? (JSON.parse(r.sampleAd) as SampleAd) : null,
  task: latestTask("pitch", r.id),
});

export const listPitches = (brandId: number) =>
  (db.prepare("SELECT * FROM pitches WHERE brandId = ? ORDER BY id DESC").all(brandId) as Row[]).map(toPitch);

export function getPitch(id: number): Pitch {
  const r = db.prepare("SELECT * FROM pitches WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Pitch not found.");
  return toPitch(r);
}

export function startPitch(brandId: number, brief: string) {
  const brand = requireBrand(brandId);
  const busy = db
    .prepare(
      `SELECT 1 FROM ai_tasks t JOIN pitches p ON p.id = t.refId
       WHERE t.kind = 'pitch' AND p.brandId = ? AND t.status IN ('queued','running','waiting')`,
    )
    .get(brandId);
  if (busy) throw new HttpError(400, "A pitch for this brand is already being written.");
  const kit = mediaKit().text;
  return transaction(() => {
    const r = db
      .prepare("INSERT INTO pitches (brandId, brief) VALUES (?, ?)")
      .run(brandId, brief.trim().slice(0, 2000) || null);
    const pitchId = Number(r.lastInsertRowid);
    const prompt = renderPrompt("pitch", {
      today: todayLabel(),
      brand: [
        brand.name,
        brand.category && `category: ${brand.category}`,
        brand.website && `website: ${brand.website}`,
        brand.contact && `contact: ${brand.contact}`,
        brand.notes && `notes: ${brand.notes}`,
      ]
        .filter(Boolean)
        .join("\n"),
      brief: brief.trim() || "No specific brief: suggest the best fit.",
      kit,
      channels: channelsText(),
    });
    return { pitchId, taskId: createTask("pitch", pitchId, prompt) };
  });
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Saves the writer's reply (called by the task runner, inside a transaction). */
export function applyPitch(pitchId: number, reply: string) {
  const j = extractJson(reply, "object");
  const email = text(j.email, 5000);
  if (!email) throw new HttpError(400, "The reply had no email text.");
  const ad = j.sample_ad ?? j.sampleAd;
  const scenes = (Array.isArray(ad?.scenes) ? ad.scenes : [])
    .filter((s: any) => typeof s?.narration === "string" && s.narration.trim())
    .slice(0, 12)
    .map((s: any) => ({ narration: s.narration.trim().slice(0, 600), visual: text(s.visual, 600) }));
  const sampleAd: SampleAd | null = scenes.length
    ? { title: text(ad.title, 120) || "Sample ad", hook: text(ad.hook, 300), scenes }
    : null;
  db.prepare(
    `UPDATE pitches SET subject = ?, email = ?, dm = ?, sampleAd = ?,
     status = CASE WHEN status = 'generating' THEN 'draft' ELSE status END WHERE id = ?`,
  ).run(text(j.subject, 200), email, text(j.dm, 1500), sampleAd ? JSON.stringify(sampleAd) : null, pitchId);
}

/** Edit a pitch or move it along: sent / replied / won / lost also update the brand. */
export function updatePitch(id: number, body: Record<string, unknown>) {
  const p = getPitch(id);
  const status = body.status as Pitch["status"] | undefined;
  if (status !== undefined && (!PITCH_STATUSES.includes(status) || status === "generating"))
    throw new HttpError(400, "status must be draft, sent, replied, won or lost.");
  if (status && status !== "draft" && !p.email) throw new HttpError(400, "This pitch has no text yet.");
  transaction(() => {
    for (const f of ["subject", "email", "dm"] as const)
      if (typeof body[f] === "string")
        db.prepare(`UPDATE pitches SET ${f} = ? WHERE id = ?`).run(text(body[f], 5000), id);
    if (!status || status === p.status) return;
    const today = todayLocal();
    db.prepare(
      "UPDATE pitches SET status = ?, sent = COALESCE(sent, CASE WHEN ? = 'sent' THEN ? END) WHERE id = ?",
    ).run(status, status, today, id);
    const subject = (typeof body.subject === "string" && body.subject.trim()) || p.subject || "pitch";
    const stage = (to: string, from: string[]) =>
      db
        .prepare(
          `UPDATE brands SET stage = ? WHERE id = ? AND COALESCE(stage, 'lead') IN (${from.map(() => "?").join(",")})`,
        )
        .run(to, p.brandId, ...from);
    if (status === "sent") {
      addEvent(p.brandId, "pitch", `Pitch sent: ${subject}`);
      stage("pitched", ["lead"]);
    } else if (status === "replied") {
      addEvent(p.brandId, "email", `Replied to pitch: ${subject}`);
      stage("negotiating", ["lead", "pitched", "sample sent"]);
    } else if (status === "won") {
      addEvent(p.brandId, "note", `Deal won from pitch: ${subject}`);
      stage("won", ["lead", "pitched", "sample sent", "negotiating", "lost"]);
    } else if (status === "lost") {
      addEvent(p.brandId, "note", `Pitch lost: ${subject}`);
    }
  });
}

/** Turns the sample ad into a video script (Videos page). */
export function pitchToScript(id: number): number {
  const p = getPitch(id);
  if (!p.sampleAd) throw new HttpError(400, "This pitch has no sample ad.");
  if (p.scriptId && db.prepare("SELECT 1 FROM scripts WHERE id = ?").get(p.scriptId)) return p.scriptId;
  const brand = requireBrand(p.brandId);
  const scenes = p.sampleAd.scenes.map((s) => ({ narration: s.narration, visual: s.visual }));
  return transaction(() => {
    const r = db
      .prepare("INSERT INTO scripts (title, script, look, scenes) VALUES (?, ?, ?, ?)")
      .run(
        `Sample ad – ${brand.name}: ${p.sampleAd!.title}`.slice(0, 200),
        scenes.map((s) => s.narration).join("\n\n"),
        null,
        JSON.stringify(scenes),
      );
    const scriptId = Number(r.lastInsertRowid);
    db.prepare("UPDATE pitches SET scriptId = ? WHERE id = ?").run(scriptId, id);
    addEvent(p.brandId, "note", `Sample ad video script made (Videos): ${p.sampleAd!.title}`);
    return scriptId;
  });
}

export function deletePitch(id: number) {
  getPitch(id);
  transaction(() => {
    db.prepare("DELETE FROM ai_tasks WHERE kind = 'pitch' AND refId = ?").run(id);
    db.prepare("DELETE FROM pitches WHERE id = ?").run(id);
  });
}
