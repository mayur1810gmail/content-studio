import type { HookTest, HookVariant, Voice, VoiceLearned } from "../shared/types.ts";
import { createTask, latestTask } from "./agents/tasks.ts";
import { requireAsset } from "./assets.ts";
import { db, now } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";
import { extractJson } from "./lib/json.ts";
import { renderPrompt } from "./prompts.ts";

/**
 * Channel voices: one profile per channel or niche (horror stories vs the
 * cat channel). The profile is added to every writing prompt, and it
 * learns from what you approve, reject and what gets views. The hook lab
 * writes title + thumbnail variants and keeps the winner as a known hook.
 */

type Row = Omit<Voice, "learned"> & { learned: string };
const EMPTY: VoiceLearned = { rules: [], hooks: [], avoid: [] };
const parseLearned = (s: string | null): VoiceLearned => {
  try {
    const j = JSON.parse(s || "{}");
    const list = (x: unknown) => (Array.isArray(x) ? x.map(String).filter(Boolean).slice(0, 30) : []);
    return { rules: list(j.rules), hooks: list(j.hooks), avoid: list(j.avoid) };
  } catch {
    return { ...EMPTY };
  }
};
const toVoice = (r: Row): Voice => ({ ...r, learned: parseLearned(r.learned) });
const str = (v: unknown, max = 2000) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

export function getVoice(id: number): Voice {
  const r = db.prepare("SELECT * FROM voices WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Voice not found.");
  return toVoice(r);
}

export function voiceStats(id: number) {
  const q = (where: string) =>
    (
      db
        .prepare(`SELECT COUNT(*) AS n FROM drafts d JOIN ideas i ON i.id = d.ideaId WHERE i.voiceId = ? AND ${where}`)
        .get(id) as { n: number }
    ).n;
  const v = db.prepare("SELECT learnedAt FROM voices WHERE id = ?").get(id) as { learnedAt: string | null } | undefined;
  return {
    approved: q("d.status IN ('approved','posted')"),
    rejected: q("d.status = 'rejected'"),
    posted: q("d.status = 'posted'"),
    sinceLearn: v?.learnedAt ? q(`d.updated > '${v.learnedAt.replace(/'/g, "")}'`) : q("1=1"),
  };
}

export const listVoices = (): Voice[] =>
  (db.prepare("SELECT * FROM voices ORDER BY id").all() as unknown as Row[]).map((r) => ({
    ...toVoice(r),
    stats: voiceStats(r.id),
    task: latestTask("voice-learn", r.id),
  }));

export function saveVoice(id: number | null, b: any): Voice {
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, "Give the voice a name.");
  const vals = [
    name,
    str(b.niche, 200),
    str(b.language, 40) || "English",
    str(b.tone, 600),
    str(b.audience, 600),
    str(b.dos),
    str(b.donts),
    str(b.keywords, 600),
  ];
  if (id == null) {
    const r = db
      .prepare(
        "INSERT INTO voices (name, niche, language, tone, audience, dos, donts, keywords) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(...vals);
    id = Number(r.lastInsertRowid);
  } else {
    getVoice(id);
    db.prepare(
      "UPDATE voices SET name = ?, niche = ?, language = ?, tone = ?, audience = ?, dos = ?, donts = ?, keywords = ? WHERE id = ?",
    ).run(...vals, id);
  }
  if (b.learned)
    db.prepare("UPDATE voices SET learned = ? WHERE id = ?").run(
      JSON.stringify(parseLearned(JSON.stringify(b.learned))),
      id,
    );
  return getVoice(id);
}

export function deleteVoice(id: number) {
  getVoice(id);
  db.prepare("DELETE FROM voices WHERE id = ?").run(id);
}

const words = (s: string) =>
  s
    .split(/[,\n]/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length > 1);

/** Voice whose keywords best match the text (free, no AI). */
export function matchVoice(text: string): number | null {
  const t = text.toLowerCase();
  let best: { id: number; n: number } | null = null;
  for (const v of db.prepare("SELECT id, keywords, niche FROM voices").all() as {
    id: number;
    keywords: string;
    niche: string;
  }[]) {
    const n = words(`${v.keywords},${v.niche}`).filter((w) => t.includes(w)).length;
    if (n && (!best || n > best.n)) best = { id: v.id, n };
  }
  return best?.id ?? null;
}

/** The block added to writing prompts. Empty when no voice applies. */
export function voiceText(id: number | null | undefined): string {
  if (!id) return "";
  const r = db.prepare("SELECT * FROM voices WHERE id = ?").get(id) as Row | undefined;
  if (!r) return "";
  const v = toVoice(r);
  const lines = [
    `Channel voice: ${v.name}${v.niche ? ` (${v.niche})` : ""}`,
    v.tone && `Tone: ${v.tone}`,
    v.audience && `Audience: ${v.audience}`,
    v.dos && `Always: ${v.dos}`,
    v.donts && `Never: ${v.donts}`,
    v.learned.rules.length && `Learned from results: ${v.learned.rules.join("; ")}`,
    v.learned.hooks.length && `Hooks that worked: ${v.learned.hooks.slice(0, 8).join(" | ")}`,
    v.learned.avoid.length && `Avoid (rejected before): ${v.learned.avoid.join("; ")}`,
  ].filter(Boolean);
  return lines.join("\n");
}

/** Voice for an idea: the one set on it, or the best keyword match. */
export function voiceForIdea(idea: { voiceId?: number | null; text: string }): number | null {
  return idea.voiceId ?? matchVoice(idea.text);
}

// ---- Learning from results (one AI task; you approve what it learned by seeing it) ----

export function learnPrompt(id: number) {
  const v = getVoice(id);
  const rows = (status: string, order = "d.updated DESC") =>
    db
      .prepare(
        `SELECT d.platform, d.title, substr(d.body, 1, 220) AS body,
           (SELECT m.views FROM metrics m WHERE m.draftId = d.id ORDER BY m.recorded DESC, m.id DESC LIMIT 1) AS views
         FROM drafts d JOIN ideas i ON i.id = d.ideaId WHERE i.voiceId = ? AND ${status} ORDER BY ${order} LIMIT 12`,
      )
      .all(id) as { platform: string; title: string; body: string; views: number | null }[];
  const fmt = (list: ReturnType<typeof rows>) =>
    list.length
      ? list
          .map(
            (r) =>
              `- [${r.platform}] ${r.title}${r.views != null ? ` (${r.views} views)` : ""}: ${r.body.replace(/\s+/g, " ")}`,
          )
          .join("\n")
      : "(none yet)";
  return renderPrompt("voice-learn", {
    voice: voiceText(id),
    approved: fmt(rows("d.status IN ('approved','posted')")),
    rejected: fmt(rows("d.status = 'rejected'")),
    top: fmt(rows("d.status = 'posted'", "views DESC NULLS LAST")),
    hooks: hookWinners(id).join("\n") || "(none yet)",
    name: v.name,
  });
}

export function learnVoice(id: number, provider?: string) {
  const taskId = createTask("voice-learn", id, learnPrompt(id), { provider });
  return { taskId };
}

export function applyVoiceLearn(id: number, reply: string) {
  const j = extractJson(reply, "object") as any;
  const learned = parseLearned(JSON.stringify(j));
  if (!learned.rules.length && !learned.hooks.length && !learned.avoid.length)
    throw new HttpError(400, 'Reply needs {"rules":[],"hooks":[],"avoid":[]}.');
  const old = getVoice(id).learned;
  // Keep hooks proven in the hook lab even if the AI drops them.
  const proven = hookWinners(id);
  learned.hooks = [...new Set([...proven, ...learned.hooks, ...old.hooks])].slice(0, 20);
  db.prepare("UPDATE voices SET learned = ?, learnedAt = ? WHERE id = ?").run(JSON.stringify(learned), now(), id);
}

// ---- Hook lab: title / thumbnail variants, pick the winner by numbers ----

type HookRow = Omit<HookTest, "variants" | "task"> & { variants: string };
const cleanVariant = (x: any): HookVariant => ({
  text: str(x?.text ?? x?.title, 140),
  thumb: str(x?.thumb ?? x?.thumbnail, 60),
  why: str(x?.why, 300),
  score: Number.isFinite(Number(x?.score)) && x?.score !== null && x?.score !== "" ? Number(x.score) : null,
  thumbAsset: Number(x?.thumbAsset) || null,
  views: x?.views === null || x?.views === "" || x?.views === undefined ? null : Math.max(0, Number(x.views) || 0),
  ctr: x?.ctr === null || x?.ctr === "" || x?.ctr === undefined ? null : Math.max(0, Number(x.ctr) || 0),
});
const toTest = (r: HookRow): HookTest => {
  let variants: HookVariant[] = [];
  try {
    variants = (JSON.parse(r.variants) as any[]).map(cleanVariant);
  } catch {}
  return { ...r, variants, task: latestTask("hooks", r.id) };
};

export function getHookTest(id: number): HookTest {
  const r = db.prepare("SELECT * FROM hook_tests WHERE id = ?").get(id) as HookRow | undefined;
  if (!r) throw new HttpError(404, "Hook test not found.");
  return toTest(r);
}
export const listHookTests = () =>
  (db.prepare("SELECT * FROM hook_tests ORDER BY id DESC LIMIT 100").all() as HookRow[]).map(toTest);

function hookWinners(voiceId: number): string[] {
  return (
    db
      .prepare(
        "SELECT variants, winner FROM hook_tests WHERE voiceId = ? AND winner IS NOT NULL ORDER BY id DESC LIMIT 10",
      )
      .all(voiceId) as { variants: string; winner: number }[]
  )
    .map((r) => {
      try {
        return String(JSON.parse(r.variants)[r.winner]?.text ?? "");
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

export function createHookTest(b: any, provider?: string): HookTest {
  let topic = str(b.topic, 600);
  const ideaId = Number(b.ideaId) || null;
  if (ideaId) {
    const idea = db.prepare("SELECT text, voiceId FROM ideas WHERE id = ?").get(ideaId) as
      { text: string; voiceId: number | null } | undefined;
    if (!idea) throw new HttpError(404, "Idea not found.");
    topic ||= idea.text;
    b.voiceId ??= idea.voiceId;
  }
  if (!topic) throw new HttpError(400, "What is the video about?");
  const voiceId = Number(b.voiceId) || matchVoice(topic);
  const count = Math.min(6, Math.max(2, Number(b.count) || 4));
  const r = db.prepare("INSERT INTO hook_tests (ideaId, voiceId, topic) VALUES (?, ?, ?)").run(ideaId, voiceId, topic);
  const id = Number(r.lastInsertRowid);
  createTask(
    "hooks",
    id,
    renderPrompt("hooks", {
      topic,
      count: String(count),
      platform: str(b.platform, 40) || "YouTube",
      voice: voiceText(voiceId),
      winners: voiceId ? hookWinners(voiceId).join("\n") : "",
    }),
    { provider },
  );
  return getHookTest(id);
}

export function applyHooks(id: number, reply: string) {
  const raw = extractJson(reply, "array") as any[];
  const variants = raw
    .map(cleanVariant)
    .filter((v) => v.text)
    .slice(0, 6);
  if (variants.length < 2) throw new HttpError(400, "Need at least 2 variants with a text.");
  db.prepare("UPDATE hook_tests SET variants = ?, status = 'running' WHERE id = ?").run(JSON.stringify(variants), id);
}

export function updateHookTest(id: number, b: any): HookTest {
  const t = getHookTest(id);
  if (Array.isArray(b.variants)) {
    const variants = b.variants.map(cleanVariant).slice(0, 6);
    for (const v of variants) if (v.thumbAsset) requireAsset(v.thumbAsset, "image");
    db.prepare("UPDATE hook_tests SET variants = ? WHERE id = ?").run(JSON.stringify(variants), id);
  }
  if (b.topic !== undefined)
    db.prepare("UPDATE hook_tests SET topic = ? WHERE id = ?").run(str(b.topic, 600) || t.topic, id);
  if (b.winner !== undefined) {
    const w = b.winner === null ? null : Number(b.winner);
    const n = getHookTest(id).variants.length;
    if (w !== null && !(w >= 0 && w < n)) throw new HttpError(400, "Pick one of the variants.");
    db.prepare("UPDATE hook_tests SET winner = ?, status = ? WHERE id = ?").run(w, w === null ? "running" : "done", id);
    // The winner becomes a known hook for the voice right away.
    const test = getHookTest(id);
    if (w !== null && test.voiceId) {
      const v = getVoice(test.voiceId);
      const hook = test.variants[w].text;
      if (!v.learned.hooks.includes(hook)) {
        v.learned.hooks = [hook, ...v.learned.hooks].slice(0, 20);
        db.prepare("UPDATE voices SET learned = ? WHERE id = ?").run(JSON.stringify(v.learned), v.id);
      }
    }
  }
  return getHookTest(id);
}

/** Suggests a winner from the numbers: highest CTR, then views. */
export function suggestWinner(t: HookTest): number | null {
  let best: number | null = null;
  t.variants.forEach((v, i) => {
    if (v.ctr == null && v.views == null) return;
    const b = best == null ? null : t.variants[best];
    if (!b || (v.ctr ?? -1) > (b.ctr ?? -1) || ((v.ctr ?? -1) === (b.ctr ?? -1) && (v.views ?? 0) > (b.views ?? 0)))
      best = i;
  });
  return best;
}

export function deleteHookTest(id: number) {
  getHookTest(id);
  db.prepare("DELETE FROM hook_tests WHERE id = ?").run(id);
}
