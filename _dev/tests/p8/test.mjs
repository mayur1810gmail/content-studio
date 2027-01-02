// Phase 8 test: comments inbox, trends radar, channel voices + hook lab, personal manager,
// notifications, web push, phone pairing guard. Every outside service is a LOCAL fake on 127.0.0.1.
// No real feed, social account or push service is contacted; no key is real.
import "../auth-shim.mjs";
import { spawn, spawnSync } from "node:child_process";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const PORT = 3116;
const FAKE = 3115;
const API = `http://127.0.0.1:${PORT}/api`;
const F = `http://127.0.0.1:${FAKE}`;
let pass = 0,
  failures = 0;
const ok = (c, label, extra = "") => {
  c ? pass++ : failures++;
  console.log(`${c ? "PASS" : "FAIL"} ${label}${!c && extra ? " → " + extra : ""}`);
};
const call = async (path, method = "GET", body, headers = {}) => {
  const r = await fetch(API + path, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...(Array.isArray(j) ? { list: j } : j) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, label, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(200);
  }
  ok(false, "timeout: " + label);
};
const local = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("en-CA");
};
const b64u = (b) => Buffer.from(b).toString("base64url");

const W = join(HERE, "work");
rmSync(W, { recursive: true, force: true });
mkdirSync(W, { recursive: true });
cpSync(join(ROOT, "prompts"), join(W, "prompts"), { recursive: true });

// ---- Fake outside world ----
const iso = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600_000).toISOString();
const GOOGLE = `<?xml version="1.0"?><rss xmlns:ht="https://trends.google.com/trending/rss"><channel>
<item><title>Haunted Bhangarh fort video</title><link>https://example.com/bhangarh</link><pubDate>${new Date(Date.now() - 3600_000).toUTCString()}</pubDate><ht:approx_traffic>200,000+</ht:approx_traffic></item>
<item><title>Cricket final score</title><link>https://example.com/cricket</link><pubDate>${new Date().toUTCString()}</pubDate><ht:approx_traffic>2,000,000+</ht:approx_traffic></item>
<item><title><![CDATA[Cat café opens in Pune &amp; more]]></title><link>https://example.com/catcafe</link><ht:approx_traffic>20,000+</ht:approx_traffic></item>
</channel></rss>`;
const REDDIT = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>My grandmother's house had a room nobody opened</title><link href="https://www.reddit.com/r/nosleep/1"/><updated>${iso(5)}</updated></entry>
<entry><title>The well behind the school [Part 2]</title><link href="https://www.reddit.com/r/nosleep/2"/><updated>${iso(20)}</updated></entry>
</feed>`;
const YT = `<?xml version="1.0"?><feed xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
<entry><title>3 TRUE Horror Stories from Rajasthan</title><link rel="alternate" href="https://www.youtube.com/watch?v=a1"/><published>${iso(48)}</published><media:group><media:community><media:statistics views="200000"/></media:community></media:group></entry>
<entry><title>Bhootiya Highway | Real Story</title><link rel="alternate" href="https://www.youtube.com/watch?v=a2"/><published>${iso(240)}</published><media:group><media:community><media:statistics views="50000"/></media:community></media:group></entry>
</feed>`;
const seen = [];
const pushes = [];
const fake = createServer((req, res) => {
  const u = new URL(req.url, F);
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    seen.push({ method: req.method, path: u.pathname, query: u.search, ua: req.headers["user-agent"], body: body.toString() });
    const json = (j, code = 200) => (res.writeHead(code, { "Content-Type": "application/json" }), res.end(JSON.stringify(j)));
    const xml = (x) => (res.writeHead(200, { "Content-Type": "application/xml" }), res.end(x));
    const p = u.pathname;
    if (p === "/trending/rss") return xml(GOOGLE);
    if (p === "/r/nosleep/top/.rss") return xml(REDDIT);
    if (p === "/feeds/videos.xml") return xml(YT);
    if (p === "/redirect-private") return (res.writeHead(302, { Location: "https://10.1.2.3/feed" }), res.end());
    if (p.startsWith("/push/")) {
      pushes.push({ headers: req.headers, body });
      res.writeHead(201);
      return res.end();
    }
    if (p === "/v25.0/111") return json({ name: "Horror Page" });
    if (p === "/v25.0/222") return json({ username: "raat.ki.kahani" });
    if (p === "/v25.0/111_555/comments" && req.method === "GET")
      return json({ data: [{ id: "fbc1", message: "Bhai part 2 kab aayega?", from: { name: "Rohit" }, created_time: iso(2) }, { id: "fbc2", message: "We'd love a paid partnership, share your rate card", from: { name: "Spooky Snacks" }, created_time: iso(1) }] });
    if (p === "/v25.0/fbc1/comments" && req.method === "POST") return json({ id: "reply1" });
    res.writeHead(404);
    res.end("{}");
  });
});
await new Promise((r) => fake.listen(FAKE, "127.0.0.1", r));

const safeEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e))
    if (/^(AI_PROVIDER|ALLOW_|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|OPENAI|KLING|AZURE|SARVAM|TTS_|IMAGE_MONTHLY|GOOGLE|LINKEDIN|META|GRAPH|YOUTUBE|RUPLOAD|APP_SECRET|WORKFLOW|PUSH|LAN_|TRENDS|REDDIT|NOTIFY)/i.test(k)) delete e[k];
  return e;
};
const BASES = { TRENDS_GOOGLE_BASE: F, REDDIT_BASE: F, YOUTUBE_FEED_BASE: F, TRENDS_TEST_HOSTS: `127.0.0.1:${FAKE}`, NOTIFY_CHECK_MS: "400" };
function start(env) {
  const child = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
    cwd: W,
    env: { ...safeEnv(), PORT: String(PORT), AI_PROVIDER: "manual", ...BASES, ...env },
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  return new Promise((resolve, reject) => {
    const t = setInterval(() => log.includes("API on") && (clearInterval(t), resolve({ child, log: () => log })), 100);
    setTimeout(() => reject(new Error(log)), 60000);
  });
}
const stop = (s) => new Promise((r) => (s.child.on("exit", r), s.child.kill()));
const paste = async (taskId, reply) => call(`/tasks/${taskId}/reply`, "POST", { reply: "Sure:\n```json\n" + JSON.stringify(reply) + "\n```" });
const waitingTask = async (kind) =>
  until(() => db.prepare("SELECT * FROM ai_tasks WHERE kind = ? AND status = 'waiting' ORDER BY id DESC LIMIT 1").get(kind), `${kind} task waits`);

// ================= 1. Free mode: nothing sends, everything works by paste =================
let s = await start({});
ok(s.log().includes("version 9"), "migrates to version 9");
const db = new DatabaseSync(join(W, "data/studio.db"));

// ---- Guard ----
const hostStatus = (host) =>
  new Promise((res) => request({ host: "127.0.0.1", port: PORT, path: "/api/ideas", headers: { Host: host } }, (r) => (r.resume(), res(r.statusCode))).end());
ok((await hostStatus("evil.example")) === 403 && (await hostStatus("rebind.attacker.test:3116")) === 403, "foreign Host header refused (DNS-rebinding guard)");
ok([200, 401].includes(await hostStatus("localhost:5173")), "localhost Host (Vite proxy) allowed (401 = past the guard, asks to sign in)");
let raw = await fetch(`${API}/ideas`);
ok(!raw.headers.get("x-powered-by"), "no x-powered-by header");

// ---- D. Voices ----
let r = await call("/voices", "POST", { name: "" });
ok(r.status === 400, "voice needs a name");
const horror = await call("/voices", "POST", { name: "Raat Ki Kahani", niche: "horror stories", language: "Hinglish", tone: "slow, whispery, suspense", dos: "open with a sound", donts: "gore, real victims' names", keywords: "ghost, haunted, bhoot, well, horror" });
const cats = await call("/voices", "POST", { name: "Mishti Diaries", niche: "pet cat", language: "English", tone: "cosy, funny", keywords: "cat, mishti, billi, kitten" });
ok(horror.id && cats.id && horror.learned.rules.length === 0, "two voices saved");
r = await call("/ideas", "POST", { text: "The haunted well behind my nani's house" });
const horrorIdea = r.id;
ok(db.prepare("SELECT voiceId FROM ideas WHERE id = ?").get(horrorIdea).voiceId === horror.id, "idea picks the horror voice by keywords");
r = await call("/ideas", "POST", { text: "Mishti learns to open the fridge" });
ok(db.prepare("SELECT voiceId FROM ideas WHERE id = ?").get(r.id).voiceId === cats.id, "cat idea picks the cat voice");
r = await call("/ideas/bulk", "POST", { text: "Ghost in the lift\nMy cat hates Mondays" });
const bulk = db.prepare("SELECT text, voiceId FROM ideas ORDER BY id DESC LIMIT 2").all();
ok(bulk.find((b) => b.text.startsWith("Ghost")).voiceId === horror.id && bulk.find((b) => b.text.startsWith("My cat")).voiceId === cats.id, "bulk ideas get voices too");
r = await call(`/ideas/${horrorIdea}`, "PATCH", { voiceId: cats.id });
ok(db.prepare("SELECT voiceId FROM ideas WHERE id = ?").get(horrorIdea).voiceId === cats.id, "voice can be changed on an idea");
await call(`/ideas/${horrorIdea}`, "PATCH", { voiceId: horror.id });

// Voice goes into writing prompts.
r = await call("/repurpose", "POST", { source: { kind: "text", text: "A ghost story about the old haunted well", title: "Well" }, targets: ["short"] });
let task = await waitingTask("repurpose");
ok(task.prompt.includes("Channel voice: Raat Ki Kahani") && task.prompt.includes("Never: gore"), "repurpose prompt carries the channel voice");

// Learning: approved vs rejected drafts.
const addDraft = (ideaId, status, title, views) => {
  const id = Number(db.prepare("INSERT INTO drafts (ideaId, platform, title, body, status) VALUES (?, 'YouTube Short', ?, 'body text', ?)").run(ideaId, title, status).lastInsertRowid);
  if (views != null) db.prepare("INSERT INTO metrics (draftId, views) VALUES (?, ?)").run(id, views);
  return id;
};
addDraft(horrorIdea, "approved", "Kuan jo bolta tha", null);
const postedDraft = addDraft(horrorIdea, "posted", "Raat 3 baje ki awaaz", 9000);
addDraft(horrorIdea, "rejected", "TOP 10 SCARIEST WELLS!!!", null);
let voices = await call("/voices");
let hv = voices.list.find((v) => v.id === horror.id);
ok(hv.stats.approved === 2 && hv.stats.rejected === 1 && hv.stats.posted === 1, "voice stats count approved / rejected / posted");
r = await call(`/voices/${horror.id}/learn-prompt`);
ok(r.prompt.includes("Raat 3 baje ki awaaz (9000 views)") && r.prompt.includes("TOP 10 SCARIEST"), "learn prompt shows wins, rejects and views");
r = await call(`/voices/${horror.id}/learn`, "POST", {});
task = await waitingTask("voice-learn");
r = await paste(task.id, { nope: 1 });
ok(db.prepare("SELECT status FROM ai_tasks WHERE id = ?").get(task.id).status !== "done", "empty learn reply refused");
r = await paste(task.id, { rules: ["Open with a sound, not a date", "Hinglish, short lines"], hooks: ["Raat 3 baje..."], avoid: ["ALL CAPS listicles"] });
hv = (await call("/voices")).list.find((v) => v.id === horror.id);
ok(hv.learned.rules.length === 2 && hv.learned.avoid[0] === "ALL CAPS listicles" && hv.learnedAt, "voice learned rules from results");
await call("/ideas", "POST", { text: "Another haunted story" });
const newest = db.prepare("SELECT id FROM ideas ORDER BY id DESC LIMIT 1").get().id;
r = await call(`/ideas/${newest}/prompt`);
ok(r.prompt.includes("Open with a sound") && r.prompt.includes("Channel voice: Raat Ki Kahani"), "drafts prompt uses the voice and learned rules");

// Hook lab
r = await call("/hooks", "POST", { topic: "" });
ok(r.status === 400, "hook test needs a topic");
let hook = await call("/hooks", "POST", { ideaId: horrorIdea, count: 3 });
ok(hook.id && hook.voiceId === horror.id && hook.topic.includes("haunted well"), "hook test from an idea uses its voice");
task = await waitingTask("hooks");
ok(task.prompt.includes("Write 3") && task.prompt.includes("Channel voice: Raat Ki Kahani"), "hooks prompt has count and voice");
r = await paste(task.id, [{ text: "only one" }]);
ok(db.prepare("SELECT status FROM ai_tasks WHERE id = ?").get(task.id).status !== "done", "needs at least 2 variants");
await paste(task.id, [
  { text: "Is kuan mein kaun rehta hai?", thumb: "MAT JHAANKO", why: "question", score: 8 },
  { text: "The well that whispers at 3 AM", thumb: "3 AM", why: "time", score: 7 },
  { text: "Nani ne kaha tha... mat jaana", thumb: "MAT JAANA", why: "warning", score: 9 },
]);
hook = await call(`/hooks/${hook.id}`);
ok(hook.status === "running" && hook.variants.length === 3 && hook.variants[2].thumb === "MAT JAANA", "variants saved");
hook.variants[0].ctr = 4.2;
hook.variants[1].ctr = 7.9;
hook.variants[1].views = 1200;
r = await call(`/hooks/${hook.id}`, "PUT", { variants: hook.variants });
hook = await call(`/hooks/${hook.id}`);
ok(hook.suggested === 1, "winner suggested from CTR");
r = await call(`/hooks/${hook.id}`, "PUT", { winner: 7 });
ok(r.status === 400, "winner must be one of the variants");
r = await call(`/hooks/${hook.id}`, "PUT", { winner: 1 });
ok(r.status === "done" && r.winner === 1, "winner picked");
hv = (await call("/voices")).list.find((v) => v.id === horror.id);
ok(hv.learned.hooks[0] === "The well that whispers at 3 AM", "winning hook goes into the voice");

// ---- B. Inbox ----
r = await call("/inbox/import", "POST", { platform: "instagram", text: "" });
ok(r.status === 400, "empty paste refused");
r = await call("/inbox/import", "POST", {
  platform: "instagram",
  draftId: postedDraft,
  text: "Priya: Part 2 kab aayega??\n@ghostfan: This gave me chills 😱\nHi! We are a brand, would love a collab. Share your business email\nfree followers at www.spam.example",
});
ok(r.added === 4, "4 comments pasted", JSON.stringify(r));
r = await call("/inbox/import", "POST", { platform: "instagram", draftId: postedDraft, text: "Priya: Part 2 kab aayega??" });
ok(r.added === 0, "same comment not added twice");
let inbox = await call("/inbox");
const byText = (t) => inbox.comments.find((c) => c.text.includes(t));
ok(byText("collab").flag === "brand" && byText("kab aayega").flag === "question" && byText("spam").flag === "spam", "free first guess flags brand, question, spam");
ok(inbox.comments[0].flag === "brand" && inbox.counts.brand === 1 && byText("chills").author === "ghostfan" && byText("chills").post === "Raat 3 baje ki awaaz", "brand deals first; author and post shown");
ok(inbox.sending === false, "sending is off in free mode");
const notes1 = await call("/notifications");
ok(notes1.items.some((n) => n.kind === "brand"), "brand comment makes a notification");
r = await call("/inbox/suggest", "POST", {});
ok(r.taskId && r.count === 4, "reply suggestions asked for all new comments");
task = await waitingTask("replies");
ok(task.prompt.includes("Channel voice: Raat Ki Kahani") && task.prompt.includes(`id ${byText("chills").id}`), "replies prompt has voice and comment ids");
const cQ = byText("kab aayega"),
  cC = byText("chills"),
  cB = byText("collab"),
  cS = byText("spam");
r = await paste(task.id, [{ id: 99999, reply: "x" }]);
ok(db.prepare("SELECT status FROM ai_tasks WHERE id = ?").get(task.id).status !== "done", "reply with unknown ids only is refused");
await paste(task.id, [
  { id: cQ.id, reply: "Agle Friday! 🔥", flag: "question" },
  { id: cC.id, reply: "Thank you! Lights on tonight 😄", flag: "praise" },
  { id: cB.id, reply: "Thanks! Please email us.", flag: "brand" },
  { id: cS.id, reply: "", flag: "spam" },
]);
inbox = await call("/inbox");
ok(inbox.comments.find((c) => c.id === cQ.id).replyState === "suggested" && inbox.comments.find((c) => c.id === cS.id).replyState === "none", "suggestions saved; spam gets none");
r = await call(`/inbox/${cQ.id}/send`, "POST", { confirm: true });
ok(r.status === 400 && /Approve/.test(r.error), "suggested reply must be approved before sending");
r = await call(`/inbox/${cQ.id}`, "PATCH", { approve: true });
ok(r.replyState === "approved", "reply approved");
r = await call(`/inbox/${cQ.id}/send`, "POST", { confirm: true });
ok(r.status === 400 && /pasted in/.test(r.error), "pasted comment: copy and post yourself");
r = await call(`/inbox/${cQ.id}`, "PATCH", { markSent: true });
ok(r.replyState === "sent" && r.status === "replied", "marked sent by hand");
r = await call(`/inbox/${cC.id}`, "PATCH", { reply: "Edited reply" });
ok(r.reply === "Edited reply" && r.replyState === "approved", "editing a reply approves it");
r = await call(`/inbox/${cS.id}`, "PATCH", { status: "ignored" });
ok(r.status === "ignored", "spam ignored");
r = await call(`/inbox/${cB.id}/brand`, "POST", {});
ok(r.brandId, "brand comment turned into a lead");
const lead = db.prepare("SELECT * FROM brands WHERE id = ?").get(r.brandId);
const ev = db.prepare("SELECT * FROM brand_events WHERE brandId = ?").all(r.brandId);
ok(lead.stage === "lead" && ev.length === 1 && ev[0].text.includes("collab"), "lead has stage and the comment on its timeline");
r = await call(`/inbox/${cB.id}/brand`, "POST", {});
ok(r.brandId === lead.id && db.prepare("SELECT COUNT(*) AS n FROM brands").get().n === 1, "no duplicate lead");
r = await call("/inbox/sync", "POST", {});
ok(r.status === 400 && /No published posts/.test(r.error), "fetch needs published posts");
inbox = await call("/inbox?status=new");
ok(inbox.comments.every((c) => c.status === "new"), "inbox filter by status");

// ---- C. Trends ----
r = await call("/trends/sources/starter", "POST", {});
ok(r.list.length === 4 && r.list.some((x) => x.kind === "google-trends"), "starter sources added");
ok(!seen.length, "adding sources fetches nothing");
r = await call("/trends/sources", "POST", { kind: "rss", value: "http://example.com/feed" });
ok(r.status === 400 && /https/.test(r.error), "custom feed must be https");
r = await call("/trends/sources", "POST", { kind: "youtube-channel", value: "not a channel" });
ok(r.status === 400, "channel id checked");
const comp = await call("/trends/sources", "POST", { kind: "youtube-channel", name: "Rival Horror", value: "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv", niche: "horror" });
ok(comp.value === "UCabcdefghijklmnopqrstuv", "channel id pulled from a channel link");
const priv = await call("/trends/sources", "POST", { kind: "rss", name: "LAN", value: "https://10.0.0.5/feed.xml" });
r = await call(`/trends/sources/${priv.id}/fetch`, "POST");
ok(r.status === 400 && /private/.test(r.error), "feed on a private address refused");
const priv2 = await call("/trends/sources", "POST", { kind: "rss", name: "Loop", value: "https://127.0.0.1/feed.xml" });
r = await call(`/trends/sources/${priv2.id}/fetch`, "POST");
ok(r.status === 400 && /private/.test(r.error), "feed on loopback refused");
const redir = await call("/trends/sources", "POST", { kind: "rss", name: "Redir", value: `${F}/redirect-private` });
r = await call(`/trends/sources/${redir.id}/fetch`, "POST");
ok(r.status === 400 && /private/.test(r.error), "redirect to a private address refused");
await call(`/trends/sources/${priv.id}`, "DELETE");
await call(`/trends/sources/${priv2.id}`, "DELETE");
await call(`/trends/sources/${redir.id}`, "DELETE");
r = await call("/trends/fetch", "POST");
ok(r.sources >= 3 && r.added >= 7, "fetched Google, Reddit and YouTube feeds", JSON.stringify(r));
ok(seen.filter((x) => x.path !== "/redirect-private").every((x) => x.ua === "content-studio/1.0 (personal feed reader)"), "generic User-Agent only");
ok(seen.some((x) => x.path === "/trending/rss" && x.query === "?geo=IN"), "Google Trends asked for India");
let tr = await call("/trends");
const t = (s) => tr.trends.find((x) => x.title.includes(s));
ok(t("Bhangarh").niche === "horror" && t("Cat café").niche === "cats" && t("Cat café").title.includes("&"), "niche detected; entities decoded");
ok(t("Bhangarh").score > t("Cricket").score, "on-niche trend scores above a bigger off-niche one");
ok(t("grandmother").niche === "horror", "horror subreddit counts as horror");
ok(t("Rajasthan").perDay > 50000 && t("Rajasthan").perDay > t("Bhootiya").perDay, "competitor views per day");
tr = await call("/trends?mine=1");
ok(!tr.trends.some((x) => x.title.includes("Cricket")), "'my niches' hides off-niche trends");
const compList = await call("/trends/competitors");
ok(compList.list[0].videos[0].title.includes("Rajasthan") && compList.list[0].avgPerDay > 0, "competitor: what's working");
r = await call("/trends/fetch", "POST");
ok(r.added === 0, "fetching again adds no duplicates");
tr = await call("/trends");
r = await call(`/trends/${t("Bhangarh").id}`, "PATCH", { status: "saved" });
const trendIdea = db.prepare("SELECT * FROM ideas WHERE id = ?").get(r.ideaId);
ok(trendIdea && trendIdea.source === "trend" && trendIdea.voiceId === horror.id, "trend saved as an idea with the right voice");
r = await call(`/trends/${t("Cricket").id}`, "PATCH", { status: "dismissed" });
tr = await call("/trends");
ok(!tr.trends.some((x) => x.title.includes("Cricket")), "dismissed trend hidden");
r = await call("/trends/brief", "POST", {});
ok(r.taskId, "trend brief asked");
task = await waitingTask("trend-brief");
ok(task.prompt.includes("Raat Ki Kahani") && task.prompt.includes("Rajasthan"), "brief prompt lists channels and trends");
const ideasBefore = db.prepare("SELECT COUNT(*) AS n FROM ideas").get().n;
await paste(task.id, { summary: "Real-place horror is hot.", ideas: [{ text: "The fort where the lights go out", why: "Bhangarh trend", channel: "Raat Ki Kahani" }, { text: "Mishti visits a cat café", why: "Cat café trend", channel: "Mishti Diaries" }] });
ok(db.prepare("SELECT COUNT(*) AS n FROM ideas").get().n === ideasBefore + 2, "brief ideas land in the Ideas inbox");
ok(db.prepare("SELECT voiceId FROM ideas WHERE text LIKE 'Mishti visits%'").get().voiceId === cats.id, "brief idea gets the cat voice");
tr = await call("/trends");
ok(tr.briefs[0].summary === "Real-place horror is hot." && tr.settings.enabled === false, "brief saved; daily fetch off by default");
r = await call("/trends/settings", "PUT", { enabled: true, time: "25:99" });
ok(r.enabled === true && r.time === "08:00", "daily fetch toggled, bad time ignored");
await call("/trends/settings", "PUT", { enabled: false });

// ---- E. Personal ----
r = await call("/personal/tasks", "POST", { title: "" });
ok(r.status === 400, "task needs a title");
const today = local();
const rent = await call("/personal/tasks", "POST", { title: "Pay rent", due: today, repeat: "monthly", priority: 2 });
const call1 = await call("/personal/tasks", "POST", { title: "Call mom", time: "00:00" });
ok(call1.due === today && call1.time === "00:00", "time without a date means today");
const old = await call("/personal/tasks", "POST", { title: "Renew passport", due: local(-3) });
r = await call("/personal/tasks", "POST", { title: "x", due: "31-01-2027" });
ok(r.status === 400, "bad date refused");
r = await call(`/personal/tasks/${rent.id}/done`, "POST", {});
const nextMonth = (() => {
  const d = new Date(`${today}T12:00:00`);
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(day, last), 12).toLocaleDateString("en-CA");
})();
ok(r.done === false && r.due === nextMonth && r.doneAt, "monthly task moves to next month when done", `${r.due} vs ${nextMonth}`);
r = await call(`/personal/tasks/${old.id}/done`, "POST", {});
ok(r.done === true, "one-off task ticked");
r = await call(`/personal/tasks/${old.id}/done`, "POST", { done: false });
ok(r.done === false, "un-ticked");
r = await call("/personal/tasks?view=today");
ok(r.list.some((x) => x.id === old.id) && r.list.some((x) => x.id === call1.id) && !r.list.some((x) => x.id === rent.id), "today view: due and overdue");
const gym = await call("/personal/habits", "POST", { name: "Gym", perWeek: 4 });
await call(`/personal/habits/${gym.id}/log`, "POST", { date: local(-2) });
await call(`/personal/habits/${gym.id}/log`, "POST", { date: local(-1) });
r = await call(`/personal/habits/${gym.id}/log`, "POST", {});
ok(r.streak === 3 && r.doneToday && r.week.length === 3, "habit streak counts days in a row");
r = await call(`/personal/habits/${gym.id}/log`, "POST", { date: local(1) });
ok(r.status === 400, "can't tick the future");
r = await call(`/personal/habits/${gym.id}/log`, "POST", { done: false });
ok(r.streak === 2 && !r.doneToday, "untick today keeps yesterday's streak");
const note = await call("/personal/notes", "POST", { title: "Story ideas", body: "lift at 2am", pinned: true });
r = await call("/personal/notes?q=lift");
ok(r.list.length === 1 && r.list[0].id === note.id && r.list[0].pinned, "note saved and found");
r = await call("/personal/bills", "POST", { name: "Internet", amount: 999, dueDay: 40 });
ok(r.status === 400, "due day 1-31");
const dom = new Date().getDate();
const bill = await call("/personal/bills", "POST", { name: "Electricity", amount: 1450, dueDay: dom, category: "bills" });
ok(bill.paid === false && bill.nextDue === today, "bill due today");
r = await call(`/personal/bills/${bill.id}/pay`, "POST", {});
ok(r.paid === true && r.nextDue > today, "bill paid, next due next month");
let money = await call("/personal/money");
ok(money.items.some((e) => e.note === "Paid: Electricity" && e.amount === 1450), "paying a bill logs the expense");
await call("/personal/money", "POST", { amount: 250, category: "Food", note: "chai + samosa" });
await call("/personal/money", "POST", { amount: 5000, kind: "income", category: "brand" });
r = await call("/personal/money", "POST", { amount: -3 });
ok(r.status === 400, "amount must be positive");
money = await call("/personal/money");
ok(money.spent === 1700 && money.earned === 5000 && money.categories[0].category === "bills", "money summary by category");
await call(`/personal/bills/${bill.id}/pay`, "POST", { paid: false });
let day = await call("/personal/day");
ok(day.tasks.some((x) => x.title === "Call mom") && day.overdue.some((x) => x.title === "Renew passport") && day.bills.some((b) => b.name === "Electricity"), "My day merges tasks, overdue and bills");
ok(day.content.some((c) => c.page === "inbox") && day.content.some((c) => c.page === "review" || c.page === "ideas"), "My day shows content work too");

// Reminders → notifications
const rem = await until(async () => {
  const n = await call("/notifications");
  return n.items.some((x) => x.title === "Reminder: Call mom") && n.items.some((x) => x.kind === "bill") && n;
}, "reminder + bill notifications");
ok(rem, "task reminder and bill-due notifications appear");
await sleep(1000);
const nAll = (await call("/notifications")).items;
ok(nAll.filter((x) => x.title === "Reminder: Call mom").length === 1, "each reminder notifies once");
ok(nAll.some((x) => x.kind === "paste"), "waiting AI reply notifies");
r = await call("/notifications/read", "POST", { id: nAll[0].id });
ok(r.unread === nAll.filter((x) => !x.read).length - 1, "mark one read");
r = await call("/notifications/read", "POST", {});
ok(r.unread === 0, "mark all read");

// Assistant personal tools
let chat = await call("/chat", "POST", { text: "remind me to pay rent on the 5th every month and log gym" });
task = await waitingTask("chat");
ok(task.prompt.includes("Personal today:") && task.prompt.includes("add_bill") && task.prompt.includes("Call mom"), "assistant sees personal day and tools");
await paste(task.id, {
  reply: "Done below 👇",
  actions: [
    { tool: "add_bill", args: { name: "Rent", amount: 15000, dueDay: 5 }, label: "Add rent bill" },
    { tool: "log_habit", args: { name: "gym" }, label: "Tick gym" },
    { tool: "add_task", args: { title: "Buy cat food", due: local(1), time: "18:00" }, label: "Add task" },
    { tool: "add_expense", args: { amount: 120, category: "food" }, label: "Log spend" },
  ],
});
chat = await call("/chat");
let m = chat.list[chat.list.length - 1];
m = await call(`/chat/${m.id}/actions`, "POST", {});
ok(m.actions.every((a) => a.state === "done"), "assistant actions ran", JSON.stringify(m.actions?.map((a) => a.result)));
ok(m.actions[1].result.includes("Gym") && db.prepare("SELECT COUNT(*) AS n FROM habits").get().n === 1, "log_habit found the existing habit");
ok(db.prepare("SELECT * FROM bills WHERE name = 'Rent'").get().dueDay === 5 && db.prepare("SELECT time FROM tasks WHERE title = 'Buy cat food'").get().time === "18:00", "bill and task saved");

// ---- F. Push + phone (off) ----
const phone = await call("/phone");
ok(phone.lan.enabled === false && /LAN_ACCESS/.test(phone.lan.reason) && phone.push.publicKey.length > 80, "phone access off by default; push key made locally");
r = await call("/phone/pair", "POST");
ok(r.status === 400 && /LAN_ACCESS/.test(r.error), "pairing refused while phone access is off");
r = await call("/phone/push/subscribe", "POST", { endpoint: "https://evil.example/push", keys: { p256dh: "x", auth: "y" } });
ok(r.status === 400 && /push service/.test(r.error), "push only to browser push services");
r = await call("/phone/push/subscribe", "POST", { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "short", auth: "y" } });
ok(r.status === 400, "push keys checked");
r = await call("/phone/push/test", "POST");
ok(r.push === false && pushes.length === 0, "no push leaves while ALLOW_PUSH is off");
await stop(s);

// ================= 2. Opt-in: push + sending replies (to fakes only) =================
s = await start({ ALLOW_PUSH: "yes", PUSH_TEST_ENDPOINT_PREFIX: `${F}/push/`, PUSH_CONTACT: "mailto:test@example.invalid", ALLOW_PUBLISHING: "yes", GRAPH_API_BASE: F, APP_SECRET: "test-secret-abcdefghijklmnopqrstuvwxyz" });
const ua = createECDH("prime256v1");
const uaPub = ua.generateKeys();
const authSecret = randomBytes(16);
r = await call("/phone/push/subscribe", "POST", { endpoint: `${F}/push/dev1`, keys: { p256dh: b64u(uaPub), auth: b64u(authSecret) } });
ok(r.ok && r.allowed, "push subscription saved");
r = await call("/phone/push/test", "POST");
await until(() => pushes.length, "push arrives");
const pmsg = pushes[0];
ok(pmsg.headers["content-encoding"] === "aes128gcm" && pmsg.headers.ttl === "86400", "aes128gcm push with TTL");
// Decrypt like the browser would (RFC 8291).
const body = pmsg.body;
const salt = body.subarray(0, 16);
const idlen = body[20];
const asPub = body.subarray(21, 21 + idlen);
const ct = body.subarray(21 + idlen);
const shared = ua.computeSecret(asPub);
const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), uaPub, asPub]), 32));
const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
const dec = createDecipheriv("aes-128-gcm", cek, nonce);
dec.setAuthTag(ct.subarray(ct.length - 16));
const plain = Buffer.concat([dec.update(ct.subarray(0, ct.length - 16)), dec.final()]);
ok(plain[plain.length - 1] === 2, "padding delimiter present");
const payload = JSON.parse(plain.subarray(0, plain.length - 1).toString());
ok(payload.title === "Test notification" && payload.link === "#personal", "push payload decrypts in the 'browser'");
// VAPID signature checks out with the public key the app shows.
const auth = pmsg.headers.authorization;
const [, jwt, key] = auth.match(/^vapid t=([^,]+), k=(.+)$/);
const [h64, c64, s64] = jwt.split(".");
const claims = JSON.parse(Buffer.from(c64, "base64url").toString());
const pubRaw = Buffer.from(key, "base64url");
const pubKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64u(pubRaw.subarray(1, 33)), y: b64u(pubRaw.subarray(33)) }, format: "jwk" });
ok(verify("sha256", Buffer.from(`${h64}.${c64}`), { key: pubKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s64, "base64url")), "VAPID JWT signature valid");
ok(claims.aud === F && claims.sub === "mailto:test@example.invalid" && claims.exp > Date.now() / 1000, "VAPID claims: audience, contact from PUSH_CONTACT, expiry");
ok(key === (await call("/phone")).push.publicKey, "same key as shown in the app");

// Fetch comments from a connected (fake) Facebook page, reply through the (fake) API.
r = await call("/connect/meta", "POST", { pageId: "111", token: "EAAGoodPageToken-1234567890" });
ok(r.status === 200 || r.ok || r.name, "fake Meta page connected", JSON.stringify(r));
db.prepare("INSERT INTO publications (draftId, target, status, remoteId) VALUES (?, 'facebook', 'published', '111_555')").run(postedDraft);
r = await call("/inbox/sync", "POST");
ok(r.added === 2 && !r.errors.length, "comments fetched from the connected page", JSON.stringify(r));
r = await call("/inbox/sync", "POST");
ok(r.added === 0, "fetching again adds no duplicates");
inbox = await call("/inbox?platform=facebook");
const fb1 = inbox.comments.find((c) => c.externalId === "fbc1");
ok(fb1.author === "Rohit" && inbox.comments.find((c) => c.externalId === "fbc2").flag === "brand", "fetched comments flagged");
await call(`/inbox/${fb1.id}`, "PATCH", { reply: "Next Friday, Rohit!" });
r = await call(`/inbox/${fb1.id}/send`, "POST", {});
ok(r.status === 400 && /Confirm/.test(r.error), "sending needs a confirm");
r = await call(`/inbox/${fb1.id}/send`, "POST", { confirm: true });
ok(r.replyState === "sent", "reply sent through the (fake) API", JSON.stringify(r));
const sent = seen.find((x) => x.path === "/v25.0/fbc1/comments" && x.method === "POST");
ok(sent && new URLSearchParams(sent.body).get("message") === "Next Friday, Rohit!", "the approved text was sent");
r = await call(`/inbox/${fb1.id}/send`, "POST", { confirm: true });
ok(r.status === 409, "never sent twice");
await stop(s);

// ================= 3. Phone guard (unit, no network listening on Wi-Fi) =================
const unit = spawnSync(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(HERE, "lan-unit.ts")], {
  cwd: W,
  env: { ...safeEnv(), LAN_ACCESS: "yes" },
  encoding: "utf8",
});
for (const line of (unit.stdout || "").trim().split("\n").filter(Boolean)) {
  const [state, ...label] = line.split(" ");
  ok(state === "PASS", label.join(" "));
}
if (unit.status !== 0) ok(false, "lan unit script", unit.stderr.slice(0, 800));

fake.close();
console.log(`\n${pass} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
