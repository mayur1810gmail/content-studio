import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiTask, PostBrief, PostKind, PostPlan, PostProject, PostSlide, ReviewState } from "../shared/types.ts";
import { EMPTY_SHOT, cleanTools, getTool, imagePrompt, type Shot, type Style } from "../shared/tools.ts";
import { adoptFile, assetPath, getAsset, requireAsset, saveBytes } from "./assets.ts";
import { createTask } from "./agents/tasks.ts";
import { castStyle, getCharacter, referenceImages } from "./cast.ts";
import { db, now, transaction } from "./db/index.ts";
import { saveGenerated } from "./drafts.ts";
import { HttpError } from "./lib/http.ts";
import { extractJson } from "./lib/json.ts";
import { geminiImage, openaiImage } from "./media/paid.ts";
import { sizeOf } from "./media/render.ts";
import { ffmpeg } from "./media/tools.ts";
import { renderPrompt } from "./prompts.ts";
import { matchVoice, voiceText } from "./voices.ts";

/**
 * Phase 7: social post maker. One topic → a planned carousel (or single
 * post, thread, story) with slide text, an image prompt per slide in the
 * chosen image tool's style, captions per platform and hashtags. Slides are
 * turned into finished pictures on this computer (ffmpeg, free), then into
 * drafts for Studio, Calendar and Publish.
 */

type Row = {
  id: number;
  title: string;
  brief: string;
  tools: string;
  characterId: number | null;
  plan: string | null;
  slides: string;
  ideaId: number | null;
  created: string;
  updated: string;
};

const parse = <T>(s: string | null, fallback: T): T => {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};
const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");

const openTask = (id: number) => {
  const t = db
    .prepare("SELECT * FROM ai_tasks WHERE refId = ? AND kind = 'post-plan' ORDER BY id DESC LIMIT 1")
    .get(id) as AiTask | undefined;
  return t && t.status !== "done" ? t : null;
};

const toPost = (r: Row): PostProject => ({
  id: r.id,
  title: r.title,
  brief: parse<PostBrief>(r.brief, {} as PostBrief),
  tools: cleanTools(parse(r.tools, {})),
  characterId: r.characterId,
  plan: parse<PostPlan | null>(r.plan, null),
  slides: parse<PostSlide[]>(r.slides, []),
  ideaId: r.ideaId,
  created: r.created,
  updated: r.updated,
  task: openTask(r.id),
});

export function getPost(id: number): PostProject {
  const r = db.prepare("SELECT * FROM post_projects WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Post not found.");
  return toPost(r);
}

export const listPosts = () =>
  (db.prepare("SELECT * FROM post_projects ORDER BY id DESC LIMIT 100").all() as Row[]).map((r) => {
    const p = toPost(r);
    return {
      id: p.id,
      title: p.title,
      kind: p.brief.kind,
      slides: p.slides.length,
      rendered: p.slides.filter((s) => s.rendered).length,
      waiting: p.task?.status === "waiting",
      updated: p.updated,
    };
  });

function save(id: number, fields: Partial<Record<keyof Row, string | number | null>>) {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE post_projects SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated = ? WHERE id = ?`).run(
    ...keys.map((k) => fields[k as keyof Row] ?? null),
    now(),
    id,
  );
}

const KINDS: PostKind[] = ["carousel", "single", "thread", "story"];
export const DEFAULT_PLATFORMS: Record<PostKind, string[]> = {
  carousel: ["Instagram Carousel", "LinkedIn", "Facebook"],
  single: ["Instagram Post", "Facebook", "LinkedIn"],
  thread: ["X Thread", "LinkedIn"],
  story: ["Instagram Story"],
};
const ALL_PLATFORMS = [
  "Instagram Post",
  "Instagram Carousel",
  "Instagram Story",
  "YouTube Short",
  "X Thread",
  "LinkedIn",
  "Facebook",
  "Posters",
  "Newsletter",
];

export function cleanPostBrief(x: any): PostBrief {
  const kind: PostKind = KINDS.includes(x?.kind) ? x.kind : "carousel";
  const topic = str(x?.topic, 1500);
  if (!topic) throw new HttpError(400, "Say what the post is about.");
  const slides = Math.round(Number(x?.slides));
  const platforms = (Array.isArray(x?.platforms) ? x.platforms : DEFAULT_PLATFORMS[kind]).filter((p: unknown) =>
    ALL_PLATFORMS.includes(String(p)),
  );
  return {
    topic,
    kind,
    slides:
      kind === "single" ? 1 : Number.isFinite(slides) ? Math.min(10, Math.max(2, slides)) : kind === "story" ? 3 : 6,
    platforms: platforms.length ? platforms : DEFAULT_PLATFORMS[kind],
    language: ["English", "Hindi", "Hinglish"].includes(x?.language) ? x.language : "English",
    tone: str(x?.tone, 100),
    audience: str(x?.audience, 200),
    cta: str(x?.cta, 200),
    format: ["4:5", "1:1", "9:16"].includes(x?.format) ? x.format : kind === "story" ? "9:16" : "4:5",
  };
}

const engineOf = (p: { tools: ReturnType<typeof cleanTools> }) => getTool(p.tools.text, "text").inApp ?? "manual";

function planPrompt(p: PostProject, note?: string) {
  const b = p.brief;
  const cast = p.characterId ? getCharacter(p.characterId) : null;
  const voiceId = (p as PostProject & { voiceId?: number | null }).voiceId ?? matchVoice(b.topic);
  return renderPrompt("post-plan", {
    voice: voiceText(voiceId),
    topic: b.topic,
    kind: b.kind,
    slides: String(b.slides),
    platforms: b.platforms.join(", "),
    language: b.language,
    tone: b.tone || "friendly, clear",
    audience: b.audience || "general",
    cta: b.cta || "follow for more",
    format: b.format,
    cast: cast ? `Always show this ${cast.kind} exactly as described: ${cast.description}` : "",
    previous:
      note && p.slides.length
        ? `Previous version (improve it):\n${p.slides.map((s, i) => `${i + 1}. ${s.heading}: ${s.text}`).join("\n")}\n\nWhat to change: ${note}`
        : "",
  });
}

function startPlan(p: PostProject, note?: string) {
  if (p.task?.status === "running") throw new HttpError(400, "The AI is still working on this post.");
  db.prepare(
    "UPDATE ai_tasks SET status = 'failed', error = 'Replaced by a newer step.', finished = ? WHERE refId = ? AND kind = 'post-plan' AND status IN ('queued','waiting','failed')",
  ).run(now(), p.id);
  return createTask("post-plan", p.id, planPrompt(p, note), { provider: engineOf(p) });
}

export function createPost(body: any): PostProject {
  const brief = cleanPostBrief(body?.brief ?? body);
  const tools = cleanTools(body?.tools);
  const characterId = body?.characterId ? getCharacter(Number(body.characterId)).id : null;
  const id = transaction(() => {
    // Drafts belong to an idea, so each post gets one (or uses the given idea).
    const ideaId = body?.ideaId
      ? Number(body.ideaId)
      : Number(
          db
            .prepare("INSERT INTO ideas (text, language, status) VALUES (?, ?, 'in-progress')")
            .run(brief.topic.slice(0, 500), brief.language).lastInsertRowid,
        );
    const r = db
      .prepare(
        "INSERT INTO post_projects (title, brief, tools, characterId, ideaId, voiceId) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        str(body?.title, 120) || brief.topic.slice(0, 60),
        JSON.stringify(brief),
        JSON.stringify(tools),
        characterId,
        ideaId,
        Number(body?.voiceId) || null,
      );
    return Number(r.lastInsertRowid);
  });
  startPlan(getPost(id));
  return getPost(id);
}

const cleanShot = (x: any): Shot => {
  const s = { ...EMPTY_SHOT };
  for (const k of Object.keys(s) as (keyof Shot)[]) s[k] = str(x?.[k], 600);
  return s;
};

export function applyPostPlan(id: number, reply: string) {
  const p = getPost(id);
  const j = extractJson(reply, "object");
  const raw: unknown[] = Array.isArray(j.slides) ? j.slides : [];
  const slides: PostSlide[] = raw
    .slice(0, 10)
    .map((x: any) => ({
      heading: str(x?.heading, 120),
      text: str(x?.text, 600),
      shot: cleanShot(x?.shot),
      image: null,
      imageState: "todo" as ReviewState,
      rendered: null,
    }))
    .filter((s) => s.heading || s.text);
  if (!slides.length && p.brief.kind !== "thread") throw new HttpError(400, "The reply has no slides.");
  const plan: PostPlan = {
    hook: str(j.hook, 300),
    captions: Object.fromEntries(p.brief.platforms.map((pl) => [pl, str(j.captions?.[pl], 3000)])),
    hashtags: (Array.isArray(j.hashtags) ? j.hashtags : [])
      .map((h: unknown) => str(h, 60).replace(/^#/, "").replace(/\s+/g, ""))
      .filter(Boolean)
      .slice(0, 20),
    thread: (Array.isArray(j.thread) ? j.thread : [])
      .map((t: unknown) => str(t, 300))
      .filter(Boolean)
      .slice(0, 15),
    altText: str(j.altText, 500),
  };
  save(id, {
    slides: JSON.stringify(slides),
    plan: JSON.stringify(plan),
    ...(plan.hook ? { title: plan.hook.slice(0, 120) } : {}),
  });
}

export function reworkPost(id: number, note: string) {
  if (!note.trim()) throw new HttpError(400, "Say what to change.");
  startPlan(getPost(id), note.trim().slice(0, 1000));
}

export function updatePost(id: number, body: any) {
  const p = getPost(id);
  const fields: Partial<Record<keyof Row, string | number | null>> = {};
  if (typeof body?.title === "string" && body.title.trim()) fields.title = str(body.title, 120);
  if (body?.tools) fields.tools = JSON.stringify(cleanTools({ ...p.tools, ...body.tools }));
  if (body?.characterId !== undefined)
    fields.characterId = body.characterId ? getCharacter(Number(body.characterId)).id : null;
  if (body?.brief) fields.brief = JSON.stringify(cleanPostBrief({ ...p.brief, ...body.brief }));
  if (body?.plan && p.plan) {
    const next = { ...p.plan };
    if (body.plan.captions && typeof body.plan.captions === "object")
      for (const [k, v] of Object.entries(body.plan.captions))
        if (typeof v === "string") next.captions[k] = v.slice(0, 3000);
    if (Array.isArray(body.plan.thread))
      next.thread = body.plan.thread.map((t: unknown) => str(t, 300)).filter(Boolean);
    fields.plan = JSON.stringify(next);
  }
  if (!Object.keys(fields).length) throw new HttpError(400, "Nothing to change.");
  save(id, fields);
}

export function updateSlide(id: number, n: number, body: any) {
  const p = getPost(id);
  if (!Number.isInteger(n) || n < 0 || n >= p.slides.length) throw new HttpError(404, "Slide not found.");
  const s = { ...p.slides[n] };
  if (typeof body?.heading === "string") s.heading = str(body.heading, 120);
  if (typeof body?.text === "string") s.text = str(body.text, 600);
  if (body?.shot) s.shot = cleanShot({ ...s.shot, ...body.shot });
  if (body?.image !== undefined) {
    s.image = body.image == null ? null : requireAsset(body.image, "image").id;
    s.imageState = "todo";
  }
  if (body?.imageState !== undefined) {
    if (!["todo", "approved", "rejected"].includes(body.imageState)) throw new HttpError(400, "Unknown image state.");
    if (body.imageState === "approved" && !s.image) throw new HttpError(400, "Add an image before approving it.");
    s.imageState = body.imageState;
  }
  // Text or picture changed: the finished slide is out of date.
  if (body?.heading !== undefined || body?.text !== undefined || body?.image !== undefined) s.rendered = null;
  const slides = [...p.slides];
  slides[n] = s;
  save(id, { slides: JSON.stringify(slides) });
}

export function deletePost(id: number) {
  getPost(id);
  transaction(() => {
    db.prepare("DELETE FROM ai_tasks WHERE refId = ? AND kind = 'post-plan'").run(id);
    db.prepare("DELETE FROM post_projects WHERE id = ?").run(id);
  });
}

/** Style for slide image prompts: a clean social look plus the cast member. */
export function postStyle(p: PostProject): Style {
  return {
    look: "clean modern social media photo, natural light, high detail",
    palette: "",
    character: "",
    product: "",
    ...castStyle(p.characterId),
  };
}

export function slidePrompt(p: PostProject, n: number, toolId = p.tools.image) {
  const s = p.slides[n];
  return imagePrompt(toolId, {
    shot: s.shot,
    style: postStyle(p),
    format: p.brief.format,
    seconds: 0,
    n: n + 1,
  });
}

/** Paid: one slide background with ChatGPT Images or Gemini (locked; needs confirmPaid). */
export async function generateSlideImage(id: number, n: number, body: any) {
  const p = getPost(id);
  if (!p.slides[n]) throw new HttpError(404, "Slide not found.");
  const tool = getTool(p.tools.image, "image");
  const service =
    body?.service === "openai" || body?.service === "gemini"
      ? body.service
      : tool.inApp === "openai-image"
        ? "openai"
        : tool.inApp === "gemini-image"
          ? "gemini"
          : null;
  if (!service) throw new HttpError(400, `${tool.label} is copy and paste only. Upload the image you made there.`);
  const prompt = slidePrompt(p, n, service === "openai" ? "chatgpt-images" : "gemini-image");
  const { bytes, mime } =
    service === "openai"
      ? await openaiImage(prompt, body?.confirmPaid, p.brief.format, referenceImages(p.characterId))
      : await geminiImage(prompt, body?.confirmPaid, p.brief.format);
  const assetId = saveBytes(bytes, mime, {
    ideaId: p.ideaId,
    name: `Post ${p.id} slide ${n + 1}`,
    source: service === "openai" ? "OpenAI image (paid)" : "Gemini image (paid)",
    licence: "generated (check the tool's terms)",
    notes: prompt.slice(0, 900),
  });
  updateSlide(id, n, { image: assetId });
  return { assetId };
}

// ---- Finished slides (text on the picture), made with ffmpeg + libass: free and local ----

const FONT_FILE = () => process.env.CAPTION_FONT_FILE || "C:/Windows/Fonts/Nirmala.ttc";
const FONT_NAME = () => process.env.CAPTION_FONT_NAME || "Nirmala UI";
const assText = (t: string) =>
  t
    .replace(/[{}\\]/g, "")
    .replace(/\r?\n/g, "\\N")
    .trim();

function slideAss(w: number, h: number, heading: string, text: string, page: string) {
  const k = w / 1080;
  const font = FONT_NAME();
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${w}`,
    `PlayResY: ${h}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Head,${font},${Math.round(84 * k)},&H00FFFFFF,&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,${Math.round(4 * k)},2,8,${Math.round(80 * k)},${Math.round(80 * k)},${Math.round(150 * k)},1`,
    `Style: Body,${font},${Math.round(54 * k)},&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,${Math.round(3 * k)},1,2,${Math.round(90 * k)},${Math.round(90 * k)},${Math.round(170 * k)},1`,
    `Style: Page,${font},${Math.round(34 * k)},&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,${Math.round(2 * k)},0,3,${Math.round(50 * k)},${Math.round(50 * k)},${Math.round(50 * k)},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    heading ? `Dialogue: 0,0:00:00.00,0:00:05.00,Head,,0,0,0,,${assText(heading)}` : "",
    text ? `Dialogue: 0,0:00:00.00,0:00:05.00,Body,,0,0,0,,${assText(text)}` : "",
    page ? `Dialogue: 0,0:00:00.00,0:00:05.00,Page,,0,0,0,,${page}` : "",
  ]
    .filter((l) => l !== "")
    .join("\n");
}

/** Renders every slide as a PNG: approved picture (or a dark background), a shade, the text. */
export async function renderSlides(id: number) {
  const p = getPost(id);
  if (!p.slides.length) throw new HttpError(400, "There are no slides yet.");
  const [w, h] = sizeOf(p.brief.format);
  const work = mkdtempSync(join(tmpdir(), "cs-slides-"));
  try {
    mkdirSync(join(work, "fonts"));
    if (existsSync(FONT_FILE())) copyFileSync(FONT_FILE(), join(work, "fonts", "slide-font" + FONT_FILE().slice(-4)));
    const slides = [...p.slides];
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      writeFileSync(
        join(work, "slide.ass"),
        slideAss(w, h, s.heading, s.text, slides.length > 1 ? `${i + 1}/${slides.length}` : ""),
      );
      const img = s.image && s.imageState !== "rejected" ? getAsset(s.image) : undefined;
      const input =
        img && existsSync(assetPath(img))
          ? ["-i", assetPath(img)]
          : ["-f", "lavfi", "-i", `color=c=0x1c1a2b:s=${w}x${h}:d=1`];
      const shade = img ? `,drawbox=x=0:y=0:w=iw:h=ih:color=black@0.38:t=fill` : "";
      await ffmpeg(
        [
          ...input,
          "-vf",
          `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}${shade},ass=slide.ass:fontsdir=fonts`,
          "-frames:v",
          "1",
          "-y",
          `out${i}.png`,
        ],
        work,
      );
      const assetId = adoptFile(join(work, `out${i}.png`), "image/png", {
        ideaId: p.ideaId,
        name: `${p.title.slice(0, 60)} – slide ${i + 1}`,
        source: "Made by Content Studio (post maker)",
        licence: img?.licence ? `${img.licence} + own text` : img ? "check the picture's licence" : "own",
      });
      slides[i] = { ...s, rendered: assetId };
    }
    save(id, { slides: JSON.stringify(slides) });
    return { rendered: slides.length };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Turns the post into drafts (one per platform), with the first finished slide attached. */
export function makeDrafts(id: number) {
  const p = getPost(id);
  if (!p.plan) throw new HttpError(400, "Plan the post first.");
  if (!p.ideaId) throw new HttpError(400, "This post has no idea to attach drafts to.");
  const tags = p.plan.hashtags.map((h) => `#${h}`).join(" ");
  const slidesText = p.slides.map((s, i) => `Slide ${i + 1}: ${s.heading}${s.text ? ` – ${s.text}` : ""}`).join("\n");
  const items = p.brief.platforms.map((platform) => {
    const caption = p.plan!.captions[platform] || p.plan!.hook;
    let body = [caption, tags].filter(Boolean).join("\n\n");
    if (platform === "X Thread" && p.plan!.thread.length) body = p.plan!.thread.join("\n---\n");
    else if (platform === "Instagram Carousel") body = `${body}\n\n${slidesText}`;
    return { platform, title: p.title, body };
  });
  const result = saveGenerated(p.ideaId, items);
  const cover = p.slides.find((s) => s.rendered)?.rendered ?? p.slides.find((s) => s.image)?.image ?? null;
  if (cover)
    db.prepare("UPDATE drafts SET assetId = ? WHERE ideaId = ? AND status = 'draft' AND assetId IS NULL").run(
      cover,
      p.ideaId,
    );
  return result;
}
