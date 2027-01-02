// Phase 9 screenshots: EVERY page + sign-in screens (from the Phase 8 script): built client + a throwaway API (copy of the p4 test data), headless Edge via CDP.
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
const API_PORT = 3131, WEB_PORT = 3132, CDP_PORT = 9339;
const OUT = join(HERE, "shots");
const ONLY = process.argv[2]; // optional: one page name

rmSync(WORK, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(HERE, "../p4/data"), join(WORK, "data"), { recursive: true });
rmSync(join(WORK, "data/backups"), { recursive: true, force: true });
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

// Seed Phase 8 data: voices, comments, trends, hook test, personal, notifications.
const db = new DatabaseSync(join(WORK, "data/studio.db"));
mkdirSync(join(WORK, "data/assets"), { recursive: true });
const img = (src, name) => {
  cpSync(join(HERE, "../p3", src), join(WORK, "data/assets", src));
  return Number(db.prepare("INSERT INTO assets (file, kind, name, mime, licence, source) VALUES (?, 'image', ?, 'image/png', 'own', 'uploaded')").run(src, name).lastInsertRowid);
};
const i1 = img("img1.png", "Mishti front");
const local = (o = 0) => { const d = new Date(); d.setDate(d.getDate() + o); return d.toLocaleDateString("en-CA"); };
const ago = (h) => new Date(Date.now() - h * 3600_000).toISOString().slice(0, 19).replace("T", " ");
const v1 = Number(db.prepare("INSERT INTO voices (name, niche, language, tone, audience, dos, donts, keywords, learned, learnedAt) VALUES (?,?,?,?,?,?,?,?,?,?)").run("Raat Ki Kahani", "horror stories", "Hinglish", "slow, whispery, suspense", "18-30, India, watch at night", "open with a sound or a place", "gore; real victims' names", "horror, ghost, haunted, bhoot, chudail, well", JSON.stringify({ rules: ["Open with a sound, not a date", "Short Hinglish lines", "End on a question"], hooks: ["The well that whispers at 3 AM", "Nani ne kaha tha... mat jaana"], avoid: ["ALL CAPS listicles"] }), ago(30)).lastInsertRowid);
db.prepare("INSERT INTO voices (name, niche, language, tone, keywords) VALUES (?,?,?,?,?)").run("Mishti Diaries", "pet cat", "English", "cosy, funny, Mishti's point of view", "cat, mishti, billi, kitten");
const idea = Number(db.prepare("INSERT INTO ideas (text, language, voiceId) VALUES ('The haunted well behind my nani''s house', 'Hinglish', ?)").run(v1).lastInsertRowid);
const draft = db.prepare("SELECT id FROM drafts ORDER BY id LIMIT 1").get()?.id ?? null;
const c = db.prepare("INSERT INTO comments (platform, externalId, draftId, author, text, published, flag, reply, replyState, status) VALUES (?,?,?,?,?,?,?,?,?,?)");
c.run("instagram", "m1", draft, "Spooky Snacks", "Hi! We are a snack brand and would love a paid collab on your horror reels. Can you share your rate card?", ago(1), "brand", "Thank you! Please email us at the address in bio and we will get back soon.", "suggested", "new");
c.run("youtube", "m2", draft, "Priya", "Part 2 kab aayega?? Mujhe neend nahi aa rahi 😭", ago(2), "question", "Agle Friday raat 9 baje! Lights on rakhna 😄", "approved", "new");
c.run("youtube", "m3", draft, "ghostfan", "This gave me chills. The sound at 0:12 😱", ago(3), "praise", null, "none", "new");
c.run("facebook", "m4", null, "Rohit", "Bhai mere gaon mein bhi aisa kuan hai, story bhejun?", ago(5), null, null, "none", "new");
c.run("instagram", "m5", null, "promo_king", "free followers at www.spam.example", ago(6), "spam", null, "none", "new");
const s1 = Number(db.prepare("INSERT INTO trend_sources (kind, name, value, niche, lastFetched) VALUES ('google-trends', 'Google Trends India', 'IN', 'any', ?)").run(ago(1)).lastInsertRowid);
const s2 = Number(db.prepare("INSERT INTO trend_sources (kind, name, value, niche, lastFetched) VALUES ('reddit', 'r/nosleep', 'nosleep', 'horror', ?)").run(ago(1)).lastInsertRowid);
const s3 = Number(db.prepare("INSERT INTO trend_sources (kind, name, value, niche, lastFetched) VALUES ('youtube-channel', 'Rival Horror', 'UCabcdefghijklmnopqrstuv', 'horror', ?)").run(ago(1)).lastInsertRowid);
db.prepare("INSERT INTO trend_sources (kind, name, value, niche, error) VALUES ('reddit', 'r/cats', 'cats', 'cats', 'www.reddit.com answered 429.')").run();
const tr = db.prepare("INSERT INTO trends (sourceId, title, url, published, views, score, niche, status) VALUES (?,?,?,?,?,?,?,?)");
tr.run(s1, "Haunted Bhangarh fort video", "https://example.com/1", ago(2), 200000, 9.4, "horror", "new");
tr.run(s2, "My grandmother's house had a room nobody opened", "https://example.com/2", ago(5), null, 7.8, "horror", "new");
tr.run(s3, "3 TRUE Horror Stories from Rajasthan", "https://example.com/3", ago(48), 200000, 9.1, "horror", "new");
tr.run(s3, "Bhootiya Highway | Real Story", "https://example.com/4", ago(240), 50000, 6.2, "horror", "new");
tr.run(s1, "Cat café opens in Pune", "https://example.com/5", ago(8), 20000, 5.9, "cats", "saved");
tr.run(s1, "Cricket final score", "https://example.com/6", ago(1), 2000000, 3.5, null, "new");
db.prepare("INSERT INTO trend_briefs (summary, ideas) VALUES (?, ?)").run("Real-place horror (forts, highways) is hot this week; cat cafés are trending in Pune.", JSON.stringify([{ text: "The fort where the lights go out", why: "Bhangarh trend" }, { text: "Mishti visits a cat café", why: "Cat café trend" }]));
db.prepare("INSERT INTO hook_tests (ideaId, voiceId, topic, variants, winner, status) VALUES (?,?,?,?,?,?)").run(idea, v1, "The haunted well behind my nani's house", JSON.stringify([
  { text: "Is kuan mein kaun rehta hai?", thumb: "MAT JHAANKO", why: "question hook", score: 8, thumbAsset: null, views: 900, ctr: 4.2 },
  { text: "The well that whispers at 3 AM", thumb: "3 AM", why: "time + sound", score: 7, thumbAsset: i1, views: 1200, ctr: 7.9 },
  { text: "Nani ne kaha tha... mat jaana", thumb: "MAT JAANA", why: "warning", score: 9, thumbAsset: null, views: null, ctr: null },
]), null, "running");
const tk = db.prepare("INSERT INTO tasks (title, due, time, repeat, priority) VALUES (?,?,?,?,?)");
tk.run("Call mom", local(), "19:00", "none", 0);
tk.run("Pay rent", local(), null, "monthly", 2);
tk.run("Renew passport", local(-3), null, "none", 1);
tk.run("Buy cat food for Mishti", local(1), "18:00", "none", 0);
tk.run("Record voice-over for the well story", null, null, "none", 0);
const hb = db.prepare("INSERT INTO habits (name, perWeek) VALUES (?, ?)");
const gym = Number(hb.run("Gym", 4).lastInsertRowid), read = Number(hb.run("Read 20 pages", 7).lastInsertRowid), post = Number(hb.run("Post daily", 7).lastInsertRowid);
for (const [h, days] of [[gym, [-6, -4, -2, -1]], [read, [-5, -4, -3, -2, -1, 0]], [post, [-1, 0]]]) for (const d of days) db.prepare("INSERT INTO habit_logs (habitId, date) VALUES (?, ?)").run(h, local(d));
db.prepare("INSERT INTO notes (title, body, pinned) VALUES (?,?,1)").run("Story ideas", "- lift at 2am\n- the tailor who sews at night\n- nani's locked room");
db.prepare("INSERT INTO notes (title, body) VALUES (?,?)").run("Brand rate card", "Reel: ₹8,000\nStory: ₹2,500\nBundle (3 reels + 3 stories): ₹25,000");
const dom = new Date().getDate();
db.prepare("INSERT INTO bills (name, amount, dueDay, category) VALUES ('Electricity', 1450, ?, 'bills')").run(Math.min(28, dom + 1));
db.prepare("INSERT INTO bills (name, amount, dueDay, category, autopay) VALUES ('Netflix', 649, 12, 'fun', 1)").run();
db.prepare("INSERT INTO bills (name, amount, dueDay, category, paidMonth) VALUES ('Rent', 15000, 5, 'bills', ?)").run(local().slice(0, 7));
const ex = db.prepare("INSERT INTO expenses (date, amount, kind, category, note) VALUES (?,?,?,?,?)");
ex.run(local(), 15000, "expense", "bills", "Paid: Rent");
ex.run(local(), 250, "expense", "food", "chai + samosa");
ex.run(local(), 1899, "expense", "shopping", "ring light");
ex.run(local(), 640, "expense", "travel", "auto + metro");
ex.run(local(), 25000, "income", "brand", "Spooky Snacks reel");
const nt = db.prepare("INSERT INTO notifications (kind, title, body, link, read) VALUES (?,?,?,?,?)");
nt.run("brand", "1 possible brand deal in comments", "Check the inbox and add them to Brands.", "#inbox", 0);
nt.run("reminder", "Reminder: Call mom", "Due 19:00", "#personal", 0);
nt.run("paste", "An AI reply is waiting for you", "Copy the hooks prompt into your AI and paste the reply.", "#hook-lab", 0);
nt.run("trends", "2 new ideas from trends", "They're in the Ideas inbox.", "#ideas", 1);
// Phase 9: start with no login (the copied test data may have one), past posts, security history.
db.exec("DELETE FROM sessions; DELETE FROM users; DELETE FROM past_posts;");
const pp = db.prepare("INSERT INTO past_posts (platform, externalId, title, url, format, published, durationSec, views, likes, comments, shares, saves, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
const titles = ["Kya aapne ye bhoot dekha?", "The haunted well part 1", "Mishti steals my chair", "Nani ki kahani: locked room", "3 AM in Bhangarh fort", "Mishti vs cucumber", "Real ghost caught on camera?", "Bhootiya highway story", "Mishti's morning routine", "Why you should never whistle at night", "The tailor who sews at night", "Chudail of the old haveli"];
for (let i = 0; i < 30; i++) {
  const cat = i % 4 === 2;
  const d = new Date(Date.now() - (i * 11 + 2) * 86400_000).toISOString().slice(0, 19).replace("T", " ");
  pp.run(i % 3 === 0 ? "instagram" : "youtube", "p" + i, titles[i % titles.length] + (i > 11 ? " " + (i >> 2) : ""), "https://example.com/p" + i, i % 3 === 0 ? "reel" : i % 2 ? "short" : "video", d, i % 2 ? 45 : 480, Math.round((cat ? 900 : 4000 + (30 - i) * 420) * (i % 5 === 0 ? 1.8 : 1)), 120 + i * 9, 10 + i, 4 + (i % 7), 6 + (i % 5), "csv");
}
db.prepare("INSERT INTO growth_reports (platform, summary, ideas) VALUES (NULL, ?, ?)").run("Question titles on horror shorts get 1.6× your usual views; cat posts are steady but small.", JSON.stringify([{ text: "The well that answers back", hook: "Kya kuan jawab deta hai?", format: "short", channel: "Raat Ki Kahani", why: "question titles 1.6×" }, { text: "Mishti meets a 'ghost' (a white sheet)", hook: "POV: your cat sees a ghost", format: "reel", channel: "Mishti Diaries", why: "POV + cat crossover" }]));
const sl = db.prepare("INSERT INTO security_log (event, detail, ip, at) VALUES (?,?,?,?)");
sl.run("login-failed", "Wrong username or password (owner)", "127.0.0.1", ago(30));
sl.run("backup", "content-studio-backup-2027-01-01-030000-auto.csbk (2048 KB, encrypted)", null, ago(20));
sl.run("account-connected", "Facebook / Instagram (Horror Page)", "127.0.0.1", ago(10));
db.close();

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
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
await shot("d-auth-signup", 1400, false);
await size(390, 844, true);
await wait(400);
await shot("m-auth-signup", 390, false);
await size(1400, 900, false);
console.log("signup:", await js(`fetch('/api/auth/signup', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username:'mayur', password:'my cat Mishti hates ghosts'})}).then(r => r.status)`));
await send("Page.reload");
await wait(2500);

const tab = async (label) => {
  await js(`[...document.querySelectorAll('[role=tab]')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)}))?.click()`);
  await wait(1200);
};
const ALL = JSON.parse(await js("JSON.stringify([...document.querySelectorAll('.sidebar .nav-item span')].map((s) => s.textContent).filter((t) => t && t !== 'Collapse'))"));
console.log("pages:", ALL.length);
const pages = async (prefix, width) => {
  for (const p of ALL.filter((p) => !ONLY || p === ONLY)) {
    await go(p);
    await shot(`${prefix}-${p.replace(" ", "")}`, width);
  }
  if (ONLY) return;
  await go("Personal");
  for (const t of ["Tasks", "Money"]) {
    await tab(t);
    await shot(`${prefix}-Personal-${t}`, width);
  }
  await tab("My day");
  await go("Today");
  await js(`document.querySelector('.bell .icon-btn')?.click()`);
  await wait(900);
  await shot(`${prefix}-bell`, width, false);
  await js(`document.querySelector('.bell .icon-btn')?.click()`);
};
await pages("d", 1400);
if (!ONLY) {
  await js(`localStorage.setItem('theme','light'); document.documentElement.dataset.theme='light'`);
  for (const p of ["Today", "Security", "Growth", "System"]) {
    await go(p);
    await shot(`d-${p}-light`, 1400);
  }
  await js(`localStorage.setItem('theme','dark'); document.documentElement.dataset.theme='dark'`);
  await size(390, 844, true);
  await wait(500);
  await pages("m", 390);
  await js(`document.querySelector('.topbar .only-mobile').click()`);
  await wait(500);
  await shot("m-menu", 390, false);
  await size(390, 844, true);
  await send("Page.navigate", { url: `http://127.0.0.1:${WEB_PORT}/pair` });
  await wait(2000);
  await shot("m-pair", 390, false);
}

// Confirm-password dialog, lock screen, sign-in screen.
await size(1400, 900, false);
{
  const d2 = new DatabaseSync(join(WORK, "data/studio.db"));
  d2.prepare("UPDATE sessions SET reauthAt = datetime('now','-1 hour')").run();
  d2.close();
}
await send("Page.navigate", { url: `http://127.0.0.1:${WEB_PORT}/#/security` });
await wait(2500);
await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Set up 2-step'))?.click()`);
await wait(1200);
await shot("d-reauth", 1400, false);
await js(`document.querySelector('.modal input').value='x'; [...document.querySelectorAll('.modal button')].find((b) => b.textContent==='Cancel')?.click()`);
await wait(500);
await js(`fetch('/api/auth/lock', {method:'POST'})`);
await send("Page.reload");
await wait(2200);
await shot("d-auth-locked", 1400, false);
await js(`fetch('/api/auth/logout', {method:'POST'})`);
await send("Page.reload");
await wait(2200);
await shot("d-auth-login", 1400, false);
await size(390, 844, true);
await wait(400);
await shot("m-auth-login", 390, false);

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
