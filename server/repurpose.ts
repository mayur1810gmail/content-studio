import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AiTask,
  AdProject,
  Draft,
  Repurpose,
  RepurposeResult,
  RepurposeSource,
  RepurposeTarget,
} from "../shared/types.ts";
import { parseScenes, adoptFile, assetPath, requireAsset } from "./assets.ts";
import { createTask } from "./agents/tasks.ts";
import { getAd } from "./ads.ts";
import { db, transaction } from "./db/index.ts";
import { saveGenerated } from "./drafts.ts";
import { HttpError } from "./lib/http.ts";
import { extractJson } from "./lib/json.ts";
import { sizeOf } from "./media/render.ts";
import { ffmpeg, probeDuration } from "./media/tools.ts";
import { getPost } from "./posts.ts";
import { renderPrompt } from "./prompts.ts";
import { matchVoice, voiceText } from "./voices.ts";

/**
 * Phase 7: reuse and repurpose. One source (a draft, an ad, a video script,
 * a post, or pasted text such as a long video's transcript) becomes drafts
 * for other platforms, optionally translated to Hindi, English or Hinglish.
 * With a timestamped transcript the AI also suggests the best Short-sized
 * moments, and the clip cutter turns them into 9:16 videos (ffmpeg, free).
 */

export const TARGETS: Record<RepurposeTarget, { platform: string; label: string; how: string }> = {
  short: {
    platform: "YouTube Short",
    label: "YouTube Short",
    how: "a 30–45 second spoken script with a hook in the first 2 seconds and visual notes in [brackets]",
  },
  reel: {
    platform: "Instagram Post",
    label: "Instagram Reel",
    how: "a Reel script (hook, 3 beats, call to action) plus a caption with hashtags",
  },
  linkedin: {
    platform: "LinkedIn",
    label: "LinkedIn post",
    how: "a LinkedIn post: strong first line, short paragraphs, a lesson, a question at the end, no hashtag spam",
  },
  xthread: {
    platform: "X Thread",
    label: "X thread",
    how: "an X thread of 5–8 posts under 280 characters each, separated by a line with ---",
  },
  carousel: {
    platform: "Instagram Carousel",
    label: "Carousel",
    how: "a 6-slide carousel: 'Slide 1: heading – text' per line, then a caption",
  },
  newsletter: {
    platform: "Newsletter",
    label: "Newsletter",
    how: "a short newsletter: subject line, greeting, 3 short sections, sign-off",
  },
  facebook: {
    platform: "Facebook",
    label: "Facebook post",
    how: "a friendly Facebook post with a question to invite comments",
  },
  podcast: {
    platform: "Podcast",
    label: "Podcast script",
    how: "a 2–3 minute solo podcast script for Spotify, conversational",
  },
};
const TARGET_IDS = Object.keys(TARGETS) as RepurposeTarget[];

type Row = {
  id: number;
  source: string;
  targets: string;
  language: string;
  result: string | null;
  ideaId: number | null;
  created: string;
};
const parse = <T>(s: string | null, fallback: T): T => {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};
const openTask = (id: number) => {
  const t = db
    .prepare("SELECT * FROM ai_tasks WHERE refId = ? AND kind = 'repurpose' ORDER BY id DESC LIMIT 1")
    .get(id) as AiTask | undefined;
  return t && t.status !== "done" ? t : null;
};
const toRep = (r: Row): Repurpose => ({
  id: r.id,
  source: parse<RepurposeSource>(r.source, { kind: "text" }),
  targets: parse<RepurposeTarget[]>(r.targets, []),
  language: r.language,
  result: parse<RepurposeResult | null>(r.result, null),
  ideaId: r.ideaId,
  created: r.created,
  task: openTask(r.id),
});

export function getRepurpose(id: number): Repurpose {
  const r = db.prepare("SELECT * FROM repurposes WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Not found.");
  return toRep(r);
}
export const listRepurposes = () =>
  (db.prepare("SELECT * FROM repurposes ORDER BY id DESC LIMIT 50").all() as Row[]).map(toRep).map((r) => ({
    id: r.id,
    title: r.source.title ?? r.source.kind,
    targets: r.targets,
    done: !!r.result,
    waiting: r.task?.status === "waiting",
    created: r.created,
  }));

/** The text (and a title) behind a source. */
export function sourceText(src: RepurposeSource): { title: string; text: string; ideaId: number | null } {
  const id = Number(src.id);
  switch (src.kind) {
    case "draft": {
      const d = db.prepare("SELECT * FROM drafts WHERE id = ?").get(id) as Draft | undefined;
      if (!d) throw new HttpError(404, "Draft not found.");
      return { title: d.title || `${d.platform} draft`, text: d.body, ideaId: d.ideaId };
    }
    case "ad": {
      const a: AdProject = getAd(id);
      const lines = a.scenes.length ? a.scenes.map((s) => s.narration) : (a.script?.lines ?? []);
      if (!lines.length) throw new HttpError(400, "This ad has no script yet.");
      return {
        title: a.title,
        text: `Ad for ${a.brief.product}. ${a.brief.offer ? `Offer: ${a.brief.offer}. ` : ""}Voice-over:\n${lines.join("\n")}`,
        ideaId: null,
      };
    }
    case "script": {
      const s = db.prepare("SELECT * FROM scripts WHERE id = ?").get(id) as
        { title: string; script: string; scenes: string | null; ideaId: number | null } | undefined;
      if (!s) throw new HttpError(404, "Video script not found.");
      return {
        title: s.title,
        text: parseScenes(s)
          .map((x) => x.narration)
          .join("\n"),
        ideaId: s.ideaId,
      };
    }
    case "post": {
      const p = getPost(id);
      return {
        title: p.title,
        text: [p.plan?.hook, ...p.slides.map((s) => `${s.heading}: ${s.text}`), ...(p.plan?.thread ?? [])]
          .filter(Boolean)
          .join("\n"),
        ideaId: p.ideaId,
      };
    }
    default: {
      const text = typeof src.text === "string" ? src.text.trim().slice(0, 30000) : "";
      if (text.length < 20) throw new HttpError(400, "Paste the text or transcript to reuse (at least a sentence).");
      return { title: (src.title || text.split("\n")[0]).slice(0, 80), text, ideaId: null };
    }
  }
}

const LANGS = ["same", "English", "Hindi", "Hinglish"];

export function createRepurpose(body: any, provider?: string): Repurpose {
  const src: RepurposeSource = {
    kind: ["text", "draft", "ad", "script", "post"].includes(body?.source?.kind) ? body.source.kind : "text",
    id: body?.source?.id != null ? Number(body.source.id) : undefined,
    text: typeof body?.source?.text === "string" ? body.source.text : undefined,
    title: typeof body?.source?.title === "string" ? body.source.title.slice(0, 80) : undefined,
  };
  const targets = (Array.isArray(body?.targets) ? body.targets : []).filter((t: unknown) =>
    TARGET_IDS.includes(t as RepurposeTarget),
  ) as RepurposeTarget[];
  if (!targets.length) throw new HttpError(400, "Pick at least one format to make.");
  const language = LANGS.includes(body?.language) ? body.language : "same";
  const { title, text, ideaId: srcIdea } = sourceText(src);
  const hasTimes = /\b\d{1,2}:\d{2}(:\d{2})?\b/.test(text);
  const id = transaction(() => {
    const ideaId =
      srcIdea ??
      Number(
        db
          .prepare("INSERT INTO ideas (text, status) VALUES (?, 'in-progress')")
          .run(`Repurposed: ${title}`.slice(0, 500)).lastInsertRowid,
      );
    return Number(
      db
        .prepare("INSERT INTO repurposes (source, targets, language, ideaId) VALUES (?, ?, ?, ?)")
        .run(
          JSON.stringify({ ...src, title, text: src.kind === "text" ? text : undefined }),
          JSON.stringify(targets),
          language,
          ideaId,
        ).lastInsertRowid,
    );
  });
  createTask(
    "repurpose",
    id,
    renderPrompt("repurpose", {
      voice: voiceText(Number(body?.voiceId) || matchVoice(`${title}\n${text}`)),
      title,
      source: text,
      language:
        language === "same"
          ? "the same language as the source"
          : language === "Hinglish"
            ? "Hinglish (Hindi words in Latin script mixed with English)"
            : language,
      formats: targets.map((t) => `- "${t}": ${TARGETS[t].how}`).join("\n"),
      clips: hasTimes
        ? 'The source has timestamps: also suggest 2–5 moments that work alone as 20–60 second Shorts, in "clips" with start and end as mm:ss.'
        : 'The source has no timestamps: return "clips": [].',
    }),
    { provider },
  );
  return getRepurpose(id);
}

export function applyRepurpose(id: number, reply: string) {
  const r = getRepurpose(id);
  const j = extractJson(reply, "object");
  const items = (Array.isArray(j.items) ? j.items : [])
    .map((x: any) => {
      const target = TARGET_IDS.includes(x?.target) ? (x.target as RepurposeTarget) : null;
      if (!target || typeof x?.body !== "string" || !x.body.trim()) return null;
      return {
        target,
        platform: TARGETS[target].platform,
        title: String(x.title ?? "").slice(0, 120),
        body: x.body.trim().slice(0, 10000),
      };
    })
    .filter(Boolean) as RepurposeResult["items"];
  if (!items.length) throw new HttpError(400, "The reply has no finished pieces.");
  const clips = (Array.isArray(j.clips) ? j.clips : [])
    .map((c: any) => ({
      start: String(c?.start ?? ""),
      end: String(c?.end ?? ""),
      title: String(c?.title ?? "").slice(0, 100),
      why: String(c?.why ?? "").slice(0, 300),
    }))
    .filter((c: { start: string; end: string }) => parseTime(c.start) != null && parseTime(c.end) != null)
    .slice(0, 8);
  db.prepare("UPDATE repurposes SET result = ? WHERE id = ?").run(JSON.stringify({ items, clips }), id);
  if (r.ideaId)
    saveGenerated(
      r.ideaId,
      items.map((i) => ({ platform: i.platform, title: i.title, body: i.body })),
    );
}

export function deleteRepurpose(id: number) {
  getRepurpose(id);
  db.prepare("DELETE FROM ai_tasks WHERE refId = ? AND kind = 'repurpose'").run(id);
  db.prepare("DELETE FROM repurposes WHERE id = ?").run(id);
}

// ---- Clip cutter ----

/** "1:05", "01:02:03" or "65" → seconds. */
export function parseTime(t: string): number | null {
  const s = String(t).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = s.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(\.\d+)?$/);
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4] ?? 0);
}

/** Cuts parts of a library video into new clips, cropped to the chosen format. */
export async function cutClips(body: any) {
  const video = requireAsset(body?.assetId, "video");
  const format = ["9:16", "1:1", "4:5", "16:9"].includes(body?.format) ? body.format : "9:16";
  const segs: { start: number; end: number; title: string }[] = (Array.isArray(body?.segments) ? body.segments : [])
    .slice(0, 20)
    .map((s: any, i: number) => ({
      start: parseTime(s?.start),
      end: parseTime(s?.end),
      title: String(s?.title ?? `Clip ${i + 1}`).slice(0, 80),
    }));
  if (!segs.length) throw new HttpError(400, "Add at least one part to cut (start and end).");
  const total = await probeDuration(assetPath(video));
  for (const [i, s] of segs.entries()) {
    if (s.start == null || s.end == null || s.end <= s.start)
      throw new HttpError(400, `Part ${i + 1}: the end must be after the start.`);
    if (s.end - s.start > 180) throw new HttpError(400, `Part ${i + 1}: keep clips under 3 minutes.`);
    if (total && s.start >= total) throw new HttpError(400, `Part ${i + 1} starts after the video ends.`);
  }
  const [w, h] = sizeOf(format);
  const work = mkdtempSync(join(tmpdir(), "cs-cut-"));
  try {
    const ids: number[] = [];
    for (const [i, s] of segs.entries()) {
      const out = join(work, `clip${i}.mp4`);
      await ffmpeg(
        [
          "-ss",
          s.start.toFixed(3),
          "-to",
          s.end.toFixed(3),
          "-i",
          assetPath(video),
          "-vf",
          `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=30,format=yuv420p`,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "21",
          "-c:a",
          "aac",
          "-b:a",
          "160k",
          "-movflags",
          "+faststart",
          "-y",
          out,
        ],
        work,
      );
      ids.push(
        adoptFile(out, "video/mp4", {
          ideaId: video.ideaId,
          name: s.title,
          source: `Cut from ${video.name || `#${video.id}`}`,
          licence: video.licence,
          notes: `${s.start}s – ${s.end}s, ${format}`,
        }),
      );
    }
    return { assetIds: ids };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
