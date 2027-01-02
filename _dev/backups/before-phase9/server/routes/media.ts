import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Router } from "express";
import type { MediaStatus, RenderOptions, Scene } from "../../shared/types.ts";
import { adoptFile, parseScenes, requireAsset, saveBytes } from "../assets.ts";
import { db } from "../db/index.ts";
import { enqueue } from "../jobs/queue.ts";
import { HttpError, idParam, route } from "../lib/http.ts";
import { toSrt } from "../media/captions.ts";
import { elevenLabsVoice, geminiImage, paidStatus, ttsSpeak, ttsStatus, type TtsService } from "../media/paid.ts";
import { TTS_VOICES } from "../../shared/tools.ts";
import { writeFileSync } from "node:fs";
import { requireScript, timeline } from "../media/render.ts";
import { ffmpeg, ffmpegVersion, probeDuration } from "../media/tools.ts";
import { listVoices, synthesize } from "../media/voice.ts";

/** Video scripts as editable scene lists, voice-over, captions and rendering. Mounted at /api. */
export const media = Router();

media.get(
  "/media/status",
  route(async (_req, res) => {
    const voices = await listVoices();
    const status: MediaStatus = {
      ffmpeg: await ffmpegVersion(),
      voices,
      hindiVoice: voices.some((v) => v.culture.toLowerCase().startsWith("hi")),
    };
    res.json(status);
  }),
);

media.get(
  "/scripts/:id",
  route((req, res) => {
    const s = requireScript(idParam(req));
    res.json({ ...s, scenes: parseScenes(s) });
  }),
);

/** Save the scene list, style, voice and music of a video script. */
media.put(
  "/scripts/:id",
  route((req, res) => {
    const s = requireScript(idParam(req));
    const b = req.body ?? {};
    const raw: unknown[] = Array.isArray(b.scenes) ? b.scenes : [];
    if (!raw.length || raw.length > 40) throw new HttpError(400, "A video needs 1 to 40 scenes.");
    const scenes: Scene[] = raw.map((x: any, i) => {
      const narration = typeof x?.narration === "string" ? x.narration.trim().slice(0, 2000) : "";
      if (!narration) throw new HttpError(400, `Scene ${i + 1} has no narration.`);
      const seconds = x.seconds == null || x.seconds === "" ? undefined : Number(x.seconds);
      if (seconds !== undefined && !(seconds >= 1 && seconds <= 60))
        throw new HttpError(400, `Scene ${i + 1}: seconds must be 1–60.`);
      const image = x.image == null ? null : requireAsset(x.image, "image").id;
      const clip = x.clip == null ? null : requireAsset(x.clip, "video").id;
      return { narration, visual: typeof x.visual === "string" ? x.visual.slice(0, 1000) : "", seconds, image, clip };
    });
    const voice = b.voiceAssetId == null ? null : requireAsset(b.voiceAssetId, "audio").id;
    const music = b.musicAssetId == null ? null : requireAsset(b.musicAssetId, "audio").id;
    const title = typeof b.title === "string" && b.title.trim() ? b.title.trim().slice(0, 120) : s.title;
    const look = typeof b.look === "string" ? b.look.trim().slice(0, 300) : s.look;
    db.prepare(
      "UPDATE scripts SET title = ?, look = ?, script = ?, scenes = ?, voiceAssetId = ?, musicAssetId = ? WHERE id = ?",
    ).run(title, look, scenes.map((x) => x.narration).join("\n\n"), JSON.stringify(scenes), voice, music, s.id);
    res.json({ ok: true });
  }),
);

/** Voice-over with a Windows voice (offline, free). Saved to the library and set on the script. */
media.post(
  "/scripts/:id/voice",
  route(async (req, res) => {
    const s = requireScript(idParam(req));
    const voice = String(req.body?.voice ?? "");
    const rate = Number(req.body?.rate ?? 0);
    const text = parseScenes(s)
      .map((x) => x.narration)
      .join("\n\n");
    const dir = mkdtempSync(join(tmpdir(), "cs-tts-"));
    try {
      const out = join(dir, "voice.wav");
      await synthesize(text, out, voice, Number.isFinite(rate) ? rate : 0);
      // A voice that can't read the text writes an empty file; catch it now, not at render time.
      await probeDuration(out).catch(() => {
        throw new HttpError(400, "The voice produced no audio for this text. Try another voice, or record your own.");
      });
      const assetId = adoptFile(out, "audio/wav", {
        ideaId: s.ideaId,
        name: `Voice – ${s.title.slice(0, 60)}`,
        source: `Windows voice: ${voice}`,
        licence: "own (generated on this computer)",
      });
      db.prepare("UPDATE scripts SET voiceAssetId = ? WHERE id = ?").run(assetId, s.id);
      res.json({ assetId });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }),
);

media.post(
  "/scripts/:id/render",
  route(async (req, res) => {
    const s = requireScript(idParam(req));
    if (!(await ffmpegVersion()))
      throw new HttpError(400, "ffmpeg is not installed. Install it (free): winget install Gyan.FFmpeg");
    const busy = db.prepare("SELECT 1 FROM renders WHERE scriptId = ? AND status IN ('queued','running')").get(s.id);
    if (busy) throw new HttpError(400, "This video is already being made.");
    const options: RenderOptions = {
      captions: req.body?.captions !== false,
      musicVolume: Math.min(1, Math.max(0, Number(req.body?.musicVolume ?? 0.15) || 0)),
    };
    const r = db.prepare("INSERT INTO renders (scriptId, options) VALUES (?, ?)").run(s.id, JSON.stringify(options));
    const renderId = Number(r.lastInsertRowid);
    enqueue("render-video", { renderId }, { maxAttempts: 1 });
    res.json({ renderId });
  }),
);

media.get(
  "/scripts/:id/renders",
  route((req, res) => {
    res.json(
      db
        .prepare(
          "SELECT r.*, a.file FROM renders r LEFT JOIN assets a ON a.id = r.assetId WHERE r.scriptId = ? ORDER BY r.id DESC LIMIT 20",
        )
        .all(idParam(req)),
    );
  }),
);

/** Captions as .srt, timed to the current voice-over (upload it to YouTube for native captions). */
media.get(
  "/scripts/:id/captions.srt",
  route(async (req, res) => {
    const s = requireScript(idParam(req));
    const { cues } = await timeline(s);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="captions-${s.id}.srt"`);
    res.send(toSrt(cues));
  }),
);

// ---- Paid voice and images (locked unless ALLOW_PAID_MEDIA=yes; each call needs confirmPaid) ----

media.get(
  "/media/paid",
  route((_req, res) => {
    res.json(paidStatus());
  }),
);

media.post(
  "/scripts/:id/voice/paid",
  route(async (req, res) => {
    const s = requireScript(idParam(req));
    const text = parseScenes(s)
      .map((x) => x.narration)
      .join("\n\n");
    if (!text.trim()) throw new HttpError(400, "The script has no narration.");
    const dir = mkdtempSync(join(tmpdir(), "cs-paid-"));
    try {
      const out = join(dir, "voice.mp3");
      await elevenLabsVoice(text, out, req.body?.confirmPaid);
      await probeDuration(out).catch(() => {
        throw new HttpError(502, "ElevenLabs returned audio that can't be read.");
      });
      const assetId = adoptFile(out, "audio/mpeg", {
        ideaId: s.ideaId,
        name: `AI voice – ${s.title.slice(0, 60)}`,
        source: "ElevenLabs (paid)",
        licence: "generated (ElevenLabs paid plan terms)",
        notes: `${text.length} characters`,
      });
      db.prepare("UPDATE scripts SET voiceAssetId = ? WHERE id = ?").run(assetId, s.id);
      res.json({ assetId });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }),
);

media.post(
  "/scripts/:id/scenes/:n/image",
  route(async (req, res) => {
    const s = requireScript(idParam(req));
    const scenes = parseScenes(s);
    const n = Number(req.params.n);
    if (!Number.isInteger(n) || n < 0 || n >= scenes.length) throw new HttpError(404, "Scene not found.");
    const scene = scenes[n];
    const prompt = `${s.look ? s.look + ". " : ""}${scene.visual || scene.narration}. Vertical 9:16, no text, no captions, no watermark.`;
    const { bytes, mime } = await geminiImage(prompt, req.body?.confirmPaid);
    const assetId = saveBytes(bytes, mime, {
      ideaId: s.ideaId,
      name: `Scene ${n + 1} – ${s.title.slice(0, 50)}`,
      source: "Gemini image (paid)",
      licence: "generated (check Google's terms)",
      notes: prompt.slice(0, 900),
    });
    scenes[n] = { ...scene, image: assetId };
    db.prepare("UPDATE scripts SET scenes = ? WHERE id = ?").run(JSON.stringify(scenes), s.id);
    res.json({ assetId });
  }),
);

// ---- Phase 7: more voice services (Azure, Gemini speech, Sarvam), locked like the other paid media ----

media.get(
  "/media/tts",
  route((_req, res) => {
    res.json({ ...ttsStatus(), voices: TTS_VOICES });
  }),
);

/** Voice-over with a speech service. Pieces are joined into one MP3 on this computer. */
media.post(
  "/scripts/:id/voice/service",
  route(async (req, res) => {
    const s = requireScript(idParam(req));
    const service = String(req.body?.service ?? "") as TtsService;
    const text = parseScenes(s)
      .map((x) => x.narration)
      .join("\n\n");
    if (!text.trim()) throw new HttpError(400, "The script has no narration.");
    const voice = String(req.body?.voice ?? "");
    const lang = TTS_VOICES[service]?.find((v) => v.id === voice)?.lang;
    const pieces = await ttsSpeak(service, text, voice, req.body?.confirmPaid, {
      lang: typeof req.body?.lang === "string" ? req.body.lang : lang,
      style: typeof req.body?.style === "string" ? req.body.style.slice(0, 200) : undefined,
    });
    const dir = mkdtempSync(join(tmpdir(), "cs-tts-"));
    try {
      const names = pieces.map((p, i) => {
        const n = `part${i}.${p.ext}`;
        writeFileSync(join(dir, n), p.bytes);
        return n;
      });
      writeFileSync(join(dir, "list.txt"), names.map((n) => `file '${n}'`).join("\n"));
      await ffmpeg(
        ["-f", "concat", "-safe", "0", "-i", "list.txt", "-c:a", "libmp3lame", "-q:a", "3", "voice.mp3"],
        dir,
      );
      await probeDuration(join(dir, "voice.mp3")).catch(() => {
        throw new HttpError(502, "The voice service returned audio that can't be read.");
      });
      const assetId = adoptFile(join(dir, "voice.mp3"), "audio/mpeg", {
        ideaId: s.ideaId,
        name: `AI voice – ${s.title.slice(0, 60)}`,
        source: `${service} (${voice || "default voice"})`,
        licence: "generated (check the service's terms)",
        notes: `${text.length} characters`,
      });
      db.prepare("UPDATE scripts SET voiceAssetId = ? WHERE id = ?").run(assetId, s.id);
      res.json({ assetId });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }),
);
