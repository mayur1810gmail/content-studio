import { writeFileSync } from "node:fs";
import type { PaidMediaStatus } from "../../shared/types.ts";
import { db } from "../db/index.ts";
import { HttpError } from "../lib/http.ts";

/**
 * Paid voice (ElevenLabs) and image generation (Gemini image models).
 *
 * Three locks stop accidental spending, for example during testing:
 *  1. Nothing runs unless .env says ALLOW_PAID_MEDIA=yes and the key is set.
 *  2. Every request must carry confirmPaid: true, which the app only sends
 *     after a "this costs money" confirmation.
 *  3. Optional monthly caps (ELEVENLABS_MONTHLY_CHARS, IMAGE_MONTHLY_LIMIT),
 *     counted from the paid_usage log, which records every paid call.
 */

const env = (k: string) => process.env[k]?.trim() || "";
const allowed = () => env("ALLOW_PAID_MEDIA").toLowerCase() === "yes";
const cap = (k: string) => {
  const n = Number(env(k));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Units used this calendar month (UTC), from the paid_usage log. */
export const monthUsage = (service: string) =>
  (
    db
      .prepare(
        "SELECT COALESCE(SUM(units), 0) AS n FROM paid_usage WHERE service = ? AND created >= strftime('%Y-%m-01', 'now')",
      )
      .get(service) as { n: number }
  ).n;

const logUsage = (service: string, units: number, detail: string) =>
  db
    .prepare("INSERT INTO paid_usage (service, units, detail) VALUES (?, ?, ?)")
    .run(service, units, detail.slice(0, 200));

function voiceBlock(): string | undefined {
  if (!allowed()) return "Paid media is off. Set ALLOW_PAID_MEDIA=yes in .env to use it.";
  if (!env("ELEVENLABS_API_KEY")) return "Add ELEVENLABS_API_KEY to .env.";
  if (!env("ELEVENLABS_VOICE_ID"))
    return "Add ELEVENLABS_VOICE_ID (a voice from your ElevenLabs Voice Library) to .env.";
}
function imageBlock(): string | undefined {
  if (!allowed()) return "Paid media is off. Set ALLOW_PAID_MEDIA=yes in .env to use it.";
  if (!env("GEMINI_API_KEY")) return "Add GEMINI_API_KEY to .env.";
}
function openaiImageBlock(): string | undefined {
  if (!allowed()) return "Paid media is off. Set ALLOW_PAID_MEDIA=yes in .env to use it.";
  if (!env("OPENAI_API_KEY")) return "Add OPENAI_API_KEY to .env.";
}
function klingBlock(): string | undefined {
  if (!allowed()) return "Paid media is off. Set ALLOW_PAID_MEDIA=yes in .env to use it.";
  if (!env("KLING_API_KEY")) return "Add KLING_API_KEY (Kling developer platform → API Keys) to .env.";
}
/** Images made this month by any paid image service (one shared IMAGE_MONTHLY_LIMIT). */
const monthImages = () => monthUsage("gemini-image") + monthUsage("openai-image");

export function paidStatus(): PaidMediaStatus {
  const v = voiceBlock();
  const i = imageBlock();
  return {
    allowed: allowed(),
    voice: {
      ready: !v,
      service: "ElevenLabs",
      reason: v,
      monthChars: monthUsage("elevenlabs"),
      monthLimit: cap("ELEVENLABS_MONTHLY_CHARS"),
    },
    image: {
      ready: !i,
      service: `Gemini (${env("GEMINI_IMAGE_MODEL") || "gemini-2.5-flash-image"})`,
      reason: i,
      monthImages: monthImages(),
      monthLimit: cap("IMAGE_MONTHLY_LIMIT"),
    },
    openaiImage: {
      ready: !openaiImageBlock(),
      service: `OpenAI (${env("OPENAI_IMAGE_MODEL") || "gpt-image-2"})`,
      reason: openaiImageBlock(),
      monthImages: monthImages(),
      monthLimit: cap("IMAGE_MONTHLY_LIMIT"),
    },
    kling: {
      ready: !klingBlock(),
      service: `Kling (${env("KLING_MODEL") || "kling-2.6"})`,
      reason: klingBlock(),
      monthClips: monthUsage("kling"),
      monthLimit: cap("KLING_MONTHLY_CLIPS"),
    },
  };
}

/** Throws unless paid use is switched on, confirmed for this request, and under the monthly cap. */
function guard(
  block: string | undefined,
  confirmed: unknown,
  service: string,
  units: number,
  capKey: string,
  used = () => monthUsage(service),
) {
  if (block) throw new HttpError(400, block);
  if (confirmed !== true) throw new HttpError(400, "This costs money. Confirm it in the app first.");
  const limit = cap(capKey);
  if (limit != null && used() + units > limit)
    throw new HttpError(
      400,
      `This would pass your monthly limit (${capKey}=${limit}). Raise it in .env or wait for next month.`,
    );
}

async function errorText(r: Response) {
  const body: any = await r.json().catch(() => null);
  const d = body?.detail;
  return (typeof d === "string" ? d : d?.message) ?? body?.error?.message ?? `${r.status} ${r.statusText}`;
}

/** ElevenLabs text to speech (multilingual model reads Hindi). Writes an MP3. */
export async function elevenLabsVoice(text: string, outFile: string, confirmed: unknown) {
  const chars = text.length;
  guard(voiceBlock(), confirmed, "elevenlabs", chars, "ELEVENLABS_MONTHLY_CHARS");
  const base = env("ELEVENLABS_BASE_URL") || "https://api.elevenlabs.io";
  const voice = encodeURIComponent(env("ELEVENLABS_VOICE_ID"));
  const r = await fetch(`${base}/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": env("ELEVENLABS_API_KEY"), "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: env("ELEVENLABS_MODEL") || "eleven_multilingual_v2" }),
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!r.ok) throw new HttpError(502, `ElevenLabs: ${await errorText(r)}`);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (!bytes.length) throw new HttpError(502, "ElevenLabs returned no audio.");
  logUsage("elevenlabs", chars, `voice ${chars} characters`);
  writeFileSync(outFile, bytes);
}

/** Gemini image generation, vertical 9:16. Returns the image bytes and type. */
export async function geminiImage(
  prompt: string,
  confirmed: unknown,
  aspectRatio = "9:16",
): Promise<{ bytes: Buffer; mime: string }> {
  guard(imageBlock(), confirmed, "gemini-image", 1, "IMAGE_MONTHLY_LIMIT", monthImages);
  const base = env("GEMINI_BASE_URL") || "https://generativelanguage.googleapis.com";
  const model = env("GEMINI_IMAGE_MODEL") || "gemini-2.5-flash-image";
  const r = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio } },
    }),
    signal: AbortSignal.timeout(3 * 60_000),
  });
  if (!r.ok) throw new HttpError(502, `Gemini image: ${await errorText(r)}`);
  const j: any = await r.json();
  const part = (j.candidates?.[0]?.content?.parts ?? []).find((p: any) => p.inlineData?.data || p.inline_data?.data);
  const data = part?.inlineData ?? part?.inline_data;
  // Billed once the model answered, image or not.
  logUsage("gemini-image", 1, prompt.slice(0, 120));
  if (!data) throw new HttpError(502, "Gemini returned no image (it may have refused the prompt). Try rewording it.");
  return { bytes: Buffer.from(data.data, "base64"), mime: data.mimeType ?? data.mime_type ?? "image/png" };
}

/** OpenAI image sizes closest to each video format. */
const OPENAI_SIZE: Record<string, string> = { "9:16": "1024x1536", "16:9": "1536x1024", "1:1": "1024x1024" };

/** ChatGPT Images through the OpenAI Images API. Returns PNG bytes. */
export async function openaiImage(
  prompt: string,
  confirmed: unknown,
  format = "9:16",
): Promise<{ bytes: Buffer; mime: string }> {
  guard(openaiImageBlock(), confirmed, "openai-image", 1, "IMAGE_MONTHLY_LIMIT", monthImages);
  const base = env("OPENAI_BASE_URL") || "https://api.openai.com";
  const r = await fetch(`${base}/v1/images/generations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("OPENAI_API_KEY")}` },
    body: JSON.stringify({
      model: env("OPENAI_IMAGE_MODEL") || "gpt-image-2",
      prompt: prompt.slice(0, 30000),
      n: 1,
      size: OPENAI_SIZE[format] ?? "1024x1536",
      quality: env("OPENAI_IMAGE_QUALITY") || "medium",
    }),
    signal: AbortSignal.timeout(4 * 60_000),
  });
  if (!r.ok) throw new HttpError(502, `OpenAI image: ${await errorText(r)}`);
  const j: any = await r.json();
  logUsage("openai-image", 1, prompt.slice(0, 120));
  const b64 = j?.data?.[0]?.b64_json;
  if (!b64) throw new HttpError(502, "OpenAI returned no image (it may have refused the prompt). Try rewording it.");
  return { bytes: Buffer.from(b64, "base64"), mime: "image/png" };
}

// ---- Kling image to video (API key auth, see kling.ai/document-api) ----

const klingBase = () => env("KLING_BASE_URL") || "https://api-singapore.klingai.com";
const klingHeaders = () => ({ Authorization: `Bearer ${env("KLING_API_KEY")}`, "Content-Type": "application/json" });

/** Starts a clip from a first-frame image. Billed once accepted. Returns the Kling task id. */
export async function klingSubmit(
  image: { bytes: Buffer; mime: string },
  prompt: string,
  seconds: number,
  confirmed: unknown,
): Promise<string> {
  guard(klingBlock(), confirmed, "kling", 1, "KLING_MONTHLY_CLIPS");
  if (!["image/png", "image/jpeg"].includes(image.mime))
    throw new HttpError(400, "Kling needs a PNG or JPG image for the first frame.");
  const model = env("KLING_MODEL") || "kling-2.6";
  const duration = seconds > 5 ? 10 : 5;
  const r = await fetch(`${klingBase()}/image-to-video/${encodeURIComponent(model)}`, {
    method: "POST",
    headers: klingHeaders(),
    body: JSON.stringify({
      contents: [
        { type: "prompt", text: prompt.slice(0, 2500) },
        { type: "first_frame", url: image.bytes.toString("base64") },
      ],
      settings: { resolution: env("KLING_RESOLUTION") || "720p", duration },
      options: { watermark_info: { enabled: false } },
    }),
    signal: AbortSignal.timeout(2 * 60_000),
  });
  const j: any = await r.json().catch(() => null);
  if (!r.ok || (j?.code ?? 0) !== 0) throw new HttpError(502, `Kling: ${j?.message ?? `${r.status} ${r.statusText}`}`);
  const id = j?.data?.id;
  if (!id) throw new HttpError(502, "Kling accepted the request but sent no task id.");
  logUsage("kling", 1, `clip ${duration}s: ${prompt.slice(0, 100)}`);
  return String(id);
}

export type KlingState = { state: "working" } | { state: "failed"; message: string } | { state: "done"; bytes: Buffer };

/** Checks a Kling task. Returns the video bytes once it has succeeded. */
export async function klingCheck(taskId: string): Promise<KlingState> {
  const r = await fetch(`${klingBase()}/tasks?task_ids=${encodeURIComponent(taskId)}`, {
    headers: klingHeaders(),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await r.json().catch(() => null);
  if (!r.ok || (j?.code ?? 0) !== 0) throw new Error(`Kling: ${j?.message ?? `${r.status} ${r.statusText}`}`);
  const task = Array.isArray(j?.data) ? j.data[0] : j?.data;
  const status = String(task?.status ?? "");
  if (status === "failed") return { state: "failed", message: task?.message || "Kling could not make this clip." };
  if (status !== "succeeded") return { state: "working" };
  const url = (task?.outputs ?? []).find((o: any) => o?.type === "video")?.url;
  if (!url) return { state: "failed", message: "Kling finished but sent no video link." };
  const v = await fetch(url, { signal: AbortSignal.timeout(5 * 60_000) });
  if (!v.ok) throw new Error(`Could not download the Kling clip (${v.status}).`);
  return { state: "done", bytes: Buffer.from(await v.arrayBuffer()) };
}
