// Phase 6 test: ad video maker, tool picker, locked paid adapters (OpenAI text/images, Kling clips).
// Everything paid runs against a LOCAL fake on 127.0.0.1. No real service is contacted, no key is real.
import "../auth-shim.mjs";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const PORT = 3094;
const FAKE = 3093;
const API = `http://127.0.0.1:${PORT}/api`;
const F = `http://127.0.0.1:${FAKE}`;
let pass = 0,
  failures = 0;
const ok = (c, label, extra = "") => {
  c ? pass++ : failures++;
  console.log(`${c ? "PASS" : "FAIL"} ${label}${!c && extra ? " → " + extra : ""}`);
};
const call = async (path, method = "GET", body) => {
  const r = await fetch(API + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...(Array.isArray(j) ? { list: j } : j) };
};
const text = async (path) => {
  const r = await fetch(API + path);
  return { status: r.status, type: r.headers.get("content-type"), body: await r.text() };
};
const upload = async (bytes, mime, name) => {
  const r = await fetch(`${API}/assets?name=${encodeURIComponent(name)}&licence=own`, {
    method: "POST",
    headers: { "Content-Type": mime },
    body: bytes,
  });
  return (await r.json()).id;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, label, ms = 30000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(300);
  }
  ok(false, "timeout: " + label);
};

// ---- Fixtures: a real PNG and a real 2-second MP4 clip (ffmpeg, local) ----
const W = join(HERE, "work");
rmSync(W, { recursive: true, force: true });
mkdirSync(W, { recursive: true });
cpSync(join(ROOT, "prompts"), join(W, "prompts"), { recursive: true });
const PNG = readFileSync(join(HERE, "../p3/img1.png"));
const MP3 = readFileSync(join(HERE, "../p3/music.mp3"));
const clipFile = join(W, "fixture-clip.mp4");
spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=30:duration=2", "-pix_fmt", "yuv420p", clipFile], { stdio: "ignore" });
const CLIP = readFileSync(clipFile);

// ---- Replies the "AI" gives (pasted in copy-paste mode, or sent by the fake OpenAI) ----
const SCRIPT = {
  title: "ChaiCup: 2am Study Fuel",
  hook: "Raat ke 2 baje, exam kal hai…",
  lines: ["Raat ke 2 baje, exam kal hai…", "Neend aa rahi hai?", "ChaiCup masala chai, 60 second mein ready.", "Aaj hi order karo!"],
  cta: "Aaj hi order karo!",
  why: "Students feel this exact moment.",
  style: { look: "cinematic, warm, realistic", palette: "amber, brown, cream", character: "a 20-year-old Indian student in a grey hoodie with round glasses", product: "a red paper cup with a white ChaiCup logo" },
};
const shot = (s) => ({ subject: s, action: "looks at the cup", setting: "small hostel room, desk lamp, books", camera: "close-up, slow push in", lighting: "warm lamp light", mood: "cosy", motion: "steam rising", negative: "extra people" });
const PLAN = {
  scenes: [
    { narration: "Raat ke 2 baje, exam kal hai…", onScreen: "2:00 AM", seconds: 5, shot: shot("the student at a desk") },
    { narration: "Neend aa rahi hai? ChaiCup masala chai, 60 second mein ready.", onScreen: "", seconds: 6, shot: shot("the red cup") },
    { narration: "Aaj hi order karo!", onScreen: "Order now", seconds: 4, shot: shot("the student smiling") },
  ],
  extras: {
    music: "lo-fi, 80 bpm, soft keys, no vocals",
    thumbnail: "student holding red cup at night",
    captions: { youtube: "2am fuel ☕", instagram: "Exam night saviour ☕", facebook: "Try it", linkedin: "" },
    hashtags: ["#chai", "studentlife", "exam night"],
    adCopy: [{ headline: "Chai in 60 seconds", primary: "Study fuel for late nights." }],
  },
};
const SCENE = { onScreen: "Steam!", shot: { ...shot("the red cup on a wooden desk"), camera: "macro, orbit" } };

// ---- Fake OpenAI + Kling ----
const seen = [];
let klingPolls = 0;
const fake = createServer((req, res) => {
  const chunks = [];
  req
    .on("data", (d) => chunks.push(d))
    .on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const u = new URL(req.url, F);
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {}
      seen.push({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), auth: req.headers.authorization, body });
      const json = (o, status = 200) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(o));
      };
      const p = u.pathname;
      if (p === "/v1/chat/completions") {
        const prompt = body.messages?.[0]?.content ?? "";
        const reply = prompt.includes("Rewrite the picture for one scene") ? SCENE : prompt.includes("Turn the approved script") ? PLAN : SCRIPT;
        return json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
      }
      if (p === "/v1/images/generations") return json({ data: [{ b64_json: PNG.toString("base64") }] });
      if (p === "/image-to-video/kling-2.6" && req.method === "POST") return json({ code: 0, message: "ok", data: { id: "k-task-1", status: "submitted" } });
      if (p === "/tasks") {
        klingPolls++;
        if (klingPolls < 2) return json({ code: 0, data: [{ id: "k-task-1", status: "processing", outputs: [] }] });
        return json({ code: 0, data: [{ id: "k-task-1", status: "succeeded", outputs: [{ type: "video", url: `${F}/files/clip.mp4`, duration: "5" }] }] });
      }
      if (p === "/files/clip.mp4") {
        res.writeHead(200, { "Content-Type": "video/mp4" });
        return res.end(CLIP);
      }
      json({ error: { message: "fake: unknown " + p } }, 404);
    });
});
await new Promise((r) => fake.listen(FAKE, "127.0.0.1", r));

// ---- Server with a clean environment (no real keys, no .env in the work folder) ----
const safeEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e))
    if (/^(AI_PROVIDER|ALLOW_|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|OPENAI|KLING|IMAGE_MONTHLY|GOOGLE|LINKEDIN|META|GRAPH|YOUTUBE|RUPLOAD|APP_SECRET)/i.test(k)) delete e[k];
  return e;
};
function start(env) {
  const child = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
    cwd: W,
    env: { ...safeEnv(), PORT: String(PORT), AI_PROVIDER: "manual", ...env },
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
const paste = async (taskId, reply) => call(`/tasks/${taskId}/reply`, "POST", { reply: "Sure! Here it is:\n```json\n" + JSON.stringify(reply) + "\n```" });

// ================= 1. Free mode: nothing paid can run =================
let s = await start({});
ok(s.log().includes("version 7"), "migrates to version 7");
const db = new DatabaseSync(join(W, "data/studio.db"));

let tools = await call("/tools");
ok(tools.defaults.image === "chatgpt-images" && tools.defaults.video === "kling", "defaults: ChatGPT Images + Kling");
ok(tools.tools.filter((t) => t.kind === "image").length >= 6 && tools.tools.filter((t) => t.kind === "video").length >= 6, "several image and video tools to pick from");
ok(tools.providers.find((p) => p.name === "openai")?.blocked?.includes("locked"), "OpenAI text engine locked by default");

let r = await call("/ads", "POST", { brief: { idea: "no product" } });
ok(r.status === 400 && /product/.test(r.error), "brief without product refused");

let ad = await call("/ads", "POST", {
  brief: { product: "ChaiCup masala tea", idea: "Student at 2am needs energy", offer: "20% off", audience: "college students", cta: "Order on the website", seconds: 15, format: "9:16", language: "Hinglish", style: "cinematic" },
});
ok(ad.id && ad.stage === "script" && ad.tools.image === "chatgpt-images", "ad created with saved default tools");
let task = await until(async () => ((ad = await call(`/ads/${ad.id}`)).task?.status === "waiting" ? ad.task : null), "script waits for paste");
ok(task?.kind === "ad-script" && task.prompt.includes("ChaiCup masala tea") && task.prompt.includes("Hinglish") && task.prompt.includes("15 seconds"), "script prompt carries the brief");

r = await paste(task.id, { ...SCRIPT, lines: ["old hook", "old end"] });
ad = await call(`/ads/${ad.id}`);
ok(ad.script?.lines.length === 2 && ad.style.character.includes("grey hoodie") && ad.title === SCRIPT.title, "pasted script + style guide saved");

r = await call(`/ads/${ad.id}/script/rework`, "POST", { note: "" });
ok(r.status === 400, "rework needs a note");
ad = await call(`/ads/${ad.id}/script/rework`, "POST", { note: "funnier hook" });
task = await until(async () => ((ad = await call(`/ads/${ad.id}`)).task?.status === "waiting" ? ad.task : null), "rework waits");
ok(task.prompt.includes("old hook") && task.prompt.includes("funnier hook"), "rework prompt includes old script and note");
await paste(task.id, SCRIPT);
ad = await call(`/ads/${ad.id}`);
ok(ad.script.lines.length === 4 && !ad.scriptApproved, "new script version, not yet approved");

ad = await call(`/ads/${ad.id}/script/approve`, "POST", { lines: [...SCRIPT.lines.slice(0, 3), "Aaj hi order karo! 20% off."] });
ok(ad.scriptApproved && ad.stage === "plan" && ad.script.cta.includes("20% off"), "script approved with an edit");
task = await until(async () => ((ad = await call(`/ads/${ad.id}`)).task?.status === "waiting" ? ad.task : null), "plan waits");
ok(task.kind === "ad-plan" && task.prompt.includes("20% off") && task.prompt.includes("grey hoodie") && task.prompt.includes("3–4"), "plan prompt has approved lines, style guide, scene count");

r = await call(`/tasks/${task.id}/reply`, "POST", { reply: "no json here" });
ok(r.status === 400, "unreadable plan reply refused");
await paste(task.id, PLAN);
ad = await call(`/ads/${ad.id}`);
ok(ad.stage === "assets" && ad.scenes.length === 3 && ad.scenes.every((x) => x.imageState === "todo"), "3 scenes planned, all to do");
ok(ad.extras.hashtags.join(",") === "chai,studentlife,examnight", "hashtags cleaned (# and spaces removed)");
ok(ad.task === null, "no open AI step");

// Prompt pack, formatted for the picked tools
let pack = await text(`/ads/${ad.id}/pack.md`);
ok(pack.status === 200 && pack.type.includes("markdown") && pack.body.includes("### Image prompt (ChatGPT Images)") && pack.body.includes("Create a vertical 9:16"), "pack: ChatGPT Images prompts");
ok(pack.body.includes("### Video prompt (Kling)") && pack.body.includes("Negative prompt:") && pack.body.includes("Duration: 10s") && pack.body.includes("grey hoodie"), "pack: Kling prompts with negative, duration, consistent character");
ok(pack.body.includes("#chai #studentlife") && pack.body.includes("lo-fi"), "pack: hashtags and music prompt");
const jpack = JSON.parse((await text(`/ads/${ad.id}/pack.json`)).body);
ok(jpack.scenes.length === 3 && jpack.scenes[0].imagePrompt && jpack.scenes[0].videoPrompt, "pack.json has prompts per scene");

ad = await call(`/ads/${ad.id}`, "PATCH", { tools: { image: "midjourney", video: "runway" } });
pack = await text(`/ads/${ad.id}/pack.md`);
ok(ad.tools.image === "midjourney" && pack.body.includes("--ar 9:16") && pack.body.includes("### Video prompt (Runway)"), "switching tools rewrites prompts, no AI call");
ad = await call(`/ads/${ad.id}`, "PATCH", { tools: { image: "nonsense" } });
ok(ad.tools.image === "chatgpt-images", "unknown tool falls back to the default");
await call(`/ads/${ad.id}`, "PATCH", { tools: { video: "kling" } });

// Scene rework (copy-paste)
r = await call(`/ads/${ad.id}/scenes/1/rework`, "POST", { note: "macro shot of the cup" });
task = await until(async () => ((ad = await call(`/ads/${ad.id}`)).task?.status === "waiting" ? ad.task : null), "scene rework waits");
ok(task.kind === "ad-scene" && task.prompt.includes("Scene 2 of 3") && task.prompt.includes("macro shot"), "scene rework prompt");
await paste(task.id, SCENE);
ad = await call(`/ads/${ad.id}`);
ok(ad.scenes[1].shot.camera === "macro, orbit" && ad.scenes[1].onScreen === "Steam!" && ad.scenes[0].shot.camera === "close-up, slow push in", "only scene 2 changed");

// Images: upload, approve, reject
r = await call(`/ads/${ad.id}/scenes/0`, "PATCH", { imageState: "approved" });
ok(r.status === 400, "cannot approve a missing image");
const img = await upload(PNG, "image/png", "scene 1");
ad = await call(`/ads/${ad.id}/scenes/0`, "PATCH", { image: img });
ad = await call(`/ads/${ad.id}/scenes/0`, "PATCH", { imageState: "approved" });
ok(ad.scenes[0].image === img && ad.scenes[0].imageState === "approved", "uploaded image approved");
ad = await call(`/ads/${ad.id}/scenes/1`, "PATCH", { image: img, imageState: "rejected", shot: { lighting: "neon" } });
ok(ad.scenes[1].imageState === "rejected" && ad.scenes[1].shot.lighting === "neon" && ad.scenes[1].shot.camera === "macro, orbit", "reject + edit one shot field");
r = await fetch(`${API}/assets/${img}`, { method: "DELETE" });
ok(r.status === 400 && /ad scene/.test((await r.json()).error), "image used by an ad can't be deleted");

// Paid stays locked
r = await call(`/ads/${ad.id}/scenes/0/image`, "POST", { confirmPaid: true });
ok(r.status === 400 && /ALLOW_PAID_MEDIA/.test(r.error), "in-app image generation locked");
r = await call(`/ads/${ad.id}/scenes/0/clip`, "POST", { confirmPaid: true });
ok(r.status === 400 && /ALLOW_PAID_MEDIA/.test(r.error), "Kling locked");
await call(`/ads/${ad.id}`, "PATCH", { tools: { text: "openai-api" } });
await call(`/ads/${ad.id}/scenes/2/rework`, "POST", { note: "brighter" });
task = await until(async () => ((ad = await call(`/ads/${ad.id}`)).task?.status === "waiting" ? ad.task : null), "locked engine falls back");
ok(/locked/.test(task.error ?? ""), "locked OpenAI engine → copy and paste, with the reason");
r = await call("/tools", "PUT", { aiProvider: "bogus" });
ok(r.status === 400, "unknown app-wide engine refused");
ok(seen.length === 0, "free mode: the fake paid services were never called");
let paidState = await call("/media/paid");
ok(paidState.kling.ready === false && paidState.openaiImage.ready === false, "paid status: Kling and OpenAI not ready");
await stop(s);

// ================= 2. Paid switched on (fake servers only) =================
s = await start({
  ALLOW_PAID_MEDIA: "yes",
  ALLOW_PAID_AI: "yes",
  OPENAI_API_KEY: "sk-fake-test",
  OPENAI_BASE_URL: F,
  KLING_API_KEY: "kling-fake-test",
  KLING_BASE_URL: F,
  KLING_POLL_SECONDS: "1",
  IMAGE_MONTHLY_LIMIT: "2",
  KLING_MONTHLY_CLIPS: "1",
});
paidState = await call("/media/paid");
ok(paidState.openaiImage.ready && paidState.kling.ready, "paid status ready with keys + opt-in");

// The open scene-2 rework was copy-paste; retry it now that OpenAI is allowed.
ad = await call(`/ads/${ad.id}`);
await call(`/tasks/${ad.task.id}/retry`, "POST");
await until(async () => ((ad = await call(`/ads/${ad.id}`)).task === null ? ad : null), "OpenAI engine answers");
ok(ad.scenes[2].shot.camera === "macro, orbit" && seen.some((x) => x.path === "/v1/chat/completions" && x.auth === "Bearer sk-fake-test" && x.body.response_format?.type === "json_object"), "OpenAI text engine reworked scene 3 (JSON mode)");

r = await call(`/ads/${ad.id}/scenes/1/image`, "POST", {});
ok(r.status === 400 && /Confirm/.test(r.error), "paid image needs confirmation");
r = await call(`/ads/${ad.id}/scenes/1/image`, "POST", { confirmPaid: true });
const gen = seen.find((x) => x.path === "/v1/images/generations");
ok(r.assetId && gen?.body.size === "1024x1536" && gen.body.prompt.includes("grey hoodie") && gen.body.n === 1, "ChatGPT image generated (9:16 size, consistent character)", JSON.stringify(r));
ad = await call(`/ads/${ad.id}`);
ok(ad.scenes[1].image === r.assetId && ad.scenes[1].imageState === "todo", "generated image waits for review");
r = await call(`/ads/${ad.id}/scenes/2/image`, "POST", { confirmPaid: true });
ok(r.assetId, "second image ok");
r = await call(`/ads/${ad.id}/scenes/2/image`, "POST", { confirmPaid: true });
ok(r.status === 400 && /monthly limit/.test(r.error), "image monthly cap enforced");
ok(db.prepare("SELECT COUNT(*) n FROM paid_usage WHERE service = 'openai-image'").get().n === 2, "paid images logged");

// Kling clip
r = await call(`/ads/${ad.id}/scenes/0/clip`, "POST", {});
ok(r.status === 400 && /Confirm/.test(r.error), "Kling needs confirmation");
r = await call(`/ads/${ad.id}/scenes/0/clip`, "POST", { confirmPaid: true });
const sub = seen.find((x) => x.path === "/image-to-video/kling-2.6");
ok(r.clipId && sub.auth === "Bearer kling-fake-test" && sub.body.contents[1].type === "first_frame" && sub.body.contents[1].url === PNG.toString("base64") && sub.body.settings.duration === 5, "Kling: image-to-video with first frame and 5s", JSON.stringify(r));
ok(!/Duration:|Mode:/.test(sub.body.contents[0].text) && sub.body.contents[0].text.includes("Avoid:"), "Kling API prompt without copy-paste notes");
await until(async () => ((ad = await call(`/ads/${ad.id}`)).scenes[0].clip ? ad : null), "clip arrives", 40000);
ok(ad.scenes[0].clip && klingPolls >= 2 && (await call(`/ads/${ad.id}/clips`)).list[0].status === "done", "clip downloaded after polling");
r = await call(`/ads/${ad.id}/scenes/1/clip`, "POST", { confirmPaid: true });
ok(r.status === 400, "scene 2 clip refused (image not approved / cap)");
await call(`/ads/${ad.id}/scenes/1`, "PATCH", { imageState: "approved" });
r = await call(`/ads/${ad.id}/scenes/1/clip`, "POST", { confirmPaid: true });
ok(r.status === 400 && /monthly limit/.test(r.error), "Kling monthly cap enforced");
ad = await call(`/ads/${ad.id}/scenes/0`, "PATCH", { clipState: "approved" });

// ================= 3. Voice + MP4 through the video script =================
const voice = await upload(MP3, "audio/mpeg", "my voice");
r = await call(`/ads/${ad.id}/video`, "POST", { voiceAssetId: voice });
ok(r.scriptId > 0, "video script created from the ad");
let sc = await call(`/scripts/${r.scriptId}`);
ok(sc.format === "9:16" && sc.voiceAssetId === voice && sc.scenes[0].clip === ad.scenes[0].clip && sc.scenes.length === 3, "script has format, voice, clip per scene");
const same = await call(`/ads/${ad.id}/video`, "POST", {});
ok(same.scriptId === r.scriptId && (await call(`/scripts/${r.scriptId}`)).voiceAssetId === voice, "re-sync keeps the same script and voice");

const probe = (file) => {
  const out = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file], { encoding: "utf8" });
  return out.stdout.trim();
};
const renderOnce = async (scriptId) => {
  const rr = await call(`/scripts/${scriptId}/render`, "POST", { captions: true });
  const done = await until(async () => {
    const l = (await call(`/scripts/${scriptId}/renders`)).list;
    const x = l.find((y) => y.id === rr.renderId);
    return x && (x.status === "done" || x.status === "failed") ? x : null;
  }, "render", 120000);
  return done;
};
let rend = await renderOnce(r.scriptId);
ok(rend?.status === "done", "9:16 MP4 rendered with a Kling clip + images", rend?.error);
if (rend?.file) ok(probe(join(W, "data/assets", rend.file)) === "1080,1920", "9:16 output is 1080×1920");

await call(`/ads/${ad.id}`, "PATCH", { brief: { format: "16:9" } });
await call(`/ads/${ad.id}/video`, "POST", {});
rend = await renderOnce(r.scriptId);
ok(rend?.status === "done" && rend.file && probe(join(W, "data/assets", rend.file)) === "1920,1080", "16:9 output is 1920×1080", rend?.error);

// ================= 4. App-wide engine + cleanup =================
r = await call("/tools", "PUT", { aiProvider: "openai", defaults: { image: "gemini-image", video: "veo" } });
const prov = await call("/provider");
ok(r.ok && prov.name === "openai", "app-wide AI engine switched in the app");
tools = await call("/tools");
ok(tools.defaults.image === "gemini-image" && tools.defaults.video === "veo", "default tools saved");
await call("/tools", "PUT", { aiProvider: "" });
ok((await call("/provider")).name === "manual", "engine back to .env setting");

r = await call(`/ads/${ad.id}`, "DELETE");
ok(r.ok && (await call(`/ads/${ad.id}`)).status === 404, "ad deleted");
ok(db.prepare("SELECT COUNT(*) n FROM assets WHERE id = ?").get(img).n === 1, "its images stay in the Library");
ok(seen.every((x) => ["/v1/chat/completions", "/v1/images/generations", "/image-to-video/kling-2.6", "/tasks", "/files/clip.mp4"].includes(x.path)), "only the local fake was contacted");

await stop(s);
db.close();
fake.close();
console.log(`\n${pass} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
