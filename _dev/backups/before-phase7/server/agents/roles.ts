import type { Draft, Idea, Role, Scene } from "../../shared/types.ts";
import { scheduleText, todayLocal } from "../context.ts";
import { db } from "../db/index.ts";
import { parseReply, saveGenerated } from "../drafts.ts";
import { HttpError } from "../lib/http.ts";
import { extractJson } from "../lib/json.ts";
import type { AiProvider } from "../providers/types.ts";

export type Ctx = {
  idea: Idea;
  /** Outputs of steps already done in this run. */
  outputs: Partial<Record<Role, string>>;
  provider: AiProvider;
};

type RoleDef = {
  label: string;
  web?: boolean;
  json?: boolean;
  /** Return a reason to skip this step without calling the AI. */
  skip?: (ctx: Ctx) => string | null;
  /** Extra {{placeholders}} for prompts/<role>.md. */
  vars: (ctx: Ctx) => Record<string, string>;
  /** Check the reply, save what it produced, and return what to keep on the step. */
  apply: (ctx: Ctx, reply: string) => { output: string; summary: string };
};

const firstLine = (s: string) =>
  s
    .trim()
    .split(/\r?\n/)[0]
    .replace(/^#+\s*/, "")
    .slice(0, 140);
const requireText = (reply: string, min = 40) => {
  const t = reply.trim();
  if (t.length < min) throw new HttpError(400, "The reply is too short. Paste the whole answer.");
  return t;
};

export function parseScenes(output: string | undefined): { look: string; scenes: Scene[] } | null {
  if (!output) return null;
  try {
    return JSON.parse(output);
  } catch {
    return null;
  }
}

/** Drafts of this idea that can still be scheduled (open and not on the calendar). */
const unscheduled = (ideaId: number) =>
  db
    .prepare(
      `SELECT d.* FROM drafts d LEFT JOIN schedule s ON s.draftId = d.id
       WHERE d.ideaId = ? AND d.status IN ('draft','approved') AND s.id IS NULL AND d.platform <> 'Calendar'
       ORDER BY d.id`,
    )
    .all(ideaId) as Draft[];

export const ROLE_DEFS: Record<Role, RoleDef> = {
  researcher: {
    label: "Researcher",
    web: true,
    vars: ({ provider }) => ({
      webNote: provider.canSearch
        ? "Search the web to check current trends and any facts. Cite only pages you actually opened."
        : provider.automatic
          ? 'You cannot browse the web. Rely on what you know and write "not checked" for anything about current trends.'
          : 'If you can search the web, use it to check trends and facts and cite the pages. Otherwise rely on what you know and write "not checked" for anything current.',
    }),
    apply: (_ctx, reply) => {
      const output = requireText(reply);
      const angle = output.match(/##\s*Angle\s*\n+([^\n]+)/i)?.[1] ?? firstLine(output);
      return { output, summary: angle.slice(0, 160) };
    },
  },

  scriptwriter: {
    label: "Scriptwriter",
    vars: ({ outputs }) => ({ research: outputs.researcher ?? "None." }),
    apply: (_ctx, reply) => {
      const output = requireText(reply);
      return { output, summary: firstLine(output) };
    },
  },

  director: {
    label: "Director",
    json: true,
    vars: ({ outputs }) => ({ research: outputs.researcher ?? "None.", script: outputs.scriptwriter ?? "" }),
    apply: ({ idea, outputs }, reply) => {
      const j = extractJson(reply, "object");
      const scenes: Scene[] = (Array.isArray(j.scenes) ? j.scenes : [])
        .filter((s: any) => typeof s?.narration === "string" && typeof s?.visual === "string" && s.narration.trim())
        .map((s: any) => ({
          narration: s.narration.trim(),
          visual: s.visual.trim(),
          seconds: Number(s.seconds) > 0 ? Math.round(Number(s.seconds)) : undefined,
        }));
      if (!scenes.length) throw new HttpError(400, "The reply has no scenes with narration and visual.");
      const look = typeof j.look === "string" && j.look.trim() ? j.look.trim() : "vertical 9:16";

      // Save as a video script (one per idea) so it opens in the Videos page.
      const title = firstLine(outputs.scriptwriter ?? "") || idea.text.slice(0, 80);
      const narration = scenes.map((s) => s.narration).join("\n\n");
      const scenesJson = JSON.stringify(scenes);
      const existing = db.prepare("SELECT id FROM scripts WHERE ideaId = ?").get(idea.id) as { id: number } | undefined;
      if (existing) {
        db.prepare("UPDATE scripts SET title = ?, script = ?, look = ?, scenes = ? WHERE id = ?").run(
          title,
          narration,
          look,
          scenesJson,
          existing.id,
        );
      } else {
        db.prepare("INSERT INTO scripts (title, script, look, scenes, ideaId) VALUES (?, ?, ?, ?, ?)").run(
          title,
          narration,
          look,
          scenesJson,
          idea.id,
        );
      }
      const total = scenes.reduce((n, s) => n + (s.seconds ?? 0), 0);
      return {
        output: JSON.stringify({ look, scenes }),
        summary: `${scenes.length} scenes${total ? `, ${total}s` : ""} · ${look}`.slice(0, 160),
      };
    },
  },

  captions: {
    label: "Caption writer",
    json: true,
    vars: ({ outputs }) => {
      const s = parseScenes(outputs.director);
      return {
        research: outputs.researcher ?? "None.",
        script: outputs.scriptwriter ?? "",
        scenes: s ? s.scenes.map((x, i) => `${i + 1}. ${x.narration} [visual: ${x.visual}]`).join("\n") : "None.",
      };
    },
    apply: ({ idea }, reply) => {
      const items = parseReply(reply);
      const r = saveGenerated(idea.id, items);
      const kept = r.skipped.length ? `, kept approved: ${r.skipped.join(", ")}` : "";
      return {
        output: JSON.stringify(r),
        summary: `${items.length} platform drafts (${r.created} new, ${r.updated} updated${kept})`,
      };
    },
  },

  planner: {
    label: "Planner",
    json: true,
    skip: ({ idea }) => (unscheduled(idea.id).length ? null : "Nothing left to schedule."),
    vars: ({ idea }) => ({
      platforms: unscheduled(idea.id)
        .map((d) => `- ${d.platform}`)
        .join("\n"),
      schedule: scheduleText(),
    }),
    apply: ({ idea }, reply) => {
      const list = extractJson(reply, "array");
      if (!Array.isArray(list)) throw new HttpError(400, "Expected a list of dates.");
      const open = new Map(unscheduled(idea.id).map((d) => [d.platform, d]));
      const first = todayLocal();
      const last = todayLocal(30);
      const placed: string[] = [];
      for (const item of list) {
        const d = open.get(String(item?.platform));
        const date = String(item?.date ?? "");
        const time = /^\d{2}:\d{2}$/.test(String(item?.time)) ? String(item.time) : null;
        if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < first || date > last) continue;
        db.prepare("INSERT INTO schedule (draftId, date, time) VALUES (?, ?, ?)").run(d.id, date, time);
        open.delete(d.platform);
        placed.push(`${date.slice(5)} ${d.platform}`);
      }
      if (!placed.length) throw new HttpError(400, "No valid dates in the reply (use the next 30 days).");
      return {
        output: JSON.stringify(list),
        summary: `Scheduled ${placed.length}: ${placed.join(", ")}`.slice(0, 200),
      };
    },
  },
};
