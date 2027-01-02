// Phase 7 test: cast, post maker, repurpose + clip cutter, workflows, assistant, flow, text to speech.
// Everything paid runs against a LOCAL fake on 127.0.0.1. No real service is contacted, no key is real.
import "../auth-shim.mjs";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const PORT = 3096;
const FAKE = 3095;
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
const upload = async (bytes, mime, name) => {
  const r = await fetch(`${API}/assets?name=${encodeURIComponent(name)}&licence=own`, { method: "POST", headers: { "Content-Type": mime }, body: bytes });
  return (await r.json()).id;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, label, ms = 30000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(250);
  }
  ok(false, "timeout: " + label);
};
const probe = (file, what = "stream=width,height") =>
  spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", what, "-of", "csv=p=0", file], { encoding: "utf8" }).stdout.trim();
const hasAudio = (file) =>
  spawnSync("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_type", "-of", "csv=p=0", file], { encoding: "utf8" }).stdout.includes("audio");

// ---- Fixtures ----
const W = join(HERE, "work");
rmSync(W, { recursive: true, force: true });
mkdirSync(W, { recursive: true });
cpSync(join(ROOT, "prompts"), join(W, "prompts"), { recursive: true });
const PNG = readFileSync(join(HERE, "../p3/img1.png"));
const MP3 = readFileSync(join(HERE, "../p3/music.mp3"));
const longFile = join(W, "long.mp4");
spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=30:duration=20", "-f", "lavfi", "-i", "sine=frequency=440:duration=20", "-shortest", "-pix_fmt", "yuv420p", "-c:a", "aac", longFile], { stdio: "ignore" });
const LONG = readFileSync(longFile);
const wavFile = join(W, "tone.wav");
spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=300:duration=1", "-ar", "24000", "-ac", "1", wavFile], { stdio: "ignore" });
const WAV = readFileSync(wavFile);
const PCM = WAV.subarray(44);

// ---- Replies the "AI" gives (pasted, as in free copy-paste mode) ----
const shot = (s) => ({ subject: s, action: "sits", setting: "sunny window", camera: "close-up", lighting: "soft", mood: "cosy", motion: "", negative: "text" });
const PLAN = {
  hook: "5 signs your cat loves you",
  slides: [
    { heading: "5 signs your cat loves you", text: "Number 3 will melt you", shot: shot("the cat") },
    { heading: "Slow blinks", text: "A cat kiss. Blink back!", shot: shot("cat blinking") },
    { heading: "Follow for more", text: "Daily cat facts", shot: shot("cat waving") },
  ],
  captions: { "Instagram Carousel": "Does your cat do #3? 🐾", LinkedIn: "What my cat taught me about trust.", "X Thread": "short" },
  hashtags: ["#cats", "cat love", "catsofinstagram"],
  thread: ["1/ Cats show love quietly.", "2/ Slow blinks are cat kisses.", "3/ Follow for more."],
  altText: "A ginger cat by a sunny window",
};
const TRANSCRIPT = "0:00 Welcome back to the channel.\n0:05 Tonight's story is about the haunted well in my village.\n0:12 Nobody goes near it after dark.\n0:20 Except one boy, twenty years ago.";
const REP = {
  items: [
    { target: "short", title: "Well short", body: "[dark village] Nobody goes near the well after dark…" },
    { target: "linkedin", title: "Lesson", body: "Fear spreads faster than facts. A story from my village." },
    { target: "nonsense", title: "x", body: "ignored" },
  ],
  clips: [
    { start: "0:05", end: "0:12", title: "The well", why: "Strong hook" },
    { start: "bad", end: "0:20", title: "Broken", why: "" },
  ],
};
const DRAFTS = [
  { platform: "Instagram Post", title: "Chai", body: "Chai time ☕" },
  { platform: "LinkedIn", title: "Chai", body: "What chai taught me." },
  { platform: "Facebook", title: "Chai", body: "Chai lovers?" },
];

// ---- Fake OpenAI images + speech services ----
const seen = [];
const fake = createServer((req, res) => {
  const chunks = [];
  req
    .on("data", (d) => chunks.push(d))
    .on("end", () => {
      const raw = Buffer.concat(chunks);
      const u = new URL(req.url, F);
      let body = {};
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {}
      seen.push({ path: u.pathname, headers: req.headers, raw: raw.toString("latin1"), body });
      const json = (o, status = 200) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(o));
      };
      const p = u.pathname;
      if (p === "/v1/images/edits" || p === "/v1/images/generations") return json({ data: [{ b64_json: PNG.toString("base64") }] });
      if (p === "/cognitiveservices/v1") {
        res.writeHead(200, { "Content-Type": "audio/mpeg" });
        return res.end(MP3);
      }
      if (p === "/v1beta/interactions")
        return json({ id: "i1", outputs: [{ type: "audio", mime_type: "audio/l16;rate=24000", data: PCM.toString("base64") }] });
      if (p === "/text-to-speech") return json({ request_id: "s1", audios: [WAV.toString("base64")] });
      json({ error: { message: "fake: unknown " + p } }, 404);
    });
});
await new Promise((r) => fake.listen(FAKE, "127.0.0.1", r));

const safeEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e))
    if (/^(AI_PROVIDER|ALLOW_|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|OPENAI|KLING|AZURE|SARVAM|TTS_|IMAGE_MONTHLY|GOOGLE|LINKEDIN|META|GRAPH|YOUTUBE|RUPLOAD|APP_SECRET|WORKFLOW)/i.test(k)) delete e[k];
  return e;
};
function start(env) {
  const child = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
    cwd: W,
    env: { ...safeEnv(), PORT: String(PORT), AI_PROVIDER: "manual", WORKFLOW_CHECK_MS: "300", ...env },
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
const paste = async (taskId, reply) => call(`/tasks/${taskId}/reply`, "POST", { reply: "Here you go:\n```json\n" + JSON.stringify(reply) + "\n```" });
const waitingTask = async (kind) =>
  until(() => db.prepare("SELECT * FROM ai_tasks WHERE kind = ? AND status = 'waiting' ORDER BY id DESC LIMIT 1").get(kind), `${kind} task waits`);

// ================= 1. Free mode =================
let s = await start({});
ok(s.log().includes("version 8"), "migrates to version 8");
const db = new DatabaseSync(join(W, "data/studio.db"));

// ---- Cast ----
let r = await call("/cast", "POST", { name: "Mishti" });
ok(r.status === 400 && /Describe/.test(r.error), "cast member needs a description");
r = await call("/cast", "POST", { name: "Mishti", description: "a ginger cat", refUrl: "http://example.com/a.png" });
ok(r.status === 400 && /https/.test(r.error), "reference link must be https");
const ref = await upload(PNG, "image/png", "mishti front");
const cat = await call("/cast", "POST", { name: "Mishti", kind: "character", description: "a small ginger tabby cat with white paws and a red collar", refs: [ref, ref, 99999].slice(0, 2) });
ok(cat.id && cat.refs.length === 1 && cat.refs[0] === ref, "cast member saved, duplicate refs removed");
r = await call("/cast", "POST", { name: "X", description: "y", refs: [99999] });
ok(r.status === 400, "unknown reference picture refused");
r = await call(`/assets/${ref}`, "DELETE");
ok(r.status === 400 && /Mishti/.test(r.error), "a reference picture can't be deleted while used");
const upd = await call(`/cast/${cat.id}`, "PUT", { notes: "always the red collar" });
ok(upd.notes === "always the red collar" && upd.description.includes("ginger"), "cast member edited, rest kept");

// ---- Post maker ----
r = await call("/posts", "POST", { brief: { topic: "" } });
ok(r.status === 400, "post needs a topic");
let post = await call("/posts", "POST", { brief: { topic: "5 signs your cat loves you", kind: "carousel", slides: 3, language: "Hinglish", platforms: ["Instagram Carousel", "LinkedIn", "X Thread", "Bogus"] }, characterId: cat.id });
ok(post.id && post.brief.platforms.length === 3 && post.brief.format === "4:5" && post.ideaId, "post created with its own idea, unknown platform dropped");
let task = await waitingTask("post-plan");
ok(task.prompt.includes("5 signs your cat loves you") && task.prompt.includes("Hinglish") && task.prompt.includes("ginger tabby") && task.prompt.includes("3 slides"), "plan prompt has topic, language, cast description");
r = await call(`/tasks/${task.id}/reply`, "POST", { reply: "nope" });
ok(r.status === 400, "unreadable plan refused");
await paste(task.id, PLAN);
post = await call(`/posts/${post.id}`);
ok(post.slides.length === 3 && post.plan.hashtags.join(",") === "cats,catlove,catsofinstagram" && post.title === PLAN.hook, "plan saved: slides, clean hashtags, title");
ok(post.plan.captions.LinkedIn.includes("trust") && post.task === null, "captions per platform");
post = await call(`/posts/${post.id}/slides/1`, "PATCH", { heading: "Slow blinks = kisses" });
ok(post.slides[1].heading === "Slow blinks = kisses", "slide edited");
r = await call(`/posts/${post.id}/slides/9`, "PATCH", { heading: "x" });
ok(r.status === 404, "missing slide is 404");
r = await call(`/posts/${post.id}/slides/0/prompt?tool=midjourney`);
ok(r.prompt.includes("ginger tabby") && r.prompt.includes("--ar 4:5"), "slide picture prompt uses the cast and the tool's format");
r = await call(`/posts/${post.id}/slides/0/image`, "POST", { confirmPaid: true });
ok(r.status === 400 && /ALLOW_PAID_MEDIA/.test(r.error), "in-app slide image locked in free mode");
post = await call(`/posts/${post.id}/slides/0`, "PATCH", { image: ref });
post = await call(`/posts/${post.id}/render`, "POST");
const rendered = post.slides.map((x) => x.rendered);
ok(rendered.every(Boolean), "all slides rendered (free, ffmpeg)", JSON.stringify(post));
const file0 = db.prepare("SELECT file FROM assets WHERE id = ?").get(rendered[0])?.file;
if (file0) ok(probe(join(W, "data/assets", file0)) === "1080,1350", "4:5 slide is 1080×1350");
r = await call(`/posts/${post.id}/drafts`, "POST");
ok(r.created === 3, "drafts made for 3 platforms", JSON.stringify(r));
const xd = db.prepare("SELECT body, assetId FROM drafts WHERE ideaId = ? AND platform = 'X Thread'").get(post.ideaId);
ok(xd.body.includes("---") && xd.body.includes("Slow blinks"), "X Thread draft is the thread");
const igd = db.prepare("SELECT body, assetId FROM drafts WHERE ideaId = ? AND platform = 'Instagram Carousel'").get(post.ideaId);
ok(igd.body.includes("#cats") && igd.body.includes("Slide 2:") && igd.assetId === rendered[0], "carousel draft: caption, hashtags, slide list, cover attached");
post = await call(`/posts/${post.id}/rework`, "POST", { note: "more Hindi" });
task = await waitingTask("post-plan");
ok(task.prompt.includes("Previous version") && task.prompt.includes("more Hindi"), "rework prompt has the old slides and the note");

// ---- Repurpose ----
r = await call("/repurpose", "POST", { source: { kind: "text", text: "short" }, targets: ["short"] });
ok(r.status === 400, "too-short text refused");
r = await call("/repurpose", "POST", { source: { kind: "text", text: TRANSCRIPT }, targets: [] });
ok(r.status === 400, "needs a format");
let rep = await call("/repurpose", "POST", { source: { kind: "text", text: TRANSCRIPT, title: "Haunted well" }, targets: ["short", "linkedin", "bogus"], language: "Hindi" });
ok(rep.id && rep.targets.join() === "short,linkedin" && rep.ideaId, "repurpose started with an idea");
task = await waitingTask("repurpose");
ok(task.prompt.includes("haunted well") && task.prompt.includes('"linkedin"') && task.prompt.includes("Hindi") && task.prompt.includes("mm:ss"), "prompt: source, formats, language, clip request (timestamps found)");
await paste(task.id, REP);
rep = await call(`/repurpose/${rep.id}`);
ok(rep.result.items.length === 2 && rep.result.clips.length === 1, "pieces saved; unknown target and broken clip dropped");
ok(db.prepare("SELECT COUNT(*) n FROM drafts WHERE ideaId = ?").get(rep.ideaId).n === 2, "pieces became drafts");
const rep2 = await call("/repurpose", "POST", { source: { kind: "post", id: post.id }, targets: ["newsletter"] });
task = await waitingTask("repurpose");
ok(rep2.ideaId === post.ideaId && task.prompt.includes("Slow blinks") && task.prompt.includes("no timestamps"), "a post can be repurposed (same idea, no clips)");
const lst = await call("/repurpose");
ok(lst.list.length === 2 && lst.targets.podcast.platform === "Podcast", "repurpose list + formats");

// ---- Clip cutter ----
const long = await upload(LONG, "video/mp4", "long video");
r = await call("/clips/cut", "POST", { assetId: long, segments: [{ start: "0:10", end: "0:05" }] });
ok(r.status === 400 && /end must be after/.test(r.error), "end before start refused");
r = await call("/clips/cut", "POST", { assetId: long, segments: [{ start: "0:30", end: "0:40" }] });
ok(r.status === 400 && /after the video ends/.test(r.error), "part after the end refused");
r = await call("/clips/cut", "POST", { assetId: long, format: "9:16", segments: [{ start: "0:02", end: "0:06", title: "Hook" }, { start: "12", end: "15.5", title: "End" }] });
ok(r.assetIds?.length === 2, "two clips cut", JSON.stringify(r));
if (r.assetIds) {
  const f = db.prepare("SELECT file FROM assets WHERE id = ?").get(r.assetIds[0]).file;
  const p = join(W, "data/assets", f);
  ok(probe(p) === "1080,1920" && hasAudio(p), "clip is 9:16 1080×1920 with sound");
  const d = Number(probe(p, "format=duration").split(",")[0] || spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p], { encoding: "utf8" }).stdout);
  ok(d > 3.5 && d < 4.6, "clip length matches the part", String(d));
}

// ---- Workflows ----
r = await call("/workflows", "POST", { name: "Bad", steps: [{ type: "approve" }] });
ok(r.status === 400 && /approve/.test(r.error), "workflows can't approve");
r = await call("/workflows", "POST", { name: "", steps: [{ type: "note" }] });
ok(r.status === 400, "workflow needs a name");
const wf = await call("/workflows", "POST", {
  name: "Chai day",
  trigger: { type: "manual" },
  steps: [{ type: "new-idea", options: { text: "Chai lovers guide" } }, { type: "write-drafts" }, { type: "schedule" }, { type: "note", options: { text: "Review in Publish" } }],
});
ok(wf.id && wf.steps.length === 4, "workflow saved");
let run = await call(`/workflows/${wf.id}/run`, "POST");
ok(run.id, "run started");
r = await call(`/workflows/${wf.id}/run`, "POST");
ok(r.status === 400 && /already running/.test(r.error), "no second run while one is going");
run = await until(async () => ((run = await call(`/workflow-runs/${run.id}`)).status === "waiting" ? run : null), "run waits for drafts");
ok(run.step === 1 && run.waitKind === "task" && run.ctx.ideaId, "run waits at the drafts step");
task = await waitingTask("drafts");
ok(task.prompt.includes("Chai lovers guide"), "drafts prompt has the idea");
await paste(task.id, DRAFTS);
run = await until(async () => ((run = await call(`/workflow-runs/${run.id}`)).status === "done" || run.status === "failed" ? run : null), "run finishes");
ok(run?.status === "done", "run done", JSON.stringify(run));
ok(run?.log.some((l) => /Scheduled 3 draft/.test(l.text)) && run.log.some((l) => /Review in Publish/.test(l.text)), "run scheduled drafts and left the note");
const sched = db.prepare("SELECT s.date, s.time FROM schedule s JOIN drafts d ON d.id = s.draftId WHERE d.ideaId = ? ORDER BY s.date").all(run.ctx.ideaId);
const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString("en-CA");
ok(sched.length === 3 && sched[0].date >= tomorrow && sched[0].date === sched[1].date && sched[2].date > sched[1].date, "at most 2 a day, from tomorrow", JSON.stringify(sched));
ok(db.prepare("SELECT COUNT(*) n FROM drafts WHERE ideaId = ? AND status != 'draft'").get(run.ctx.ideaId).n === 0, "nothing approved or posted by the workflow");

const wfIdea = await call("/workflows", "POST", { name: "On idea", enabled: true, trigger: { type: "idea-added" }, steps: [{ type: "note", options: { text: "got it" } }] });
await call("/ideas", "POST", { text: "A new idea" });
const ideaRun = await until(() => db.prepare("SELECT * FROM workflow_runs WHERE workflowId = ? AND status = 'done'").get(wfIdea.id), "idea-added run");
ok(ideaRun && ideaRun.source === "idea added" && JSON.parse(ideaRun.ctx).ideaId, "‘idea added’ trigger runs with the idea");
const wfDaily = await call("/workflows", "POST", { name: "Daily", enabled: true, trigger: { type: "daily", time: "00:00" }, steps: [{ type: "note", options: { text: "daily" } }] });
await until(() => db.prepare("SELECT * FROM workflow_runs WHERE workflowId = ? AND status = 'done'").get(wfDaily.id), "daily run");
await sleep(1200);
ok(db.prepare("SELECT COUNT(*) n FROM workflow_runs WHERE workflowId = ?").get(wfDaily.id).n === 1, "daily trigger runs once a day");
const wfFail = await call("/workflows", "POST", { name: "No ideas", steps: [{ type: "write-drafts" }] });
run = await call(`/workflows/${wfFail.id}/run`, "POST");
run = await until(async () => ((run = await call(`/workflow-runs/${run.id}`)).status === "failed" ? run : null), "failing run");
ok(/No idea yet/.test(run?.error ?? ""), "a step without an idea fails clearly");
const info = await call("/workflows");
ok(info.templates.length >= 3 && info.steps["make-ad"].options.length > 0 && info.runs.length >= 3, "templates, step catalogue, runs");

// ---- Assistant ----
r = await call("/chat", "POST", { text: " " });
ok(r.status === 400, "empty message refused");
let chat = await call("/chat", "POST", { text: "Make a carousel about chai and add an idea" });
ok(chat.list.length === 2 && chat.list[1].text === "…" && chat.list[1].taskId, "message saved, reply pending");
task = await waitingTask("chat");
ok(task.prompt.includes("Chai lovers guide") && task.prompt.includes("workflow #") && task.prompt.includes("Make a carousel about chai"), "chat prompt has the app context and the message");
await paste(task.id, {
  reply: "Sure! Here's the plan.",
  actions: [
    { tool: "add_idea", args: { text: "Chai vs coffee for students", language: "Hinglish" }, label: "Add the idea" },
    { tool: "make_post", args: { topic: "Chai around India", kind: "carousel", slides: 4 }, label: "Plan the carousel" },
    { tool: "publish_now", args: {}, label: "Post it" },
    { tool: "start_agent_team", args: { ideaId: 99999 }, label: "Team on a missing idea" },
    { tool: "score_ideas", args: {}, label: "Score ideas" },
  ],
});
chat = await call("/chat");
let m = chat.list[1];
ok(m.text === "Sure! Here's the plan." && m.actions.length === 4 && !m.actions.some((a) => a.tool === "publish_now"), "reply + actions; unknown tool dropped");
ok(db.prepare("SELECT COUNT(*) n FROM ideas WHERE text = 'Chai vs coffee for students'").get().n === 0, "nothing runs before you click");
m = await call(`/chat/${m.id}/actions`, "POST", { index: 0 });
ok(m.actions[0].state === "done" && m.actions[0].link === "ideas", "clicked action ran");
ok(db.prepare("SELECT COUNT(*) n FROM ideas WHERE text = 'Chai vs coffee for students'").get().n === 1, "idea added by the action");
m = await call(`/chat/${m.id}/skip`, "POST", { index: 2 });
ok(m.actions[2].state === "skipped", "action skipped");
m = await call(`/chat/${m.id}/actions`, "POST", {});
ok(m.actions[1].state === "done" && /post-maker#\d+/.test(m.actions[1].link), "Do all: post started with a link");
const team = m.actions.find((a) => a.tool === "start_agent_team");
ok(team.state === "skipped", "skipped action not run");
const score = m.actions.find((a) => a.tool === "score_ideas");
ok(score.state === "done" && /copy-paste/.test(score.result), "scoring in copy-paste mode points to Ideas");
chat = await call("/chat", "POST", { text: "Start the team on idea 99999" });
task = await waitingTask("chat");
await paste(task.id, { reply: "OK", actions: [{ tool: "start_agent_team", args: { ideaId: 99999 }, label: "Go" }] });
m = (await call("/chat")).list.at(-1);
m = await call(`/chat/${m.id}/actions`, "POST", { index: 0 });
ok(m.actions[0].state === "failed" && /not found/i.test(m.actions[0].result), "a failing action says why");
r = await call("/chat", "DELETE");
ok(r.ok && (await call("/chat")).list.length === 0, "chat cleared");

// ---- Flow ----
const flow = await call("/flow");
ok(flow.lanes?.length === 3 && flow.lanes[0].nodes.length === 6, "flow has 3 lanes");
const node = (id) => flow.lanes.flatMap((l) => l.nodes).find((n) => n.id === id);
ok(node("tasks").needsYou >= 1 && node("posts").count >= 2 && node("cast").count === 1 && node("scheduled").count === 3, "flow counts", JSON.stringify(flow.lanes));
ok(flow.items.some((i) => i.state === "you" && i.kind === "task") && flow.items.some((i) => i.kind === "drafts"), "attention list has what needs you");
ok(flow.items.some((i) => i.state === "failed" && i.kind === "workflow-run"), "failed workflow run listed");

// ---- Text to speech: locked in free mode ----
const tts = await call("/media/tts");
ok(tts.services.length === 3 && tts.services.every((x) => !x.ready && /ALLOW_PAID_MEDIA/.test(x.reason)), "all speech services locked");
ok(tts.voices.azure.some((v) => v.id === "hi-IN-SwaraNeural") && tts.voices.sarvam.length > 0, "Hindi voices listed");
const sc = await call("/scripts", "POST", { title: "Voice test", script: "Namaste dosto. Aaj ki kahani darawni hai." });
await call(`/scripts/${sc.id}`, "PUT", { scenes: [{ narration: "Namaste dosto. Aaj ki kahani darawni hai.", seconds: 4 }] });
r = await call(`/scripts/${sc.id}/voice/service`, "POST", { service: "azure", voice: "hi-IN-SwaraNeural", confirmPaid: true });
ok(r.status === 400 && /ALLOW_PAID_MEDIA/.test(r.error), "speech refused in free mode");
await stop(s);

// ================= 2. Paid mode against the local fake =================
s = await start({
  ALLOW_PAID_MEDIA: "yes",
  OPENAI_API_KEY: "fake-openai",
  OPENAI_BASE_URL: F,
  AZURE_SPEECH_KEY: "fake-azure",
  AZURE_SPEECH_BASE_URL: F,
  GEMINI_API_KEY: "fake-gemini",
  GEMINI_BASE_URL: F,
  SARVAM_API_KEY: "fake-sarvam",
  SARVAM_BASE_URL: F,
  TTS_MONTHLY_CHARS: "100",
});
r = await call(`/scripts/${sc.id}/voice/service`, "POST", { service: "azure", voice: "hi-IN-SwaraNeural" });
ok(r.status === 400 && /Confirm/.test(r.error), "speech needs a confirm click");
const before = seen.length;
r = await call(`/scripts/${sc.id}/voice/service`, "POST", { service: "azure", voice: "hi-IN-SwaraNeural", confirmPaid: true });
const az = seen.slice(before).find((x) => x.path === "/cognitiveservices/v1");
ok(r.assetId && az?.headers["ocp-apim-subscription-key"] === "fake-azure" && az.raw.includes("hi-IN-SwaraNeural") && az.raw.includes("Namaste"), "Azure voice made (SSML, key header)", JSON.stringify(r));
ok(db.prepare("SELECT voiceAssetId FROM scripts WHERE id = ?").get(sc.id).voiceAssetId === r.assetId, "voice set on the script");
r = await call(`/scripts/${sc.id}/voice/service`, "POST", { service: "gemini-tts", voice: "Kore", style: "spooky whisper", confirmPaid: true });
const gm = seen.at(-1);
ok(r.assetId && gm.path === "/v1beta/interactions" && gm.headers["x-goog-api-key"] === "fake-gemini" && JSON.stringify(gm.body).includes("spooky whisper"), "Gemini voice made (PCM wrapped as WAV)", JSON.stringify(r));
const gfile = db.prepare("SELECT file, mime FROM assets WHERE id = ?").get(r.assetId);
ok(gfile?.mime === "audio/mpeg", "speech saved as one MP3");
r = await call(`/scripts/${sc.id}/voice/service`, "POST", { service: "sarvam", voice: "shubh", confirmPaid: true });
ok(r.status === 400 && /TTS_MONTHLY_CHARS/.test(r.error), "monthly character cap stops the third call");
ok(db.prepare("SELECT COUNT(*) n FROM paid_usage WHERE service IN ('azure-tts','gemini-tts')").get().n === 2, "speech usage logged");

// OpenAI image with the cast's reference picture → edits endpoint
r = await call(`/posts/${post.id}/slides/2/image`, "POST", { confirmPaid: true, service: "openai" });
const ed = seen.at(-1);
ok(r.slides?.[2]?.image && ed.path === "/v1/images/edits" && ed.raw.includes('name="image[]"') && ed.raw.includes("gpt-image-2.6-sunburst") && ed.headers.authorization === "Bearer fake-openai", "slide image sent with the reference picture (edits)", JSON.stringify(r).slice(0, 200));
ok(ed.raw.includes("1024x1536") || ed.raw.includes("1024x1280") || ed.raw.includes("size"), "size sent");

// Ad with the cast: style guide takes the description, image gets the reference
let ad = await call("/ads", "POST", { brief: { product: "Mishti treats", idea: "The cat finds the treat" }, characterId: cat.id });
ok(ad.characterId === cat.id && ad.style.character.includes("ginger tabby"), "ad created with the cast in its style guide");
task = await waitingTask("ad-script");
ok(task.prompt.includes("ginger tabby"), "ad script prompt names the cast");
await paste(task.id, { title: "Treat", hook: "h", lines: ["Mishti smells something", "Treat time!"], cta: "Buy", why: "", style: { look: "cute", character: "a black dog" } });
ad = await call(`/ads/${ad.id}`);
ok(ad.style.character.includes("ginger tabby") && !ad.style.character.includes("dog"), "cast wins over the AI's own character");
ad = await call(`/ads/${ad.id}`, "PATCH", { characterId: null });
ok(ad.characterId === null, "cast removed from the ad");

const paths = [...new Set(seen.map((x) => x.path))];
ok(paths.every((p) => ["/v1/images/edits", "/cognitiveservices/v1", "/v1beta/interactions", "/text-to-speech"].includes(p)), "only the local fake was contacted", paths.join());

await stop(s);
db.close();
fake.close();
console.log(`\n${pass} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
