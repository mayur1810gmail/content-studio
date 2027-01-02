import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Asset, Render, RenderOptions, Scene, Script } from "../../shared/types.ts";
import { adoptFile, assetPath, getAsset, parseScenes } from "../assets.ts";
import { db, now } from "../db/index.ts";
import { HttpError } from "../lib/http.ts";
import { cues, sceneDurations, toAss } from "./captions.ts";
import { ffmpeg, probeDuration } from "./tools.ts";

const FPS = 30;
/** Output size for each format (Phase 6 adds horizontal and square). */
const SIZES: Record<string, [number, number]> = {
  "9:16": [1080, 1920],
  "16:9": [1920, 1080],
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
};
export const sizeOf = (format: string | null | undefined) => SIZES[format ?? ""] ?? SIZES["9:16"];
const X264 = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"];
const FONT_FILE = () => process.env.CAPTION_FONT_FILE || "C:/Windows/Fonts/Nirmala.ttc";
const FONT_NAME = () => process.env.CAPTION_FONT_NAME || "Nirmala UI";

export function requireScript(id: number): Script {
  const s = db.prepare("SELECT * FROM scripts WHERE id = ?").get(id) as Script | undefined;
  if (!s) throw new HttpError(404, "Video script not found.");
  return s;
}

/** The asset of a kind, or undefined if it was deleted or is the wrong kind. */
const assetOf = (id: number | null | undefined, kind: Asset["kind"]) => {
  const a = id ? getAsset(id) : undefined;
  return a && a.kind === kind && existsSync(assetPath(a)) ? a : undefined;
};

/** Scene timings and captions, shared by the renderer and the .srt download. */
export async function timeline(script: Script) {
  const scenes = parseScenes(script);
  const voice = assetOf(script.voiceAssetId, "audio");
  const voiceSeconds = voice ? await probeDuration(assetPath(voice)) : undefined;
  const durations = sceneDurations(scenes, voiceSeconds);
  return { scenes, voice, durations, cues: cues(scenes, durations) };
}

/** One scene as a silent clip: its video clip, a slow zoom on its image, or a plain background. */
function sceneArgs(scene: Scene, seconds: number, index: number, out: string, [W, H]: [number, number]): string[] {
  const img = assetOf(scene.image, "image");
  const clip = assetOf(scene.clip, "video");
  const d = seconds.toFixed(3);
  if (clip) {
    // Loop a short clip if the scene is longer, fill the frame, drop its sound.
    return [
      "-stream_loop",
      "-1",
      "-i",
      assetPath(clip),
      "-t",
      d,
      "-vf",
      `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS},format=yuv420p`,
      ...X264,
      "-an",
      out,
    ];
  }
  if (!img) {
    return ["-f", "lavfi", "-i", `color=c=0x15171c:s=${W}x${H}:r=${FPS}:d=${d}`, ...X264, "-an", out];
  }
  const frames = Math.max(1, Math.round(seconds * FPS));
  // Alternate zoom in / zoom out so consecutive scenes don't feel identical.
  const z = index % 2 === 0 ? `1+0.12*on/${frames}` : `1.12-0.12*on/${frames}`;
  const vf = [
    `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase`,
    `crop=${W * 2}:${H * 2}`,
    `zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${FPS}`,
    "format=yuv420p",
  ].join(",");
  return [
    "-loop",
    "1",
    "-framerate",
    String(FPS),
    "-t",
    d,
    "-i",
    assetPath(img),
    "-vf",
    vf,
    "-r",
    String(FPS),
    ...X264,
    "-an",
    out,
  ];
}

/** Job handler: assembles the MP4 for a render and adds it to the asset library. */
export async function renderVideo(renderId: number) {
  const render = db.prepare("SELECT * FROM renders WHERE id = ?").get(renderId) as Render | undefined;
  if (!render) throw new HttpError(404, "Render not found.");
  db.prepare("UPDATE renders SET status = 'running', error = NULL WHERE id = ?").run(renderId);

  const work = mkdtempSync(join(tmpdir(), "cs-render-"));
  try {
    const script = requireScript(render.scriptId);
    const options: RenderOptions = { captions: true, musicVolume: 0.15, ...JSON.parse(render.options) };
    const { scenes, voice, durations, cues: list } = await timeline(script);
    if (!scenes.length) throw new HttpError(400, "The script has no scenes.");
    const music = assetOf(script.musicAssetId, "audio");
    const total = durations.reduce((a, b) => a + b, 0);
    const size = sizeOf(script.format);

    // 1. One clip per scene, then join them.
    const segs: string[] = [];
    for (let i = 0; i < scenes.length; i++) {
      const out = `seg${i}.mp4`;
      await ffmpeg(sceneArgs(scenes[i], durations[i], i, out, size), work);
      segs.push(out);
    }
    writeFileSync(join(work, "list.txt"), segs.map((s) => `file '${s}'`).join("\n"));
    await ffmpeg(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "video.mp4"], work);

    // 2. Captions, voice and music.
    const args = ["-i", "video.mp4"];
    let idx = 1;
    const voiceIn = voice ? (args.push("-i", assetPath(voice)), idx++) : -1;
    const musicIn = music ? (args.push("-stream_loop", "-1", "-i", assetPath(music)), idx++) : -1;
    const silentIn = !voice && !music ? (args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"), idx++) : -1;

    const filters: string[] = [];
    if (options.captions && list.length) {
      writeFileSync(join(work, "captions.ass"), toAss(list, FONT_NAME(), size[0], size[1]));
      mkdirSync(join(work, "fonts"));
      if (existsSync(FONT_FILE()))
        copyFileSync(FONT_FILE(), join(work, "fonts", "caption-font" + FONT_FILE().slice(-4)));
      filters.push("[0:v]ass=captions.ass:fontsdir=fonts[v]");
    } else {
      filters.push("[0:v]null[v]");
    }
    const vol = Math.min(1, Math.max(0, Number(options.musicVolume) || 0)).toFixed(2);
    if (voiceIn > 0 && musicIn > 0) {
      filters.push(
        `[${voiceIn}:a]aresample=48000,apad[vo]`,
        `[${musicIn}:a]aresample=48000,volume=${vol}[mu]`,
        "[vo][mu]amix=inputs=2:duration=first:normalize=0[a]",
      );
    } else if (voiceIn > 0) {
      filters.push(`[${voiceIn}:a]aresample=48000,apad[a]`);
    } else if (musicIn > 0) {
      filters.push(`[${musicIn}:a]aresample=48000,volume=${vol}[a]`);
    } else {
      filters.push(`[${silentIn}:a]anull[a]`);
    }

    args.push(
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[v]",
      "-map",
      "[a]",
      "-t",
      total.toFixed(3),
      ...X264,
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-movflags",
      "+faststart",
      "out.mp4",
    );
    await ffmpeg(args, work);

    // 3. Into the library, with where everything came from.
    const used = [voice, music, ...scenes.map((s) => assetOf(s.clip, "video") ?? assetOf(s.image, "image"))].filter(
      Boolean,
    ) as Asset[];
    const unlicensed = used.filter((a) => !a.licence?.trim());
    const warnings = unlicensed.length
      ? `No licence recorded for: ${unlicensed.map((a) => a.name || `#${a.id}`).join(", ")}. Check you may use them before posting.`
      : null;
    const assetId = adoptFile(join(work, "out.mp4"), "video/mp4", {
      ideaId: script.ideaId,
      name: `${script.title.slice(0, 80)}.mp4`,
      source: "Rendered by Content Studio",
      licence: unlicensed.length ? null : "own (made from library assets)",
      notes: used.length
        ? `Uses: ${used.map((a) => `${a.name || `#${a.id}`} [${a.licence || "no licence"}]`).join("; ")}`
        : "No library assets",
    });
    db.prepare(
      "UPDATE renders SET status = 'done', assetId = ?, seconds = ?, warnings = ?, finished = ? WHERE id = ?",
    ).run(assetId, Math.round(total * 10) / 10, warnings, now(), renderId);
    return { assetId, seconds: total, warnings };
  } catch (e) {
    db.prepare("UPDATE renders SET status = 'failed', error = ?, finished = ? WHERE id = ?").run(
      (e as Error).message.slice(0, 500),
      now(),
      renderId,
    );
    throw e;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
