import type { AdBrief, AdExtras, AdProject, AdScene, AdScript, AiTask, ReviewState, Scene } from "../shared/types.ts";
import {
  EMPTY_SHOT,
  EMPTY_STYLE,
  cleanTools,
  getTool,
  imagePrompt,
  videoPrompt,
  voicePrompt,
  type AdFormat,
  type Shot,
  type Style,
  type ToolChoice,
} from "../shared/tools.ts";
import { requireAsset } from "./assets.ts";
import { createTask } from "./agents/tasks.ts";
import { db, now, transaction } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";
import { extractJson } from "./lib/json.ts";
import { renderPrompt } from "./prompts.ts";
import { castStyle, getCharacter } from "./cast.ts";

/**
 * Phase 6: the ad video maker. One brief in, then step by step:
 *   1. script + style guide (AI)  → you approve, edit or ask for a rework
 *   2. scenes, shots and extras (AI) → per-scene image and video prompts,
 *      formatted for the tools you picked (shared/tools.ts)
 *   3. per scene: image, then clip, each approved, rejected or reworked
 *   4. voice-over, music and the final MP4 through the existing video script
 * AI steps are ai_tasks, so copy-paste mode and automatic engines both work.
 */

type Row = {
  id: number;
  title: string;
  brief: string;
  tools: string;
  stage: AdProject["stage"];
  script: string | null;
  scriptApproved: number;
  style: string;
  scenes: string;
  extras: string | null;
  scriptId: number | null;
  characterId: number | null;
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

/** The latest AI step for an ad, unless it is done: queued, running, waiting for a paste, or failed. */
const openTask = (adId: number) => {
  const t = db
    .prepare(
      "SELECT * FROM ai_tasks WHERE refId = ? AND kind IN ('ad-script','ad-plan','ad-scene') ORDER BY id DESC LIMIT 1",
    )
    .get(adId) as AiTask | undefined;
  return t && t.status !== "done" ? t : null;
};

function toAd(r: Row): AdProject {
  return {
    id: r.id,
    title: r.title,
    brief: parse<AdBrief>(r.brief, {} as AdBrief),
    tools: cleanTools(parse(r.tools, {})),
    stage: r.stage,
    script: parse<AdScript | null>(r.script, null),
    scriptApproved: !!r.scriptApproved,
    style: { ...EMPTY_STYLE, ...parse<Partial<Style>>(r.style, {}) },
    scenes: parse<AdScene[]>(r.scenes, []),
    extras: parse<AdExtras | null>(r.extras, null),
    scriptId: r.scriptId,
    characterId: r.characterId ?? null,
    created: r.created,
    updated: r.updated,
    task: openTask(r.id),
  };
}

export function getAd(id: number): AdProject {
  const r = db.prepare("SELECT * FROM ad_projects WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Ad not found.");
  return toAd(r);
}

export const listAds = () =>
  (db.prepare("SELECT * FROM ad_projects ORDER BY id DESC LIMIT 100").all() as Row[]).map((r) => {
    const a = toAd(r);
    const done = a.scenes.filter((s) => s.imageState === "approved").length;
    return {
      id: a.id,
      title: a.title,
      stage: a.stage,
      seconds: a.brief.seconds,
      format: a.brief.format,
      scenes: a.scenes.length,
      approved: done,
      waiting: a.task?.status === "waiting",
      updated: a.updated,
    };
  });

function save(id: number, fields: Partial<Record<keyof Row, string | number | null>>) {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE ad_projects SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated = ? WHERE id = ?`).run(
    ...keys.map((k) => fields[k as keyof Row] ?? null),
    now(),
    id,
  );
}

// ---- Input cleaning ----

const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const FORMATS: AdFormat[] = ["9:16", "16:9", "1:1"];
const LANGS: AdBrief["language"][] = ["English", "Hindi", "Hinglish"];
const LENGTHS: AdBrief["seconds"][] = [15, 30, 45, 60];

export function cleanBrief(x: any): AdBrief {
  const b: AdBrief = {
    product: str(x?.product, 300),
    idea: str(x?.idea, 2000),
    offer: str(x?.offer, 300),
    audience: str(x?.audience, 300),
    cta: str(x?.cta, 200),
    seconds: LENGTHS.includes(Number(x?.seconds) as AdBrief["seconds"])
      ? (Number(x.seconds) as AdBrief["seconds"])
      : 30,
    format: FORMATS.includes(x?.format) ? x.format : "9:16",
    style: str(x?.style, 300),
    language: LANGS.includes(x?.language) ? x.language : "English",
    tone: str(x?.tone, 100),
  };
  if (!b.product) throw new HttpError(400, "Say what product or brand the ad is for.");
  if (!b.idea) throw new HttpError(400, "Describe the ad idea in a sentence or two.");
  return b;
}

const cleanShot = (x: any): Shot => {
  const s = { ...EMPTY_SHOT };
  for (const k of Object.keys(s) as (keyof Shot)[]) s[k] = str(x?.[k], 600);
  return s;
};
const cleanStyle = (x: any): Style => {
  const s = { ...EMPTY_STYLE };
  for (const k of Object.keys(s) as (keyof Style)[]) s[k] = str(x?.[k], 600);
  return s;
};
const STATES: ReviewState[] = ["todo", "approved", "rejected"];
const secondsOf = (x: unknown, fallback: number) => {
  const n = Math.round(Number(x));
  return Number.isFinite(n) && n >= 1 && n <= 60 ? n : fallback;
};

// ---- AI steps ----

/** The engine an ad's text tool asks for: an in-app provider, or copy and paste. */
const engineOf = (tools: ToolChoice) => getTool(tools.text, "text").inApp ?? "manual";

/** Starts an AI step, replacing any step still open for this ad. */
function startStep(ad: AdProject, kind: AiTask["kind"], prompt: string, scene?: number) {
  if (ad.task?.status === "running") throw new HttpError(400, "The AI is still working on this ad. Wait a moment.");
  db.prepare(
    `UPDATE ai_tasks SET status = 'failed', error = 'Replaced by a newer step.', finished = ?
     WHERE refId = ? AND kind IN ('ad-script','ad-plan','ad-scene') AND status IN ('queued','waiting','failed')`,
  ).run(now(), ad.id);
  return createTask(kind, ad.id, prompt, { provider: engineOf(ad.tools), scene });
}

const castLine = (id: number | null) => {
  const c = castStyle(id);
  return c.character
    ? `Main character (keep exactly): ${c.character}`
    : c.product
      ? `Product looks exactly like: ${c.product}`
      : "";
};

function scriptPrompt(ad: AdProject, note?: string) {
  const b = ad.brief;
  const previous =
    note && ad.script ? `Previous script (rewrite it):\n${ad.script.lines.join("\n")}\n\nWhat to change: ${note}` : "";
  return renderPrompt("ad-script", {
    product: b.product,
    idea: b.idea,
    offer: b.offer || "none",
    audience: b.audience || "general",
    cta: b.cta || "a clear next step",
    seconds: String(b.seconds),
    format: b.format,
    style: [b.style || "cinematic, realistic", castLine(ad.characterId)].filter(Boolean).join(". "),
    language: b.language,
    tone: b.tone || "confident, friendly",
    previous,
  });
}

const styleText = (s: Style) =>
  [
    `look: ${s.look}`,
    `palette: ${s.palette}`,
    `character: ${s.character || "none"}`,
    `product: ${s.product || "none"}`,
  ].join("\n");

export function createAd(body: any): AdProject {
  const brief = cleanBrief(body?.brief ?? body);
  const tools = cleanTools(body?.tools);
  const title = str(body?.title, 120) || brief.product.slice(0, 60) + " ad";
  const characterId = body?.characterId ? getCharacter(Number(body.characterId)).id : null;
  const style = JSON.stringify(cleanStyle({ ...EMPTY_STYLE, ...castStyle(characterId) }));
  const r = db
    .prepare("INSERT INTO ad_projects (title, brief, tools, characterId, style) VALUES (?, ?, ?, ?, ?)")
    .run(title, JSON.stringify(brief), JSON.stringify(tools), characterId, style);
  const ad = getAd(Number(r.lastInsertRowid));
  startStep(ad, "ad-script", scriptPrompt(ad));
  return getAd(ad.id);
}

export function applyAdScript(adId: number, reply: string) {
  const j = extractJson(reply, "object");
  const lines: string[] = (Array.isArray(j.lines) ? j.lines : []).map((l: unknown) => str(l, 500)).filter(Boolean);
  if (!lines.length) throw new HttpError(400, "The reply has no voice-over lines.");
  const script: AdScript = {
    title: str(j.title, 120),
    hook: str(j.hook, 500) || lines[0],
    lines,
    cta: str(j.cta, 500) || lines[lines.length - 1],
    why: str(j.why, 500),
  };
  const fields: Partial<Record<keyof Row, string | number | null>> = {
    script: JSON.stringify(script),
    scriptApproved: 0,
    stage: "script",
  };
  // A chosen cast member always wins over the AI's own character/product wording.
  if (j.style && typeof j.style === "object")
    fields.style = JSON.stringify(cleanStyle({ ...j.style, ...castStyle(getAd(adId).characterId) }));
  if (script.title) fields.title = script.title;
  save(adId, fields);
}

export function reworkScript(adId: number, note: string) {
  const ad = getAd(adId);
  if (!ad.script) throw new HttpError(400, "There is no script yet.");
  if (!note.trim()) throw new HttpError(400, "Say what to change.");
  startStep(ad, "ad-script", scriptPrompt(ad, note.trim().slice(0, 1000)));
}

/** You approved the script (maybe after editing it): plan the scenes next. */
export function approveScript(adId: number, body: any) {
  const ad = getAd(adId);
  if (!ad.script) throw new HttpError(400, "There is no script yet.");
  const lines = Array.isArray(body?.lines)
    ? (body.lines as unknown[]).map((l) => str(l, 500)).filter(Boolean)
    : ad.script.lines;
  if (!lines.length) throw new HttpError(400, "The script needs at least one line.");
  const script = { ...ad.script, lines, hook: lines[0], cta: lines[lines.length - 1] };
  const style = body?.style ? cleanStyle(body.style) : ad.style;
  save(adId, { script: JSON.stringify(script), style: JSON.stringify(style), scriptApproved: 1, stage: "plan" });
  const fresh = getAd(adId);
  const b = fresh.brief;
  startStep(
    fresh,
    "ad-plan",
    renderPrompt("ad-plan", {
      product: b.product,
      audience: b.audience || "general",
      seconds: String(b.seconds),
      format: b.format,
      language: b.language,
      style: styleText(style),
      lines: lines.map((l, i) => `${i + 1}. ${l}`).join("\n"),
      sceneCount: b.seconds <= 15 ? "3–4" : b.seconds <= 30 ? "5–7" : "7–10",
    }),
  );
}

const newScene = (x: any, fallbackSeconds: number): AdScene => ({
  narration: str(x?.narration, 1000),
  onScreen: str(x?.onScreen, 80),
  seconds: secondsOf(x?.seconds, fallbackSeconds),
  shot: cleanShot(x?.shot),
  image: null,
  imageState: "todo",
  clip: null,
  clipState: "todo",
  note: "",
});

export function applyAdPlan(adId: number, reply: string) {
  const ad = getAd(adId);
  const j = extractJson(reply, "object");
  const raw: unknown[] = Array.isArray(j.scenes) ? j.scenes : [];
  if (!raw.length || raw.length > 20) throw new HttpError(400, "The reply needs 1 to 20 scenes.");
  const each = Math.max(2, Math.round(ad.brief.seconds / raw.length));
  const scenes = raw.map((x) => newScene(x, each)).filter((s) => s.narration);
  if (!scenes.length) throw new HttpError(400, "The scenes have no voice-over text.");
  const e = j.extras ?? {};
  const extras: AdExtras = {
    music: str(e.music, 600),
    thumbnail: str(e.thumbnail, 1000),
    captions: Object.fromEntries(
      ["youtube", "instagram", "facebook", "linkedin"].map((p) => [p, str(e.captions?.[p], 3000)]),
    ),
    hashtags: (Array.isArray(e.hashtags) ? e.hashtags : [])
      .map((h: unknown) => str(h, 60).replace(/^#/, "").replace(/\s+/g, ""))
      .filter(Boolean)
      .slice(0, 20),
    adCopy: (Array.isArray(e.adCopy) ? e.adCopy : [])
      .map((a: any) => ({ headline: str(a?.headline, 80), primary: str(a?.primary, 400) }))
      .filter((a: { headline: string }) => a.headline)
      .slice(0, 5),
  };
  save(adId, { scenes: JSON.stringify(scenes), extras: JSON.stringify(extras), stage: "assets" });
}

function sceneAt(ad: AdProject, n: number): AdScene {
  if (!Number.isInteger(n) || n < 0 || n >= ad.scenes.length) throw new HttpError(404, "Scene not found.");
  return ad.scenes[n];
}

export function reworkScene(adId: number, n: number, note: string) {
  const ad = getAd(adId);
  const sc = sceneAt(ad, n);
  if (!note.trim()) throw new HttpError(400, "Say what to change in this scene.");
  const scenes = [...ad.scenes];
  scenes[n] = { ...sc, note: note.trim().slice(0, 1000) };
  save(adId, { scenes: JSON.stringify(scenes) });
  startStep(
    ad,
    "ad-scene",
    renderPrompt("ad-scene", {
      style: styleText(ad.style),
      n: String(n + 1),
      total: String(ad.scenes.length),
      seconds: String(sc.seconds),
      format: ad.brief.format,
      narration: sc.narration,
      shot: JSON.stringify(sc.shot, null, 2),
      note: note.trim().slice(0, 1000),
    }),
    n,
  );
}

export function applyAdScene(adId: number, n: number, reply: string) {
  const ad = getAd(adId);
  const sc = sceneAt(ad, n);
  const j = extractJson(reply, "object");
  if (!j.shot || typeof j.shot !== "object") throw new HttpError(400, "The reply has no shot.");
  const scenes = [...ad.scenes];
  // A new picture means the old image and clip no longer match: back to "to do".
  scenes[n] = {
    ...sc,
    shot: cleanShot(j.shot),
    onScreen: typeof j.onScreen === "string" ? str(j.onScreen, 80) : sc.onScreen,
    imageState: "todo",
    clipState: "todo",
    note: "",
  };
  save(adId, { scenes: JSON.stringify(scenes) });
}

// ---- Edits ----

export function updateAd(adId: number, body: any) {
  const ad = getAd(adId);
  const fields: Partial<Record<keyof Row, string | number | null>> = {};
  if (typeof body?.title === "string" && body.title.trim()) fields.title = str(body.title, 120);
  if (body?.tools) fields.tools = JSON.stringify(cleanTools({ ...ad.tools, ...body.tools }));
  if (body?.characterId !== undefined) {
    // A cast member keeps the same face/product in every scene: their description fills the style guide.
    fields.characterId = body.characterId ? getCharacter(Number(body.characterId)).id : null;
    if (fields.characterId)
      fields.style = JSON.stringify(
        cleanStyle({ ...ad.style, ...(body.style ?? {}), ...castStyle(fields.characterId as number) }),
      );
  }
  if (body?.style && !fields.style) fields.style = JSON.stringify(cleanStyle({ ...ad.style, ...body.style }));
  if (body?.brief) fields.brief = JSON.stringify(cleanBrief({ ...ad.brief, ...body.brief }));
  if (body?.extras && ad.extras) fields.extras = JSON.stringify({ ...ad.extras, ...body.extras });
  if (!Object.keys(fields).length) throw new HttpError(400, "Nothing to change.");
  save(adId, fields);
}

/** Edit one scene: text, timing, shot fields, or its image/clip and their review state. */
export function updateScene(adId: number, n: number, body: any) {
  const ad = getAd(adId);
  const sc = { ...sceneAt(ad, n) };
  if (typeof body?.narration === "string") {
    const t = str(body.narration, 1000);
    if (!t) throw new HttpError(400, "A scene needs voice-over text.");
    sc.narration = t;
  }
  if (typeof body?.onScreen === "string") sc.onScreen = str(body.onScreen, 80);
  if (body?.seconds !== undefined) {
    const s = Number(body.seconds);
    if (!(s >= 1 && s <= 60)) throw new HttpError(400, "Seconds must be 1–60.");
    sc.seconds = Math.round(s);
  }
  if (body?.shot) sc.shot = cleanShot({ ...sc.shot, ...body.shot });
  if (body?.image !== undefined) {
    sc.image = body.image == null ? null : requireAsset(body.image, "image").id;
    sc.imageState = "todo";
  }
  if (body?.clip !== undefined) {
    sc.clip = body.clip == null ? null : requireAsset(body.clip, "video").id;
    sc.clipState = "todo";
  }
  if (body?.imageState !== undefined) {
    if (!STATES.includes(body.imageState)) throw new HttpError(400, "Unknown image state.");
    if (body.imageState === "approved" && !sc.image) throw new HttpError(400, "Add an image before approving it.");
    sc.imageState = body.imageState;
  }
  if (body?.clipState !== undefined) {
    if (!STATES.includes(body.clipState)) throw new HttpError(400, "Unknown clip state.");
    if (body.clipState === "approved" && !sc.clip) throw new HttpError(400, "Add a clip before approving it.");
    sc.clipState = body.clipState;
  }
  if (typeof body?.note === "string") sc.note = str(body.note, 1000);
  const scenes = [...ad.scenes];
  scenes[n] = sc;
  save(adId, { scenes: JSON.stringify(scenes) });
}

/** Saves a generated or uploaded asset on a scene (used by the paid adapters). */
export function setSceneAsset(adId: number, n: number, what: "image" | "clip", assetId: number) {
  const ad = getAd(adId);
  const scenes = [...ad.scenes];
  scenes[n] = { ...sceneAt(ad, n), [what]: assetId, [what === "image" ? "imageState" : "clipState"]: "todo" };
  save(adId, { scenes: JSON.stringify(scenes) });
}

export function deleteAd(adId: number) {
  getAd(adId);
  transaction(() => {
    db.prepare("DELETE FROM ai_tasks WHERE refId = ? AND kind IN ('ad-script','ad-plan','ad-scene')").run(adId);
    db.prepare("DELETE FROM ad_projects WHERE id = ?").run(adId);
  });
}

// ---- Prompts for each scene, in the chosen tools' formats ----

export function scenePrompts(ad: AdProject, n: number, tools: ToolChoice = ad.tools) {
  const sc = sceneAt(ad, n);
  const ctx = { shot: sc.shot, style: ad.style, format: ad.brief.format, seconds: sc.seconds, n: n + 1 };
  return { image: imagePrompt(tools.image, ctx), video: videoPrompt(tools.video, ctx) };
}

// ---- Into a video script (voice-over, music and the MP4 reuse Phase 4) ----

/**
 * Creates or updates the video script behind this ad. A scene uses its
 * clip when the clip is approved (or at least not rejected), else its
 * approved image with a slow zoom, else a plain background.
 */
export function syncVideo(adId: number, opts: { voiceAssetId?: unknown; musicAssetId?: unknown } = {}): number {
  const ad = getAd(adId);
  // undefined = keep what the video script has; null = remove.
  const pick = (x: unknown, kind: "audio") =>
    x === undefined ? undefined : x === null ? null : requireAsset(x, kind).id;
  const voice = pick(opts.voiceAssetId, "audio");
  const music = pick(opts.musicAssetId, "audio");
  if (!ad.scenes.length) throw new HttpError(400, "Plan the scenes first.");
  const scenes: Scene[] = ad.scenes.map((s) => ({
    narration: s.narration,
    visual: [s.shot.subject, s.shot.action, s.shot.setting].filter(Boolean).join(". ").slice(0, 1000),
    seconds: s.seconds,
    image: s.image && s.imageState !== "rejected" ? s.image : null,
    clip: s.clip && s.clipState !== "rejected" ? s.clip : null,
  }));
  const text = scenes.map((s) => s.narration).join("\n\n");
  const exists = ad.scriptId && db.prepare("SELECT 1 FROM scripts WHERE id = ?").get(ad.scriptId);
  if (exists) {
    db.prepare("UPDATE scripts SET title = ?, look = ?, script = ?, scenes = ?, format = ? WHERE id = ?").run(
      ad.title,
      ad.style.look,
      text,
      JSON.stringify(scenes),
      ad.brief.format,
      ad.scriptId,
    );
    if (voice !== undefined) db.prepare("UPDATE scripts SET voiceAssetId = ? WHERE id = ?").run(voice, ad.scriptId);
    if (music !== undefined) db.prepare("UPDATE scripts SET musicAssetId = ? WHERE id = ?").run(music, ad.scriptId);
    return ad.scriptId!;
  }
  const r = db
    .prepare(
      "INSERT INTO scripts (title, look, script, scenes, format, voiceAssetId, musicAssetId) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .run(ad.title, ad.style.look, text, JSON.stringify(scenes), ad.brief.format, voice ?? null, music ?? null);
  const id = Number(r.lastInsertRowid);
  save(adId, { scriptId: id });
  return id;
}

// ---- Prompt pack download ----

export function promptPack(ad: AdProject, kind: "md" | "json"): string {
  const t = ad.tools;
  const img = getTool(t.image, "image");
  const vid = getTool(t.video, "video");
  const voice = getTool(t.voice, "voice");
  const music = getTool(t.music, "music");
  const scenes = ad.scenes.map((s, i) => ({ n: i + 1, ...s, prompts: scenePrompts(ad, i) }));
  const voiceText = voicePrompt(
    t.voice,
    ad.scenes.length ? ad.scenes.map((s) => s.narration) : (ad.script?.lines ?? []),
    ad.brief.tone,
  );
  if (kind === "json")
    return JSON.stringify(
      {
        title: ad.title,
        brief: ad.brief,
        tools: { image: img.label, video: vid.label, voice: voice.label, music: music.label },
        style: ad.style,
        script: ad.script,
        voiceover: voiceText,
        scenes: scenes.map((s) => ({
          scene: s.n,
          seconds: s.seconds,
          narration: s.narration,
          onScreen: s.onScreen,
          shot: s.shot,
          imagePrompt: s.prompts.image,
          videoPrompt: s.prompts.video,
        })),
        extras: ad.extras,
      },
      null,
      2,
    );
  const out: string[] = [
    `# ${ad.title}`,
    "",
    `${ad.brief.seconds}s · ${ad.brief.format} · ${ad.brief.language} · images: ${img.label} · video: ${vid.label} · voice: ${voice.label} · music: ${music.label}`,
    "",
    "## Style guide",
    "",
    `- Look: ${ad.style.look}`,
    `- Palette: ${ad.style.palette}`,
    `- Character: ${ad.style.character || "none"}`,
    `- Product: ${ad.style.product || "none"}`,
    "",
    "## Voice-over",
    "",
    voiceText,
    "",
  ];
  for (const s of scenes) {
    out.push(
      `## Scene ${s.n} (${s.seconds}s)`,
      "",
      `Voice-over: ${s.narration}`,
      s.onScreen ? `On screen: ${s.onScreen}` : "",
      "",
      `### Image prompt (${img.label})`,
      "",
      "```",
      s.prompts.image,
      "```",
      "",
      `### Video prompt (${vid.label})`,
      "",
      "```",
      s.prompts.video,
      "```",
      "",
    );
  }
  if (ad.extras) {
    const e = ad.extras;
    out.push("## Music prompt", "", e.music, "", "## Thumbnail prompt", "", e.thumbnail, "", "## Captions", "");
    for (const [p, c] of Object.entries(e.captions)) if (c) out.push(`### ${p}`, "", c, "");
    out.push("## Hashtags", "", e.hashtags.map((h) => `#${h}`).join(" "), "", "## Ad copy", "");
    e.adCopy.forEach((a, i) => out.push(`${i + 1}. **${a.headline}**: ${a.primary}`));
  }
  return out
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n")
    .trim();
}
