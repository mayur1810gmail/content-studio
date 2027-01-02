import type { ChatAction, ChatMessage } from "../shared/types.ts";
import { startRun } from "./agents/chain.ts";
import { createTask } from "./agents/tasks.ts";
import { createAd, listAds } from "./ads.ts";
import { addDays, periodStats, statsText } from "./analytics.ts";
import { todayLocal } from "./context.ts";
import { db } from "./db/index.ts";
import { requireIdea } from "./drafts.ts";
import { enqueue } from "./jobs/queue.ts";
import { HttpError } from "./lib/http.ts";
import { extractJson } from "./lib/json.ts";
import { draftsPrompt, renderPrompt } from "./prompts.ts";
import { createPost, listPosts } from "./posts.ts";
import { findHabit, logHabit, personalText, saveBill, saveExpense, saveHabit, saveNote, saveTask } from "./personal.ts";
import { getProvider } from "./providers/index.ts";
import { createRepurpose } from "./repurpose.ts";
import { scheduleIdea } from "./slots.ts";
import { listWorkflows, onIdeaAdded, startWorkflow } from "./workflows.ts";

/**
 * Phase 7: the chat assistant. You type what you want ("make a horror
 * carousel about the well and put it on the calendar"); the AI answers with
 * a reply and proposed actions. Actions are buttons: nothing runs until you
 * click, and none of them posts, approves or spends money.
 */

type Row = {
  id: number;
  role: ChatMessage["role"];
  text: string;
  actions: string;
  taskId: number | null;
  created: string;
};
const toMsg = (r: Row): ChatMessage => {
  let actions: ChatAction[] = [];
  try {
    actions = JSON.parse(r.actions);
  } catch {
    // keep none
  }
  return { ...r, actions };
};

export const listChat = (limit = 100) =>
  (
    db.prepare("SELECT * FROM (SELECT * FROM chat_messages ORDER BY id DESC LIMIT ?) ORDER BY id").all(limit) as Row[]
  ).map(toMsg);
const getMsg = (id: number) => {
  const r = db.prepare("SELECT * FROM chat_messages WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Message not found.");
  return toMsg(r);
};
const addMsg = (role: ChatMessage["role"], text: string, actions: ChatAction[] = [], taskId: number | null = null) =>
  Number(
    db
      .prepare("INSERT INTO chat_messages (role, text, actions, taskId) VALUES (?, ?, ?, ?)")
      .run(role, text, JSON.stringify(actions), taskId).lastInsertRowid,
  );

export function clearChat() {
  db.prepare("DELETE FROM ai_tasks WHERE kind = 'chat' AND status != 'done'").run();
  db.prepare("DELETE FROM chat_messages").run();
}

/** A short picture of the app for the AI: ids it can use, and the numbers. */
export function contextText(): string {
  const lines: string[] = [];
  const ideas = db
    .prepare(
      "SELECT id, text, score, status, language FROM ideas WHERE status != 'archived' ORDER BY COALESCE(score, -1) DESC, id DESC LIMIT 15",
    )
    .all() as { id: number; text: string; score: number | null; status: string; language: string | null }[];
  lines.push(
    "Ideas (best first):",
    ...(ideas.length
      ? ideas.map(
          (i) =>
            `- #${i.id} [${i.status}${i.score != null ? `, score ${i.score}` : ""}${i.language ? `, ${i.language}` : ""}] ${i.text.slice(0, 100)}`,
        )
      : ["- none yet"]),
  );
  const drafts = db.prepare("SELECT status, COUNT(*) AS n FROM drafts GROUP BY status").all() as {
    status: string;
    n: number;
  }[];
  lines.push(`Drafts: ${drafts.map((d) => `${d.n} ${d.status}`).join(", ") || "none"}`);
  const recent = db
    .prepare("SELECT d.id, d.platform, d.title, d.status, d.ideaId FROM drafts d ORDER BY d.id DESC LIMIT 8")
    .all() as { id: number; platform: string; title: string | null; status: string; ideaId: number }[];
  if (recent.length)
    lines.push(
      "Recent drafts:",
      ...recent.map(
        (d) => `- draft #${d.id} (idea #${d.ideaId}) ${d.platform}, ${d.status}: ${(d.title || "").slice(0, 60)}`,
      ),
    );
  const today = todayLocal();
  const sched = db
    .prepare(
      "SELECT s.date, s.time, d.platform, d.status FROM schedule s JOIN drafts d ON d.id = s.draftId WHERE s.date BETWEEN ? AND ? ORDER BY s.date, s.time",
    )
    .all(today, addDays(today, 7)) as { date: string; time: string | null; platform: string; status: string }[];
  lines.push(
    `Today is ${today}. Next 7 days on the calendar: ${sched.length ? sched.map((s) => `${s.date} ${s.platform} (${s.status})`).join("; ") : "nothing"}`,
  );
  const ads = listAds().slice(0, 5);
  if (ads.length) lines.push("Ads:", ...ads.map((a) => `- ad #${a.id} ${a.title} (${a.stage})`));
  const posts = listPosts().slice(0, 5);
  if (posts.length) lines.push("Posts:", ...posts.map((p) => `- post #${p.id} ${p.title} (${p.kind})`));
  const wfs = listWorkflows();
  if (wfs.length)
    lines.push(
      "Workflows:",
      ...wfs.map((w) => `- workflow #${w.id} ${w.name} (${w.enabled ? w.trigger.type : "off"})`),
    );
  lines.push("Personal today:", personalText());
  try {
    lines.push("Last 30 days:", statsText(periodStats(addDays(today, -29), today)).slice(0, 1500));
  } catch {
    // no numbers yet
  }
  return lines.join("\n");
}

/** You send a message: it is saved and a chat task asks the AI. */
export function sendChat(text: string, provider?: string) {
  const message = String(text ?? "")
    .trim()
    .slice(0, 4000);
  if (!message) throw new HttpError(400, "Type a message first.");
  const history = listChat(12)
    .map(
      (m) => `${m.role === "user" ? "Owner" : m.role === "assistant" ? "Assistant" : "App"}: ${m.text.slice(0, 600)}`,
    )
    .join("\n");
  addMsg("user", message);
  const reply = addMsg("assistant", "…");
  const taskId = createTask(
    "chat",
    reply,
    renderPrompt("chat", { context: contextText(), history: history || "(new chat)", message }),
    { provider },
  );
  db.prepare("UPDATE chat_messages SET taskId = ? WHERE id = ?").run(taskId, reply);
  return listChat();
}

const TOOLS = [
  "add_idea",
  "start_agent_team",
  "write_drafts",
  "make_ad",
  "make_post",
  "repurpose",
  "schedule_idea",
  "run_workflow",
  "score_ideas",
  "open_page",
  "add_task",
  "add_note",
  "add_bill",
  "add_expense",
  "log_habit",
];
const PAGES = [
  "today",
  "ideas",
  "studio",
  "publish",
  "ad-maker",
  "post-maker",
  "repurpose",
  "workflows",
  "cast",
  "flow",
  "analytics",
  "review",
  "library",
  "videos",
  "calendar",
  "assistant",
  "inbox",
  "trends",
  "voices",
  "hook-lab",
  "personal",
  "brands",
];

export function applyChat(msgId: number, reply: string) {
  getMsg(msgId);
  const j = extractJson(reply, "object");
  const text = typeof j.reply === "string" && j.reply.trim() ? j.reply.trim().slice(0, 4000) : "";
  const actions: ChatAction[] = (Array.isArray(j.actions) ? j.actions : [])
    .filter((a: any) => TOOLS.includes(a?.tool))
    .slice(0, 4)
    .map((a: any) => ({
      tool: a.tool,
      args: a.args && typeof a.args === "object" && !Array.isArray(a.args) ? a.args : {},
      label: String(a.label || a.tool.replace(/_/g, " ")).slice(0, 120),
      state: "proposed" as const,
    }));
  if (!text && !actions.length) throw new HttpError(400, "The reply is empty.");
  db.prepare("UPDATE chat_messages SET text = ?, actions = ? WHERE id = ?").run(
    text || "Here's what I can do:",
    JSON.stringify(actions),
    msgId,
  );
}

const num = (v: unknown, what: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Which ${what}? The action has no ${what} number.`);
  return n;
};

/** Runs one proposed action. Returns what happened and where to look. */
async function runAction(a: ChatAction): Promise<{ result: string; link?: string }> {
  const x = a.args as Record<string, any>;
  switch (a.tool) {
    case "add_idea": {
      const text = String(x.text ?? "").trim();
      if (!text) throw new HttpError(400, "The idea has no text.");
      const language = ["English", "Hindi", "Hinglish"].includes(x.language) ? x.language : null;
      const id = Number(
        db.prepare("INSERT INTO ideas (text, language) VALUES (?, ?)").run(text.slice(0, 2000), language)
          .lastInsertRowid,
      );
      onIdeaAdded(id);
      return { result: `Idea #${id} added.`, link: "ideas" };
    }
    case "start_agent_team": {
      const id = num(x.ideaId, "idea");
      startRun(id, "manual");
      return { result: `The agent team started on idea #${id}.`, link: "studio" };
    }
    case "write_drafts": {
      const idea = requireIdea(num(x.ideaId, "idea"));
      createTask("drafts", idea.id, draftsPrompt(idea));
      return {
        result: `Writing drafts for idea #${idea.id}. They appear in Studio when the AI is done (or paste the reply on Today).`,
        link: "studio",
      };
    }
    case "make_ad": {
      const ad = createAd({
        brief: {
          product: x.product,
          idea: x.idea || x.product,
          seconds: x.seconds,
          format: x.format,
          language: x.language,
        },
      });
      return { result: `Ad #${ad.id} started: ${ad.title}.`, link: `ad-maker#${ad.id}` };
    }
    case "make_post": {
      const p = createPost({ brief: { topic: x.topic, kind: x.kind, slides: x.slides, language: x.language } });
      return { result: `Post #${p.id} started: ${p.title}.`, link: `post-maker#${p.id}` };
    }
    case "repurpose": {
      const r = createRepurpose({ source: x.source, targets: x.targets, language: x.language });
      return { result: `Repurposing started (#${r.id}).`, link: `repurpose#${r.id}` };
    }
    case "schedule_idea": {
      const n = scheduleIdea(num(x.ideaId, "idea"));
      return {
        result: n
          ? `Put ${n} draft(s) on the calendar. Approve them in Publish before they go out.`
          : "That idea has no drafts waiting for a date.",
        link: "calendar",
      };
    }
    case "run_workflow": {
      startWorkflow(num(x.workflowId, "workflow"), "assistant");
      return { result: "Workflow started.", link: "workflows" };
    }
    case "score_ideas": {
      if (!getProvider().automatic)
        return { result: "Scoring in copy-paste mode: open Ideas and use Score to copy the prompt.", link: "ideas" };
      enqueue("score-ideas", {}, { maxAttempts: 2 });
      return { result: "Scoring your new ideas in the background.", link: "ideas" };
    }
    case "add_task": {
      const t = saveTask(null, {
        title: x.title,
        due: x.due,
        time: x.time,
        repeat: x.repeat,
        notes: x.notes,
        list: x.list,
      });
      return {
        result: `Task added: ${t.title}${t.due ? ` (${t.due}${t.time ? ` ${t.time}` : ""})` : ""}${t.repeat !== "none" ? `, repeats ${t.repeat}` : ""}.`,
        link: "personal",
      };
    }
    case "add_note": {
      const n = saveNote(null, { title: x.title, body: x.body ?? x.text });
      return { result: `Note saved: ${n.title || n.body.slice(0, 40)}.`, link: "personal" };
    }
    case "add_bill": {
      const b = saveBill(null, {
        name: x.name,
        amount: x.amount,
        dueDay: Number(x.dueDay),
        category: x.category,
        autopay: x.autopay,
      });
      return { result: `Bill added: ${b.name}, due on the ${b.dueDay} every month.`, link: "personal" };
    }
    case "add_expense": {
      const e = saveExpense(null, { amount: x.amount, category: x.category, note: x.note, date: x.date, kind: x.kind });
      return {
        result: `Logged ${e.kind === "income" ? "income" : "spend"} ₹${e.amount} (${e.category}).`,
        link: "personal",
      };
    }
    case "log_habit": {
      const name = String(x.name ?? "").trim();
      if (!name) throw new HttpError(400, "Which habit?");
      const id = findHabit(name) ?? saveHabit(null, { name }).id;
      const h = logHabit(id, { date: x.date });
      return { result: `Ticked ${h.name}. Streak: ${h.streak} day${h.streak === 1 ? "" : "s"}.`, link: "personal" };
    }
    case "open_page": {
      const page = PAGES.includes(x.page) ? x.page : "today";
      return { result: `Open ${page}.`, link: page };
    }
    default:
      throw new HttpError(400, "That action isn't allowed.");
  }
}

/** You clicked an action button (index), or "Do all" (index omitted). */
export async function doActions(msgId: number, index?: number) {
  const msg = getMsg(msgId);
  if (msg.role !== "assistant") throw new HttpError(400, "Only assistant suggestions can be run.");
  const which = index === undefined ? msg.actions.map((_, i) => i) : [index];
  if (index !== undefined && !msg.actions[index]) throw new HttpError(404, "Action not found.");
  for (const i of which) {
    const a = msg.actions[i];
    if (a.state !== "proposed") continue;
    try {
      const r = await runAction(a);
      msg.actions[i] = { ...a, state: "done", result: r.result, link: r.link };
    } catch (e) {
      msg.actions[i] = { ...a, state: "failed", result: (e as Error).message };
    }
  }
  db.prepare("UPDATE chat_messages SET actions = ? WHERE id = ?").run(JSON.stringify(msg.actions), msgId);
  return getMsg(msgId);
}

export function skipAction(msgId: number, index: number) {
  const msg = getMsg(msgId);
  if (!msg.actions[index]) throw new HttpError(404, "Action not found.");
  if (msg.actions[index].state === "proposed") msg.actions[index].state = "skipped";
  db.prepare("UPDATE chat_messages SET actions = ? WHERE id = ?").run(JSON.stringify(msg.actions), msgId);
  return getMsg(msgId);
}
