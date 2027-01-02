// Phase 5 screenshots: built client + a throwaway API (copy of the p4 test data), headless Edge via CDP.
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
const API_PORT = 3095, WEB_PORT = 3096, CDP_PORT = 9334;
const OUT = join(HERE, "shots");
const ONLY = process.argv[2]; // optional: one page name

rmSync(WORK, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(HERE, "../p4/data"), join(WORK, "data"), { recursive: true });
cpSync(join(HERE, "../p4/prompts"), join(WORK, "prompts"), { recursive: true });

const env = { ...process.env };
for (const k of Object.keys(env))
  if (/^(AI_PROVIDER|ALLOW_|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|GOOGLE_|LINKEDIN_|META_|APP_SECRET)/i.test(k)) delete env[k];
const api = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
  cwd: WORK,
  env: { ...env, PORT: String(API_PORT) },
});
let log = "";
api.stdout.on("data", (d) => (log += d));
api.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 300 && !log.includes("API on"); i++) await new Promise((r) => setTimeout(r, 100));
if (!log.includes("API on")) throw new Error("API did not start:\n" + log);

// Seed: drafts across this month, and varied posting times for the heatmap.
const db = new DatabaseSync(join(WORK, "data/studio.db"));
const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};
const add = (ideaId, platform, title, body, status, date, time) => {
  const id = db.prepare("INSERT INTO drafts (ideaId, platform, title, body, status) VALUES (?,?,?,?,?)").run(ideaId, platform, title, body, status).lastInsertRowid;
  if (date) db.prepare("INSERT INTO schedule (draftId, date, time) VALUES (?,?,?)").run(id, date, time ?? null);
};
const longX = "The night the lights went out in Shimla, my cat refused to enter the kitchen. ".repeat(4);
add(2, "YouTube Short", "The cat that saw it first", "A 40-second horror short.\n#horror #cat", "approved", day(1), "19:30");
add(2, "X Thread", "", "My cat stares at the same corner every night at 3am 🧵\n---\nPart two…", "approved", day(2), null);
add(3, "Instagram Post", "", "Would you stay in this haveli? 👀 " + "#horror ".repeat(32), "draft", day(3), "20:00");
add(3, "LinkedIn", "", "What 100 horror shorts taught me about hooks.", "draft", null, null);
add(4, "Facebook", "", "New story tonight. Lights off, volume up.", "approved", day(0), "21:00");
add(4, "X Thread", "", longX, "draft", day(5), null);
add(1, "Instagram Post", "", "Reel: the mirror scene.", "approved", day(-2), "18:00");
const hours = [8, 13, 19, 21, 21, 7, 20, 19, 12];
db.prepare("SELECT id FROM drafts WHERE status='posted' ORDER BY id").all().forEach((r, i) => {
  const d = new Date();
  d.setDate(d.getDate() - (i * 2 + 1));
  d.setHours(hours[i % hours.length], 0, 0, 0);
  db.prepare("UPDATE drafts SET posted = ? WHERE id = ?").run(d.toISOString().slice(0, 19).replace("T", " "), r.id);
});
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
  await js(`location.hash = '#/${page.toLowerCase()}'`);
  await wait(1600);
};

await size(1400, 900, false);
await send("Page.navigate", { url: `http://127.0.0.1:${WEB_PORT}/#/today` });
await wait(2500);

const desktop = ["Today","Overview","Ideas","Studio","Videos","Library","Calendar","Pipeline","Publish","Analytics","Review","Brands","Accounts","Money","Goals","Automation"];
for (const p of desktop.filter((p) => !ONLY || p === ONLY)) {
  await go(p);
  await shot(`d-${p}`, 1400);
}
if (!ONLY) {
  // Command palette
  await go("Today");
  await js(`dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))`);
  await wait(400);
  await js(`(() => { const i = document.querySelector('.palette input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'pub'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(300);
  await shot("d-palette", 1400, false);
  await js(`dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))`);
  // Light theme
  await js(`localStorage.setItem('theme','light'); document.documentElement.dataset.theme='light'`);
  await go("Publish");
  await shot("d-Publish-light", 1400);
  await go("Calendar");
  await shot("d-Calendar-light", 1400);
  // Collapsed sidebar
  await js(`document.querySelector('.collapse-btn').click()`);
  await go("Today");
  await shot("d-Today-collapsed-light", 1400, false);
  await js(`document.querySelector('.collapse-btn').click(); localStorage.setItem('theme','dark'); document.documentElement.dataset.theme='dark'`);

  // Phone
  await size(390, 844, true);
  await wait(500);
  for (const p of ["Today","Overview","Ideas","Studio","Videos","Library","Calendar","Pipeline","Publish","Analytics","Review","Brands","Accounts","Money","Goals","Automation"]) {
    await go(p);
    await shot(`m-${p}`, 390);
  }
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
