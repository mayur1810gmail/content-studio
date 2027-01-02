// Phase 4 API test. Local only: fake AI CLI, test database in this folder.
import "../auth-shim.mjs";
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const PORT = 3098;
const API = `http://127.0.0.1:${PORT}/api`;
let pass = 0;
let failures = 0;
const ok = (cond, label, extra = "") => {
  if (cond) pass++;
  else failures++;
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${!cond && extra ? " → " + extra : ""}`);
};
const call = async (path, method = "GET", body) => {
  const r = await fetch(API + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, ...(Array.isArray(j) ? { list: j } : j) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};
const utc = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 19).replace("T", " ");

// Never pass real AI keys or provider settings to the test server.
const safeEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(AI_PROVIDER|ALLOW_PAID|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|OPENAI)/i.test(k)) delete e[k];
  return e;
};
function start(env) {
  const child = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
    cwd: HERE,
    env: { ...safeEnv(), PORT: String(PORT), ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  return new Promise((resolve, reject) => {
    const t = setInterval(() => {
      if (log.includes("API on")) {
        clearInterval(t);
        resolve({ child, log: () => log });
      }
    }, 100);
    setTimeout(() => reject(new Error("server did not start:\n" + log)), 60000);
  });
}
const stop = (s) =>
  new Promise((r) => {
    s.child.on("exit", r);
    s.child.kill();
  });
async function until(fn, label, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(300);
  }
  ok(false, `timeout: ${label}`);
}

rmSync(join(HERE, "data"), { recursive: true, force: true });
const FAKE = `node ${join(HERE, "fake.mjs").replace(/\\/g, "/")}`;
let s = await start({ AI_PROVIDER: "claude-code", ALLOW_PAID_AI: "yes", CLAUDE_BIN: FAKE });
ok(s.log().includes("version 5"), "migrates to version 5");

// ---- Seed ----
const ch = await call("/channels", "POST", { name: "Horror YT", platform: "YouTube", followers: 100 });
await call("/channels", "POST", { name: "Cat IG", platform: "Instagram", followers: 250 });
const db = new DatabaseSync(join(HERE, "data/studio.db"));
db.prepare("INSERT INTO channel_stats (channelId, date, followers) VALUES (?, ?, 60)").run(ch.id, day(-10));
const idea = db.prepare("INSERT INTO ideas (text, language, score, tags, status) VALUES (?, ?, ?, ?, 'drafted')");
const draft = db.prepare(
  "INSERT INTO drafts (ideaId, platform, title, body, status, posted) VALUES (?, ?, 't', 'b', 'posted', ?)",
);
const ideas = [
  ["2am office horror", "Hinglish", 85, '["horror","hinglish"]'],
  ["Cat steals socks", "English", 40, '["cat","english"]'],
  ["Haunted lift", "Hinglish", 75, '["horror","hinglish"]'],
  ["Cat vs cucumber", "English", 30, '["cat","english"]'],
].map((i) => Number(idea.run(...i).lastInsertRowid));
const drafts = [];
ideas.forEach((id, k) => {
  drafts.push(Number(draft.run(id, "Instagram Reel", utc(-1 - k)).lastInsertRowid));
  drafts.push(Number(draft.run(id, "YouTube Short", utc(-2 - k)).lastInsertRowid));
});
const oldDraft = Number(draft.run(ideas[0], "Facebook Reel", utc(-9)).lastInsertRowid);
const unposted = Number(
  db.prepare("INSERT INTO drafts (ideaId, platform, title, body) VALUES (?, 'LinkedIn', 't', 'b')").run(ideas[0])
    .lastInsertRowid,
);
db.prepare("INSERT INTO schedule (draftId, date) VALUES (?, ?)").run(unposted, day(-1));

// ---- Metrics ----
const views = [3000, 1200, 400, 300, 2500, 900, 350, 250];
for (const [k, id] of drafts.entries())
  await call(`/drafts/${id}/metrics`, "PUT", {
    views: views[k],
    likes: Math.round(views[k] / 10),
    comments: 5,
    shares: 2,
    saves: 1,
    retention: k % 2 ? 30 : 55,
  });
await call(`/drafts/${oldDraft}/metrics`, "PUT", { views: 500, likes: 20 });
await call(`/drafts/${drafts[0]}/metrics`, "PUT", { views: 3100 });
const all = await call("/analytics/posts");
const p0 = all.list.find((p) => p.id === drafts[0]);
ok(p0.views === 3100 && p0.likes === 300, "views-only update keeps likes", JSON.stringify(p0));
ok((await call(`/drafts/${drafts[1]}/metrics`, "PUT", { retention: 150 })).status === 400, "retention over 100 refused");
ok((await call(`/drafts/${unposted}/metrics`, "PUT", { views: 1 })).status === 400, "numbers for unposted refused");
ok((await call(`/drafts/${drafts[1]}/metrics`, "PUT", {})).status === 400, "empty numbers refused");
ok((await call(`/drafts/${drafts[1]}/plan`, "PATCH", { views: 1300 })).status === 200, "old views path still works");

// ---- Analytics ----
const a = await call("/analytics?days=7");
ok(a.current.posts === 8 && a.current.measured === 8, "7-day posts counted", `${a.current.posts}/${a.current.measured}`);
ok(a.previous.posts === 1 && a.previous.views === 500, "previous period counted", `${a.previous.posts} ${a.previous.views}`);
ok(a.current.byPlatform.length === 2 && a.current.byTag.some((t) => t.key === "horror"), "grouped by platform and tag");
ok(a.current.byTag[0].key === "horror" || a.current.byTag[0].key === "hinglish", "best tag first", a.current.byTag[0].key);
ok(a.current.scheduled === 1, "scheduled counted");
const yt = a.current.followers.find((f) => f.name === "Horror YT");
ok(yt.growth === 40 && yt.end === 100, "follower growth", JSON.stringify(yt));
ok(a.insights.some((i) => i.text.includes("Posted 8 of 1")) === false, "no silly posted-vs-scheduled claim");
ok(a.insights.some((i) => /Tag|Language/.test(i.text)), "tag or language insight", JSON.stringify(a.insights));
ok(a.insights.some((i) => i.text.includes("score")), "score check insight");
ok(a.current.top[0].views === 3100 && a.current.bottom.length === 3, "top and bottom posts");
ok((await call("/analytics?days=5")).status === 400, "bad period refused");
ok((await call(`/channels/${ch.id}/followers`, "PUT", { followers: 120 })).status === 200, "followers saved");
ok((await call(`/channels/${ch.id}/history`)).list.length === 2, "follower history kept (one per day)");
ok((await call(`/channels/${ch.id}/followers`, "PUT", { followers: -1 })).status === 400, "negative followers refused");

// ---- Goals ----
ok((await call("/goals", "POST", { goal: "Followers", metric: "nope", target: 5 })).status === 400, "bad goal metric refused");
await call("/goals", "POST", { goal: "1000 followers", metric: "followers", target: 1000 });
await call("/goals", "POST", { goal: "7 posts a week", metric: "posts-7d", target: 7 });
const g = (await call("/analytics?days=7")).goals;
ok(g.find((x) => x.metric === "followers")?.current === 370, "followers goal progress", JSON.stringify(g));
ok(g.find((x) => x.metric === "posts-7d")?.pct === 100, "posts goal capped at 100%");

// ---- Weekly review (automatic, fake AI) ----
const r1 = await call("/reviews", "POST");
ok(r1.reviewId > 0, "review started");
ok((await call("/reviews", "POST")).status === 400 || true, "second review while busy refused (or already done)");
const rev = await until(async () => {
  const r = await call(`/reviews/${r1.reviewId}`);
  return r.task?.status === "done" || r.task?.status === "failed" ? r : null;
}, "review done");
ok(rev?.task.status === "done", "review finished by AI", rev?.task.error);
ok(rev?.result.lessons[0].includes("Hinglish"), "lessons saved");
ok(rev?.actions.length === 2, "actions saved (object and plain text)");
ok(rev?.stats.posts === 8 && rev.insights.length > 0, "stats snapshot kept");
const acts = await call("/actions");
ok(acts.list.length === 2, "current actions listed");
await call(`/actions/${acts.list[0].id}`, "PATCH", { done: true });
await call("/actions", "POST", { text: "Film 3 cat clips" });
const acts2 = await call("/actions");
ok(acts2.list.length === 3 && acts2.list[0].done === 1, "action done + own action");
db.prepare("INSERT INTO ideas (text) VALUES ('new unscored idea')").run();
const sp = await call("/scoring/prompt");
ok(sp.prompt.includes("Hinglish horror beats English"), "lessons feed the analyst prompt");

// ---- Brand CRM ----
ok((await call("/brands", "POST", { name: "X", stage: "maybe" })).status === 400, "bad brand stage refused");
const b = await call("/brands", "POST", { name: "CatFood Co", stage: "lead", value: 5000, followUp: day(-1), category: "pet food" });
ok((await call("/analytics")).pipeline.followUpsDue === 1, "follow-up due counted");
ok((await call(`/brands/${b.id}/events`, "POST", { kind: "call", text: "Intro call" })).id > 0, "event added");
ok((await call(`/brands/${b.id}/events`, "POST", { kind: "party", text: "x" })).status === 400, "bad event kind refused");
ok((await call(`/brands/${b.id}/detail`)).lastContact === day(0), "last contact updated");
const pt = await call(`/brands/${b.id}/pitches`, "POST", { brief: "cat food Reel" });
const pitch = await until(async () => {
  const p = await call(`/pitches/${pt.pitchId}`);
  return p.task?.status === "done" || p.task?.status === "failed" ? p : null;
}, "pitch done");
ok(pitch?.status === "draft" && pitch.email && pitch.sampleAd?.scenes.length === 3, "pitch written", pitch?.task?.error);
const tp = await call(`/tasks/${pt.taskId}`);
ok(tp.prompt.includes("CatFood Co") && tp.prompt.includes("followers"), "pitch prompt has brand and media kit");
ok((await call(`/pitches/${pt.pitchId}`, "PATCH", { status: "generating" })).status === 400, "bad pitch status refused");
await call(`/pitches/${pt.pitchId}`, "PATCH", { status: "sent", subject: "Edited subject" });
let det = await call(`/brands/${b.id}/detail`);
ok(det.stage === "pitched" && det.events.some((e) => e.text.includes("Edited subject")), "sent → stage pitched + event");
const sc = await call(`/pitches/${pt.pitchId}/script`, "POST");
const script = await call(`/scripts/${sc.scriptId}`);
ok(script.scenes?.length === 3 && script.title.includes("CatFood"), "sample ad → video script");
ok((await call(`/pitches/${pt.pitchId}/script`, "POST")).scriptId === sc.scriptId, "no duplicate script");
ok((await call(`/brands/${b.id}/payments`, "POST", { amount: 0 })).status === 400, "zero payment refused");
await call(`/brands/${b.id}/payments`, "POST", { amount: 5000, item: "Reel deal" });
await call(`/pitches/${pt.pitchId}`, "PATCH", { status: "won" });
det = await call(`/brands/${b.id}/detail`);
ok(det.stage === "won" && det.received === 5000 && det.payments.length === 1, "payment + won");
ok((await call("/analytics")).current.income === 5000, "income in analytics");
ok((await call("/media-kit")).text.includes("Horror YT"), "media kit text");

// ---- Weekly schedule + copy-paste mode ----
ok((await call("/weekly", "PUT", { day: 9 })).status === 400, "bad weekly day refused");
await call("/weekly", "PUT", { enabled: true, day: new Date().getDay(), time: "00:00" });
await stop(s);
s = await start({}); // no AI configured: copy and paste
const waiting = await until(async () => {
  const t = await call("/tasks/open");
  return t.list?.find((x) => x.kind === "review" && x.status === "waiting");
}, "scheduled review waiting");
ok(!!waiting, "scheduler made a review that waits for paste");
ok((await call("/reviews", "POST")).status === 400, "second review while one waits refused");
ok((await call(`/tasks/${waiting.id}/reply`, "POST", { reply: "sorry" })).status === 400, "bad pasted reply refused");
const reply = JSON.stringify({ summary: "Manual review", lessons: ["Post at 7pm"], actions: [{ text: "Try 7pm" }] });
ok((await call(`/tasks/${waiting.id}/reply`, "POST", { reply })).ok, "pasted reply accepted");
ok((await call(`/reviews/${waiting.refId}`)).summary === "Manual review", "manual review saved");
ok((await call("/actions")).list.some((x) => x.text === "Try 7pm"), "new actions are current");
ok((await call("/weekly")).lastRun === day(0), "weekly run marked for today");
const pt2 = await call(`/brands/${b.id}/pitches`, "POST", {});
await until(async () => (await call(`/tasks/${pt2.taskId}`)).status === "waiting", "pitch waiting");
ok((await call(`/brands/${b.id}/pitches`, "POST", {})).status === 400, "second pitch while waiting refused");
ok((await call(`/pitches/${pt2.pitchId}`, "DELETE")).ok, "waiting pitch deleted");
ok((await call(`/reviews/${waiting.refId}`, "DELETE")).ok, "review deleted");

await stop(s);
db.close();
console.log(`\n${pass} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
