// Screenshots of the Phase 4 pages: built client + test API (p4 data), headless Edge via CDP. Local only.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const BUILD = join(ROOT, "_dev/build");
const API_PORT = 3093, WEB_PORT = 3094, CDP_PORT = 9333;
const OUT = join(HERE, "shots");
mkdirSync(OUT, { recursive: true });

const env = { ...process.env };
for (const k of Object.keys(env)) if (/^(AI_PROVIDER|ALLOW_PAID|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS)/i.test(k)) delete env[k];
const api = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
  cwd: HERE,
  env: { ...env, PORT: String(API_PORT) },
});
let log = "";
api.stdout.on("data", (d) => (log += d));
api.stderr.on("data", (d) => (log += d));
while (!log.includes("API on")) await new Promise((r) => setTimeout(r, 100));

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const web = createServer((req, res) => {
  if (req.url.startsWith("/api")) {
    const p = request({ host: "127.0.0.1", port: API_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    return req.pipe(p);
  }
  let f = join(BUILD, req.url.split("?")[0]);
  if (!existsSync(f) || req.url === "/") f = join(BUILD, "index.html");
  res.writeHead(200, { "Content-Type": TYPES[extname(f)] ?? "application/octet-stream" });
  createReadStream(f).pipe(res);
}).listen(WEB_PORT, "127.0.0.1");

const edge = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", [
  "--headless=new", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${join(HERE, "edge-profile")}`,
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
ws.onmessage = (m) => {
  const j = JSON.parse(m.data);
  if (pending.has(j.id)) pending.get(j.id)(j.result), pending.delete(j.id);
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (expression) => send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `http://127.0.0.1:${WEB_PORT}/` });
await wait(2500);
const shot = async (name) => {
  const { result } = await js("JSON.stringify([document.documentElement.scrollWidth, document.documentElement.scrollHeight])");
  const [w, h] = JSON.parse(result.value);
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.min(w, 1400), height: Math.min(h, 4000), scale: 1 } });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.data, "base64"));
};
const go = async (page) => {
  await js(`[...document.querySelectorAll('nav button')].find(b => b.textContent.trim() === ${JSON.stringify(page)}).click()`);
  await wait(1500);
};
for (const page of ["Today", "Analytics", "Review", "Brands", "Goals"]) {
  await go(page);
  if (page === "Brands") {
    await js(`document.querySelector('button.brand')?.click()`);
    await wait(1500);
  }
  await shot(page);
}
const errors = await js("document.querySelector('[role=alert]')?.textContent ?? ''");
console.log("alert:", errors.result.value || "none");
ws.close();
edge.kill();
web.close();
api.kill();
