// Phase 7 screenshots (from the Phase 6 script): built client + a throwaway API (copy of the p4 test data), headless Edge via CDP.
// Local only: no real accounts, no AI, no paid services. Publishing stays locked (shows the banner).
import { spawn } from "node:child_process";
import { cpSync, createReadStream, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const BUILD = join(ROOT, "_dev/build");
const WORK = join(HERE, "shots-work");
const API_PORT = 3101, WEB_PORT = 3102, CDP_PORT = 9337;
const OUT = join(HERE, "shots");
const ONLY = process.argv[2]; // optional: one page name

rmSync(WORK, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(HERE, "../p4/data"), join(WORK, "data"), { recursive: true });
cpSync(join(HERE, "../p4/prompts"), join(WORK, "prompts"), { recursive: true });

const env = { ...process.env };
for (const k of Object.keys(env))
  if (/^(AI_PROVIDER|ALLOW_|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|OPENAI|KLING|GOOGLE_|LINKEDIN_|META_|AZURE|SARVAM|TTS_|WORKFLOW|APP_SECRET)/i.test(k)) delete env[k];
const api = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
  cwd: WORK,
  env: { ...env, PORT: String(API_PORT) },
});
let log = "";
api.stdout.on("data", (d) => (log += d));
api.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 300 && !log.includes("API on"); i++) await new Promise((r) => setTimeout(r, 100));
if (!log.includes("API on")) throw new Error("API did not start:\n" + log);

// Seed Phase 7 data: cast, posts, repurposes, workflows + runs, chat.
const db = new DatabaseSync(join(WORK, "data/studio.db"));
mkdirSync(join(WORK, "data/assets"), { recursive: true });
const img = (src, name) => {
  cpSync(join(HERE, "../p3", src), join(WORK, "data/assets", src));
  return Number(db.prepare("INSERT INTO assets (file, kind, name, mime, licence, source) VALUES (?, 'image', ?, 'image/png', 'own', 'uploaded')").run(src, name).lastInsertRowid);
};
const i1 = img("img1.png", "Mishti front"), i2 = img("frame_en.png", "Slide art"), i3 = img("frame_hi.png", "Slide art 2");
db.prepare("INSERT INTO characters (name, kind, description, refs, refUrl, notes) VALUES (?,?,?,?,?,?)").run("Mishti", "character", "a small ginger tabby cat with white paws, green eyes and a red collar with a gold bell", JSON.stringify([i1, i2]), null, "always the red collar");
db.prepare("INSERT INTO characters (name, kind, description, refs) VALUES (?,?,?,?)").run("Old haveli", "product", "a crumbling 200-year-old Rajasthani haveli with blue doors and a dry stepwell", "[]");
const shotP = (s) => ({ subject: s, action: "", setting: "", camera: "", lighting: "", mood: "", motion: "", negative: "" });
const slide = (heading, text, image) => ({ heading, text, shot: shotP(heading), image, imageState: "todo", rendered: null });
const ideaId = Number(db.prepare("INSERT INTO ideas (text, language, status) VALUES ('5 signs your cat loves you', 'Hinglish', 'in-progress')").run().lastInsertRowid);
db.prepare("INSERT INTO post_projects (title, brief, tools, characterId, plan, slides, ideaId) VALUES (?,?,?,?,?,?,?)").run(
  "5 signs your cat secretly loves you",
  JSON.stringify({ topic: "5 signs your cat loves you", kind: "carousel", slides: 4, platforms: ["Instagram Carousel", "LinkedIn", "X Thread"], language: "Hinglish", tone: "cosy", audience: "cat owners", cta: "Follow for daily cat facts", format: "4:5" }),
  JSON.stringify({ text: "chatgpt", image: "chatgpt-images", video: "kling", voice: "windows", music: "library" }),
  1,
  JSON.stringify({ hook: "5 signs your cat secretly loves you", captions: { "Instagram Carousel": "Does your cat do #3? 🐾 Tag a cat parent!", LinkedIn: "What my cat taught me about trust.", "X Thread": "Thread 🧵" }, hashtags: ["cats", "catsofinstagram", "catlove"], thread: ["1/ Cats show love quietly.", "2/ Slow blinks are cat kisses.", "3/ Follow for more."], altText: "A ginger cat by a sunny window" }),
  JSON.stringify([slide("5 signs your cat loves you", "Number 3 will melt you", i2), slide("Slow blinks", "A cat kiss. Blink back!", i3), slide("Head bumps", "You're family now", null), slide("Follow for more", "Daily cat facts 🐾", null)]),
  ideaId,
);
const postWait = Number(db.prepare("INSERT INTO post_projects (title, brief, tools, ideaId) VALUES (?,?,?,?)").run("Haunted well thread", JSON.stringify({ topic: "The haunted well in my village", kind: "thread", slides: 1, platforms: ["X Thread", "LinkedIn"], language: "English", tone: "", audience: "", cta: "", format: "4:5" }), JSON.stringify({ text: "gemini", image: "midjourney" }), ideaId).lastInsertRowid);
db.prepare("INSERT INTO ai_tasks (kind, refId, status, prompt, provider) VALUES ('post-plan', ?, 'waiting', 'Plan the post…', 'manual')").run(postWait);
db.prepare("INSERT INTO repurposes (source, targets, language, result, ideaId) VALUES (?,?,?,?,?)").run(
  JSON.stringify({ kind: "text", title: "The haunted well – full video", text: "0:00 Welcome…" }),
  JSON.stringify(["short", "linkedin", "xthread"]),
  "Hinglish",
  JSON.stringify({ items: [{ target: "short", platform: "YouTube Short", title: "Well short", body: "[dark village, lantern] Gaon ke us kuein ke paas koi nahi jaata…\n[close-up of the well] Bees saal pehle ek ladka gaya tha." }, { target: "linkedin", platform: "LinkedIn", title: "Fear vs facts", body: "Fear spreads faster than facts. A story from my village…" }, { target: "xthread", platform: "X Thread", title: "Thread", body: "1/ Nobody goes near the well after dark.\n---\n2/ Except one boy." }], clips: [{ start: "0:05", end: "0:32", title: "The well at night", why: "Strong hook in the first second" }, { start: "2:10", end: "2:50", title: "The twist", why: "Surprise ending, works alone" }] }),
  ideaId,
);
const wf1 = Number(db.prepare("INSERT INTO workflows (name, enabled, trigger, steps, lastRun) VALUES (?,?,?,?,datetime('now','-1 hour'))").run("Daily post from my best idea", 1, JSON.stringify({ type: "daily", time: "09:00" }), JSON.stringify([{ type: "pick-idea", options: {} }, { type: "write-drafts", options: {} }, { type: "schedule", options: {} }, { type: "note", options: { text: "Drafts ready: approve them in Publish." } }])).lastInsertRowid);
db.prepare("INSERT INTO workflows (name, enabled, trigger, steps) VALUES (?,?,?,?)").run("Weekly carousel + repurpose", 0, JSON.stringify({ type: "weekly", day: 1, time: "10:00" }), JSON.stringify([{ type: "pick-idea", options: {} }, { type: "make-post", options: { kind: "carousel", slides: 6 } }, { type: "repurpose", options: { targets: "linkedin,xthread,short" } }, { type: "schedule", options: {} }]));
const t = (m) => new Date(Date.now() - m * 60000).toISOString().slice(0, 19).replace("T", " ");
db.prepare("INSERT INTO workflow_runs (workflowId, status, step, ctx, log, source, finished) VALUES (?,?,?,?,?,?,?)").run(wf1, "done", 4, "{}", JSON.stringify([{ at: t(62), text: "Started (daily): Daily post from my best idea" }, { at: t(62), text: "Step 1: Picked idea: The cat that saw it first" }, { at: t(61), text: "Step 2: Writing drafts for every platform…" }, { at: t(58), text: "Step 2 done." }, { at: t(58), text: "Step 3: Scheduled 4 draft(s). Approve them before they can be posted." }, { at: t(58), text: "Step 4: Note: Drafts ready: approve them in Publish." }, { at: t(58), text: "Finished." }]), "daily", t(58));
db.prepare("INSERT INTO workflow_runs (workflowId, status, step, ctx, log, source, waitKind, waitId) VALUES (?,?,?,?,?,?,?,?)").run(wf1, "waiting", 1, "{}", JSON.stringify([{ at: t(3), text: "Started (manual): Daily post from my best idea" }, { at: t(3), text: "Step 1: Picked idea: Haveli at midnight" }, { at: t(2), text: "Step 2: Writing drafts for every platform…" }]), "manual", "task", 1);
db.prepare("INSERT INTO chat_messages (role, text, actions) VALUES ('user', ?, '[]')").run("Meri billi Mishti pe ek carousel banao aur calendar pe daal do");
db.prepare("INSERT INTO chat_messages (role, text, actions) VALUES ('assistant', ?, ?)").run(
  "Bilkul! Mishti ke liye ek 5-slide carousel plan karte hain, phir drafts ko calendar pe daal denge. Approve aap Publish mein karoge.",
  JSON.stringify([
    { tool: "make_post", args: { topic: "A day in Mishti's life", kind: "carousel", slides: 5, language: "Hinglish" }, label: "Plan a 5-slide carousel about Mishti", state: "done", result: "Post #1 started: A day in Mishti's life.", link: "post-maker#1" },
    { tool: "add_idea", args: { text: "Mishti vs the vacuum cleaner" }, label: "Add idea: Mishti vs the vacuum cleaner", state: "proposed" },
    { tool: "schedule_idea", args: { ideaId: 2 }, label: "Put idea #2's drafts on the calendar", state: "proposed" },
  ]),
);
const sc = (n, img) => ({ narration: n, onScreen: "", seconds: 5, shot: shotP(n), image: img, imageState: "approved", clip: null, clipState: "todo", note: "" });
db.prepare("INSERT INTO ad_projects (title, brief, tools, stage, script, scriptApproved, style, scenes, characterId) VALUES (?,?,?,?,?,?,?,?,?)").run("Whiskers treats with Mishti", JSON.stringify({ product: "Whiskers treats", idea: "Mishti hears the bag", offer: "", audience: "cat owners", cta: "Try a free sample", seconds: 15, format: "9:16", style: "cute", language: "Hindi", tone: "funny" }), JSON.stringify({ text: "chatgpt", image: "chatgpt-images", video: "kling", voice: "windows", music: "library" }), "assets", JSON.stringify({ title: "Whiskers treats", hook: "h", lines: ["Mishti ne packet ki awaaz suni", "Whiskers treats, ab free sample!"], cta: "c", why: "" }), 1, "{}", JSON.stringify([sc("Mishti ne packet ki awaaz suni", i1), sc("Whiskers treats, ab free sample!", i2)]), 1);
db.close();

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const web = createServer((req, res) => {
  if (req.url.startsWith("/api")) {
    const p = request({ host: "127.0.0.1", port: API_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    return req.pipe(p);
  }
  let f = join(BUILD, req.url.split("?")[0].split("#")[0]);
  if (!existsSync(f) || req.url === "/") f = join(BUILD, "index.html");
  res.writeHead(200, { "Content-Type": TYPES[extname(f)] ?? "application/octet-stream" });
  createReadStream(f).pipe(res);
}).listen(WEB_PORT, "127.0.0.1");

const profile = join(HERE, "edge-profile");
const edge = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", [
  "--headless=new", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--disable-extensions", "--window-size=1400,1000", "about:blank",
]);
let target;
for (let i = 0; i < 50 && !target; i++) {
  await new Promise((r) => setTimeout(r, 200));
  target = await fetch(`http://127.0.0.1:${CDP_PORT}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")).catch(() => null);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const pending = new Map();
const consoleErrors = [];
ws.onmessage = (m) => {
  const j = JSON.parse(m.data);
  if (pending.has(j.id)) pending.get(j.id)(j.result), pending.delete(j.id);
  if (j.method === "Runtime.exceptionThrown") consoleErrors.push(j.params.exceptionDetails.exception?.description ?? j.params.exceptionDetails.text);
  if (j.method === "Runtime.consoleAPICalled" && j.params.type === "error") consoleErrors.push(j.params.args.map((a) => a.value ?? a.description).join(" "));
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;

await send("Page.enable");
await send("Runtime.enable");
const size = async (width, height, mobile) => {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  await send("Emulation.setTouchEmulationEnabled", { enabled: mobile });
};
const shot = async (name, width, full = true) => {
  const [w, h] = JSON.parse(await js("JSON.stringify([document.documentElement.scrollWidth, document.documentElement.scrollHeight])"));
  if (w > width + 1) console.log(`  ! ${name}: page is ${w}px wide in a ${width}px window (sideways scroll)`);
  const r = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: full,
    clip: { x: 0, y: 0, width, height: full ? Math.min(h, 5000) : await js("innerHeight"), scale: 1 },
  });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.data, "base64"));
};
const go = async (page) => {
  await js(`location.hash = '#/${page.toLowerCase().replace(/ /g, "-")}'`);
  await wait(1600);
};

await size(1400, 900, false);
await send("Page.navigate", { url: `http://127.0.0.1:${WEB_PORT}/#/today` });
await wait(2500);

const open = async (label) => {
  await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Open' && b.closest('tr, li')?.textContent.includes(${JSON.stringify(label)}))?.click()`);
  await wait(1500);
};
const pages = async (prefix, width) => {
  for (const p of ["Assistant", "Flow", "Post maker", "Repurpose", "Workflows", "Cast"].filter((p) => !ONLY || p === ONLY)) {
    await go(p);
    await shot(`${prefix}-${p.replace(" ", "")}`, width);
  }
  if (ONLY) return;
  await go("Post maker");
  await open("5 signs");
  await shot(`${prefix}-PostMaker-open`, width);
  await go("Post maker");
  await open("Haunted well");
  await shot(`${prefix}-PostMaker-waiting`, width);
  await go("Repurpose");
  await open("haunted well");
  await shot(`${prefix}-Repurpose-open`, width);
  await go("Workflows");
  await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Edit'))?.click()`);
  await wait(700);
  await shot(`${prefix}-Workflows-builder`, width);
  await go("Ad maker");
  await open("Whiskers");
  await js(`document.querySelectorAll('.stepper button')[3]?.click()`);
  await wait(1500);
  await js(`document.querySelector('.voice-service summary')?.click()`);
  await wait(500);
  await shot(`${prefix}-AdMaker-voice`, width);
};
await pages("d", 1400);
if (!ONLY) {
  await js(`localStorage.setItem('theme','light'); document.documentElement.dataset.theme='light'`);
  await go("Flow");
  await shot("d-Flow-light", 1400);
  await go("Assistant");
  await shot("d-Assistant-light", 1400);
  await js(`localStorage.setItem('theme','dark'); document.documentElement.dataset.theme='dark'`);
  await size(390, 844, true);
  await wait(500);
  await pages("m", 390);
  await js(`document.querySelector('.topbar .only-mobile').click()`);
  await wait(500);
  await shot("m-menu", 390, false);
}

const alert = await js("document.querySelector('[role=alert]')?.textContent ?? ''");
console.log("alert:", alert || "none");
console.log("console errors:", consoleErrors.length ? consoleErrors : "none");
ws.close();
edge.kill();
web.close();
api.kill();
// Edge may still be closing: retry instead of failing.
rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
rmSync(WORK, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
