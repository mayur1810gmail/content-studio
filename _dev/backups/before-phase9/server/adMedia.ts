import type { ClipJob } from "../shared/types.ts";
import { getTool, videoPrompt } from "../shared/tools.ts";
import { assetPath, getAsset, saveBytes } from "./assets.ts";
import { getAd, scenePrompts, setSceneAsset } from "./ads.ts";
import { db, now } from "./db/index.ts";
import { enqueue } from "./jobs/queue.ts";
import { HttpError } from "./lib/http.ts";
import { geminiImage, klingCheck, klingSubmit, openaiImage } from "./media/paid.ts";
import { readFileSync } from "node:fs";
import { referenceImages } from "./cast.ts";

/**
 * Phase 6 paid generation for ad scenes: images (ChatGPT Images via the
 * OpenAI API, or Gemini) and clips (Kling). Every call is locked behind
 * ALLOW_PAID_MEDIA, the service's key, a confirmPaid click and the monthly
 * caps in media/paid.ts. Nothing here runs during tests except against
 * fake servers on 127.0.0.1.
 */

const SERVICES = { openai: "openai-image", gemini: "gemini-image" } as const;

function sceneOf(adId: number, n: number) {
  const ad = getAd(adId);
  if (!Number.isInteger(n) || n < 0 || n >= ad.scenes.length) throw new HttpError(404, "Scene not found.");
  return { ad, scene: ad.scenes[n] };
}

/** Generates one scene image with a paid service and puts it on the scene (to review). */
export async function generateSceneImage(adId: number, n: number, body: any) {
  const { ad } = sceneOf(adId, n);
  const picked = getTool(ad.tools.image, "image");
  const service: keyof typeof SERVICES | undefined =
    body?.service === "openai" || body?.service === "gemini"
      ? body.service
      : picked.inApp === "openai-image"
        ? "openai"
        : picked.inApp === "gemini-image"
          ? "gemini"
          : undefined;
  if (!service) throw new HttpError(400, `${picked.label} is copy and paste only. Upload the image you made there.`);
  const prompt = scenePrompts(ad, n, {
    ...ad.tools,
    image: SERVICES[service] === "openai-image" ? "chatgpt-images" : "gemini-image",
  }).image;
  const { bytes, mime } =
    service === "openai"
      ? await openaiImage(prompt, body?.confirmPaid, ad.brief.format, referenceImages(ad.characterId))
      : await geminiImage(prompt, body?.confirmPaid, ad.brief.format);
  const assetId = saveBytes(bytes, mime, {
    name: `Ad ${ad.id} scene ${n + 1} – ${ad.title.slice(0, 50)}`,
    source: service === "openai" ? "OpenAI image (paid)" : "Gemini image (paid)",
    licence: service === "openai" ? "generated (check OpenAI's terms)" : "generated (check Google's terms)",
    notes: prompt.slice(0, 900),
  });
  setSceneAsset(adId, n, "image", assetId);
  return { assetId };
}

/** The Kling prompt without the copy-paste notes (mode, duration), which the API takes as settings. */
const klingApiPrompt = (text: string) =>
  text
    .split("\n")
    .filter((l) => !/^(Mode|Duration):/.test(l))
    .map((l) => l.replace(/^Prompt:\s*/, "").replace(/^Negative prompt:\s*/, "Avoid: "))
    .join(" ");

/** Sends a scene's image to Kling. The clip arrives later through the ad-clip job. */
export async function startSceneClip(adId: number, n: number, body: any) {
  const { ad, scene } = sceneOf(adId, n);
  if (!scene.image) throw new HttpError(400, "Add and approve the scene image first: Kling animates it.");
  if (scene.imageState === "rejected") throw new HttpError(400, "This image was rejected. Add a better one first.");
  const busy = db
    .prepare("SELECT 1 FROM ad_clips WHERE adId = ? AND scene = ? AND status IN ('queued','running')")
    .get(adId, n);
  if (busy) throw new HttpError(400, "A clip for this scene is already being made.");
  const img = getAsset(scene.image);
  if (!img) throw new HttpError(400, "The scene image is missing from the library.");
  const ctx = { shot: scene.shot, style: ad.style, format: ad.brief.format, seconds: scene.seconds, n: n + 1 };
  const remoteId = await klingSubmit(
    { bytes: readFileSync(assetPath(img)), mime: img.mime ?? "" },
    klingApiPrompt(videoPrompt("kling", ctx)),
    scene.seconds,
    body?.confirmPaid,
  );
  const r = db
    .prepare("INSERT INTO ad_clips (adId, scene, status, remoteId) VALUES (?, ?, 'running', ?)")
    .run(adId, n, remoteId);
  const clipId = Number(r.lastInsertRowid);
  enqueue("ad-clip", { clipId }, { delaySeconds: pollSeconds(), maxAttempts: 3 });
  return { clipId };
}

const pollSeconds = () => Math.max(1, Number(process.env.KLING_POLL_SECONDS) || 15);
const GIVE_UP_MINUTES = 30;

/** Job handler: checks a Kling clip once; queues another check until it is done. */
export async function checkClip(clipId: number) {
  const clip = db.prepare("SELECT * FROM ad_clips WHERE id = ?").get(clipId) as
    (ClipJob & { created: string }) | undefined;
  if (!clip || clip.status === "done" || clip.status === "failed" || !clip.remoteId) return { skipped: true };
  const result = await klingCheck(clip.remoteId);
  if (result.state === "working") {
    const age = (Date.now() - Date.parse(clip.created.replace(" ", "T") + "Z")) / 60_000;
    if (age > GIVE_UP_MINUTES) {
      db.prepare("UPDATE ad_clips SET status = 'failed', error = ?, finished = ? WHERE id = ?").run(
        `Kling took over ${GIVE_UP_MINUTES} minutes. Check your Kling account; the clip may still appear there.`,
        now(),
        clipId,
      );
      return { failed: "timeout" };
    }
    enqueue("ad-clip", { clipId }, { delaySeconds: pollSeconds(), maxAttempts: 3 });
    return { working: true };
  }
  if (result.state === "failed") {
    db.prepare("UPDATE ad_clips SET status = 'failed', error = ?, finished = ? WHERE id = ?").run(
      result.message.slice(0, 500),
      now(),
      clipId,
    );
    return { failed: result.message };
  }
  const ad = getAd(clip.adId);
  const assetId = saveBytes(result.bytes, "video/mp4", {
    name: `Ad ${ad.id} scene ${clip.scene + 1} clip – ${ad.title.slice(0, 40)}`,
    source: "Kling (paid)",
    licence: "generated (check Kling's terms)",
    notes: `Kling task ${clip.remoteId}`,
  });
  if (clip.scene < ad.scenes.length) setSceneAsset(ad.id, clip.scene, "clip", assetId);
  db.prepare("UPDATE ad_clips SET status = 'done', finished = ? WHERE id = ?").run(now(), clipId);
  return { assetId };
}

export const adClips = (adId: number) =>
  db
    .prepare("SELECT id, adId, scene, status, remoteId, error FROM ad_clips WHERE adId = ? ORDER BY id DESC LIMIT 50")
    .all(adId) as ClipJob[];
