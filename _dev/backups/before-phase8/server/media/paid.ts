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
      service: `OpenAI (${env("OPENAI_IMAGE_MODEL") || "gpt-image-2.6-sunburst"})`,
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
const OPENAI_SIZE: Record<string, string> = {
  "9:16": "1024x1536",
  "16:9": "1536x1024",
  "1:1": "1024x1024",
  "4:5": "1024x1536",
};

/** ChatGPT Images through the OpenAI Images API. Returns PNG bytes. */
export async function openaiImage(
  prompt: string,
  confirmed: unknown,
  format = "9:16",
  refs: { bytes: Buffer; mime: string }[] = [],
): Promise<{ bytes: Buffer; mime: string }> {
  guard(openaiImageBlock(), confirmed, "openai-image", 1, "IMAGE_MONTHLY_LIMIT", monthImages);
  const base = env("OPENAI_BASE_URL") || "https://api.openai.com";
  const model = env("OPENAI_IMAGE_MODEL") || "gpt-image-2.6-sunburst";
  const size = OPENAI_SIZE[format] ?? "1024x1536";
  const quality = env("OPENAI_IMAGE_QUALITY") || "medium";
  // Phase 7: with reference pictures (a cast member), use the edits endpoint so the character stays the same.
  if (refs.length) {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", prompt.slice(0, 30000));
    form.append("size", size);
    form.append("quality", quality);
    form.append("n", "1");
    refs
      .slice(0, 16)
      .forEach((r, i) =>
        form.append(
          "image[]",
          new Blob([new Uint8Array(r.bytes)], { type: r.mime }),
          `reference-${i + 1}.${r.mime === "image/jpeg" ? "jpg" : r.mime.split("/")[1] || "png"}`,
        ),
      );
    const e = await fetch(`${base}/v1/images/edits`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("OPENAI_API_KEY")}` },
      body: form,
      signal: AbortSignal.timeout(4 * 60_000),
    });
    if (!e.ok) throw new HttpError(502, `OpenAI image: ${await errorText(e)}`);
    const ej: any = await e.json();
    logUsage("openai-image", 1, `with ${refs.length} reference(s): ${prompt.slice(0, 100)}`);
    const eb = ej?.data?.[0]?.b64_json;
    if (!eb) throw new HttpError(502, "OpenAI returned no image (it may have refused the prompt). Try rewording it.");
    return { bytes: Buffer.from(eb, "base64"), mime: "image/png" };
  }
  const r = await fetch(`${base}/v1/images/generations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("OPENAI_API_KEY")}` },
    body: JSON.stringify({
      model,
      prompt: prompt.slice(0, 30000),
      n: 1,
      size,
      quality,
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

// ---- Phase 7: more text-to-speech services (Azure AI Speech, Gemini speech, Sarvam) ----

export type TtsService = "azure" | "gemini-tts" | "sarvam";
const TTS_KEYS: Record<TtsService, string> = {
  azure: "AZURE_SPEECH_KEY",
  "gemini-tts": "GEMINI_API_KEY",
  sarvam: "SARVAM_API_KEY",
};
const TTS_NAMES: Record<TtsService, string> = {
  azure: "Azure AI Speech",
  "gemini-tts": "Gemini speech",
  sarvam: "Sarvam AI",
};
function ttsBlock(service: TtsService): string | undefined {
  if (!allowed()) return "Paid media is off. Set ALLOW_PAID_MEDIA=yes in .env to use it.";
  if (!env(TTS_KEYS[service])) return `Add ${TTS_KEYS[service]} to .env.`;
}
/** Characters spoken this month by the Phase 7 speech services (one shared TTS_MONTHLY_CHARS cap). */
const monthTts = () => monthUsage("azure-tts") + monthUsage("gemini-tts") + monthUsage("sarvam");

export const ttsStatus = () => ({
  monthChars: monthTts(),
  monthLimit: cap("TTS_MONTHLY_CHARS"),
  services: (Object.keys(TTS_KEYS) as TtsService[]).map((s) => ({
    id: s,
    name: TTS_NAMES[s],
    ready: !ttsBlock(s),
    reason: ttsBlock(s),
  })),
});

/** Splits text into pieces under a size limit, at sentence ends where possible. */
export function chunkText(text: string, max: number): string[] {
  const parts = text.replace(/\r/g, "").split(/(?<=[.!?।\n])\s+/);
  const out: string[] = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + " " + p).trim().length > max && cur) {
      out.push(cur.trim());
      cur = "";
    }
    if (p.length > max) {
      for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max));
    } else cur += " " + p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const xml = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Adds a WAV header to raw 16-bit mono PCM. */
export function pcmToWav(pcm: Buffer, rate = 24000): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Finds the first base64 audio payload anywhere in a JSON reply. */
function findAudio(o: any): { data: string; mime: string } | null {
  if (!o || typeof o !== "object") return null;
  const mime = o.mime_type ?? o.mimeType;
  if (typeof o.data === "string" && o.data.length > 100 && (!mime || String(mime).startsWith("audio")))
    return { data: o.data, mime: mime ?? "audio/wav" };
  for (const v of Object.values(o)) {
    const f = findAudio(v);
    if (f) return f;
  }
  return null;
}

/**
 * Speaks text with a paid/locked service. Returns one or more audio pieces
 * (WAV or MP3 bytes) in order; the caller joins them with ffmpeg.
 */
export async function ttsSpeak(
  service: TtsService,
  text: string,
  voice: string,
  confirmed: unknown,
  opts: { lang?: string; style?: string } = {},
): Promise<{ bytes: Buffer; ext: "wav" | "mp3" }[]> {
  if (!TTS_KEYS[service]) throw new HttpError(400, "Unknown voice service.");
  const chars = text.length;
  guard(
    ttsBlock(service),
    confirmed,
    service === "azure" ? "azure-tts" : service,
    chars,
    "TTS_MONTHLY_CHARS",
    monthTts,
  );
  const out: { bytes: Buffer; ext: "wav" | "mp3" }[] = [];

  if (service === "azure") {
    const region = env("AZURE_SPEECH_REGION") || "centralindia";
    const base = env("AZURE_SPEECH_BASE_URL") || `https://${region}.tts.speech.microsoft.com`;
    const v = voice || "hi-IN-SwaraNeural";
    const lang = v.slice(0, 5);
    for (const part of chunkText(text, 3000)) {
      const r = await fetch(`${base}/cognitiveservices/v1`, {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": env("AZURE_SPEECH_KEY"),
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3",
          "User-Agent": "content-studio",
        },
        body: `<speak version='1.0' xml:lang='${lang}'><voice xml:lang='${lang}' name='${xml(v)}'>${xml(part)}</voice></speak>`,
        signal: AbortSignal.timeout(3 * 60_000),
      });
      if (!r.ok)
        throw new HttpError(502, `Azure Speech: ${r.status} ${r.statusText} ${(await r.text()).slice(0, 200)}`);
      out.push({ bytes: Buffer.from(await r.arrayBuffer()), ext: "mp3" });
    }
    logUsage("azure-tts", chars, `${v}: ${chars} characters`);
  } else if (service === "gemini-tts") {
    const base = env("GEMINI_BASE_URL") || "https://generativelanguage.googleapis.com";
    const model = env("GEMINI_TTS_MODEL") || "gemini-3.8-flash-tts";
    for (const part of chunkText(text, 4000)) {
      const spoken = opts.style ? `${opts.style}:\n${part}` : part;
      const r = await fetch(`${base}/v1beta/interactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
        body: JSON.stringify({
          model,
          input: [{ type: "user_input", content: [{ type: "text", text: spoken }] }],
          response_format: { type: "audio" },
          generation_config: { speech_config: [{ voice: voice || "Kore" }] },
        }),
        signal: AbortSignal.timeout(3 * 60_000),
      });
      if (!r.ok) throw new HttpError(502, `Gemini speech: ${await errorText(r)}`);
      const audio = findAudio(await r.json());
      if (!audio) throw new HttpError(502, "Gemini returned no audio.");
      const bytes = Buffer.from(audio.data, "base64");
      out.push({ bytes: /l16|pcm/i.test(audio.mime) ? pcmToWav(bytes) : bytes, ext: "wav" });
    }
    logUsage("gemini-tts", chars, `${voice || "Kore"}: ${chars} characters`);
  } else {
    const base = env("SARVAM_BASE_URL") || "https://api.sarvam.ai";
    for (const part of chunkText(text, 2400)) {
      const r = await fetch(`${base}/text-to-speech`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "api-subscription-key": env("SARVAM_API_KEY") },
        body: JSON.stringify({
          text: part,
          language_code: opts.lang === "en-IN" ? "en-IN" : "hi-IN",
          speaker: voice || "shubh",
          model: env("SARVAM_MODEL") || "bulbul:v3",
          output_audio_codec: "wav",
        }),
        signal: AbortSignal.timeout(3 * 60_000),
      });
      const j: any = await r.json().catch(() => null);
      if (!r.ok) throw new HttpError(502, `Sarvam: ${j?.error?.message ?? `${r.status} ${r.statusText}`}`);
      const b64 = j?.audios?.[0];
      if (!b64) throw new HttpError(502, "Sarvam returned no audio.");
      out.push({ bytes: Buffer.from(b64, "base64"), ext: "wav" });
    }
    logUsage("sarvam", chars, `${voice || "shubh"}: ${chars} characters`);
  }
  return out;
}
