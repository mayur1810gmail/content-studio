// Paid voice/image adapters against a LOCAL fake ElevenLabs/Gemini server. No real service, no cost.
import "../auth-shim.mjs";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const PORT = 3096;
const FAKE_PORT = 3097;
const API = `http://127.0.0.1:${PORT}/api`;
let pass = 0;
let failures = 0;
const ok = (cond, label, extra = "") => {
  cond ? pass++ : failures++;
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${!cond && extra ? " → " + extra : ""}`);
};
const call = async (path, method = "GET", body) => {
  const r = await fetch(API + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};

// ---- Fake paid services ----
const seen = [];
const mp3 = readFileSync(join(HERE, "../p3/music.mp3"));
const png = readFileSync(join(HERE, "../p3/img1.png")).toString("base64");
const fake = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => {
    seen.push({ url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
    if (req.url.startsWith("/v1/text-to-speech/")) {
      res.writeHead(200, { "Content-Type": "audio/mpeg" });
      return res.end(mp3);
    }
    if (req.url.includes(":generateContent")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: png } }] } }] }));
    }
    res.writeHead(404).end();
  });
});
await new Promise((r) => fake.listen(FAKE_PORT, "127.0.0.1", r));

const safeEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(AI_PROVIDER|ALLOW_PAID|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|OPENAI|IMAGE_)/i.test(k)) delete e[k];
  return e;
};
const FAKE_URL = `http://127.0.0.1:${FAKE_PORT}`;
const BASE = {
  AI_PROVIDER: "manual", // the Gemini key below must never be used for text
  ELEVENLABS_API_KEY: "test-key",
  ELEVENLABS_VOICE_ID: "voice1",
  ELEVENLABS_BASE_URL: FAKE_URL,
  GEMINI_API_KEY: "test-key",
  GEMINI_BASE_URL: FAKE_URL,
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
    const t = setInterval(() => log.includes("API on") && (clearInterval(t), resolve(child)), 100);
    setTimeout(() => reject(new Error(log)), 60000);
  });
}
const stop = (c) => new Promise((r) => (c.on("exit", r), c.kill()));

rmSync(join(HERE, "data-paid"), { recursive: true, force: true });
// Separate data folder: run from a copy of the cwd layout.
const { mkdirSync, cpSync } = await import("node:fs");
const W = join(HERE, "data-paid");
mkdirSync(W, { recursive: true });
cpSync(join(HERE, "prompts"), join(W, "prompts"), { recursive: true });
const startIn = (env) => {
  const child = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
    cwd: W,
    env: { ...safeEnv(), PORT: String(PORT), ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  return new Promise((resolve, reject) => {
    const t = setInterval(() => log.includes("API on") && (clearInterval(t), resolve(child)), 100);
    setTimeout(() => reject(new Error(log)), 60000);
  });
};

// 1) Locked: keys present but ALLOW_PAID_MEDIA not set.
let app = await startIn(BASE);
const sc = await call("/scripts", "POST", { title: "Paid test", script: "Ek.\n\nDo." });
await call(`/scripts/${sc.id}`, "PUT", {
  look: "dark cartoon",
  scenes: [
    { narration: "रात के दो बजे थे।", visual: "empty office at night" },
    { narration: "फिर कीबोर्ड चलने लगा।", visual: "keyboard typing alone" },
  ],
});
let st = await call("/media/paid");
ok(!st.allowed && !st.voice.ready && !st.image.ready, "locked without ALLOW_PAID_MEDIA");
let r = await call(`/scripts/${sc.id}/voice/paid`, "POST", { confirmPaid: true });
ok(r.status === 400 && /ALLOW_PAID_MEDIA/.test(r.error), "paid voice refused when locked", r.error);
r = await call(`/scripts/${sc.id}/scenes/0/image`, "POST", { confirmPaid: true });
ok(r.status === 400, "paid image refused when locked");
ok(seen.length === 0, "no request reached the paid service while locked");
await stop(app);

// 2) Unlocked, with caps.
app = await startIn({ ...BASE, ALLOW_PAID_MEDIA: "yes", ELEVENLABS_MONTHLY_CHARS: "60", IMAGE_MONTHLY_LIMIT: "1" });
st = await call("/media/paid");
ok(st.allowed && st.voice.ready && st.image.ready, "ready when unlocked");
r = await call(`/scripts/${sc.id}/voice/paid`, "POST", {});
ok(r.status === 400 && /Confirm/.test(r.error), "unconfirmed paid voice refused");
r = await call(`/scripts/${sc.id}/scenes/0/image`, "POST", { confirmPaid: "yes" });
ok(r.status === 400, "confirmPaid must be exactly true");
ok(seen.length === 0, "no request reached the paid service without confirmation");

r = await call(`/scripts/${sc.id}/voice/paid`, "POST", { confirmPaid: true });
ok(r.assetId > 0, "paid voice made", r.error);
const tts = seen.find((x) => x.url.startsWith("/v1/text-to-speech/voice1"));
ok(tts?.headers["xi-api-key"] === "test-key" && tts.body.model_id === "eleven_multilingual_v2", "ElevenLabs request shape");
ok(tts?.body.text.includes("रात के दो बजे"), "Hindi text sent as UTF-8");
let script = await call(`/scripts/${sc.id}`);
ok(script.voiceAssetId === r.assetId, "voice set on the script");

r = await call(`/scripts/${sc.id}/scenes/1/image`, "POST", { confirmPaid: true });
ok(r.assetId > 0, "paid image made", r.error);
const img = seen.find((x) => x.url.includes(":generateContent"));
ok(img?.headers["x-goog-api-key"] === "test-key" && img.body.generationConfig.imageConfig.aspectRatio === "9:16", "Gemini image request shape");
ok(img?.url.includes("gemini-2.5-flash-image") && img.body.contents[0].parts[0].text.startsWith("dark cartoon. keyboard typing alone"), "prompt uses look + visual");
script = await call(`/scripts/${sc.id}`);
ok(script.scenes[1].image === r.assetId && script.scenes[0].image == null, "image set on the right scene");

const before = seen.length;
r = await call(`/scripts/${sc.id}/scenes/0/image`, "POST", { confirmPaid: true });
ok(r.status === 400 && /monthly limit/.test(r.error), "image monthly cap enforced", r.error);
r = await call(`/scripts/${sc.id}/voice/paid`, "POST", { confirmPaid: true });
ok(r.status === 400 && /monthly limit/.test(r.error), "voice monthly cap enforced (characters)", r.error);
ok(seen.length === before, "capped calls never reached the service");
st = await call("/media/paid");
ok(st.voice.monthChars > 0 && st.image.monthImages === 1, "usage logged", JSON.stringify(st));
r = await call(`/scripts/${sc.id}/scenes/9/image`, "POST", { confirmPaid: true });
ok(r.status === 404, "unknown scene refused");
const lib = await call("/assets");
ok((lib.list ?? Object.values(lib)).length !== 0, "assets in library");

await stop(app);
fake.close();
console.log(`\n${pass} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
