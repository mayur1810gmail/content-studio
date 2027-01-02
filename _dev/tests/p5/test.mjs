// Phase 5 publishing test against a LOCAL fake of Google/YouTube, Meta and LinkedIn. Nothing real is contacted.
import "../auth-shim.mjs";
import { spawn } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const PORT = 3092;
const FAKE = 3091;
const API = `http://127.0.0.1:${PORT}/api`;
let pass = 0, failures = 0;
const ok = (c, label, extra = "") => {
  c ? pass++ : failures++;
  console.log(`${c ? "PASS" : "FAIL"} ${label}${!c && extra ? " → " + extra : ""}`);
};
const call = async (path, method = "GET", body, raw = false) => {
  const r = await fetch(API + path, { method, redirect: "manual", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  if (raw) return r;
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...(Array.isArray(j) ? { list: j } : j) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, label, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(250); }
  ok(false, "timeout: " + label);
};

// ---- Fake platforms ----
const seen = [];
let igPolls = 0;
const fake = createServer((req, res) => {
  const chunks = [];
  req.on("data", (d) => chunks.push(d)).on("end", () => {
    const body = Buffer.concat(chunks);
    const u = new URL(req.url, `http://127.0.0.1:${FAKE}`);
    seen.push({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: req.headers, size: body.length, text: body.toString("utf8").slice(0, 2000) });
    const json = (o, status = 200, headers = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(o)); };
    const p = u.pathname;
    if (p === "/token") {
      const f = new URLSearchParams(body.toString());
      if (f.get("grant_type") === "authorization_code") return f.get("code_verifier") ? json({ access_token: "yt-access-1", refresh_token: "yt-refresh", expires_in: 1 }) : json({ error: "invalid_request", error_description: "no PKCE" }, 400);
      if (f.get("grant_type") === "refresh_token") return json({ access_token: "yt-access-2", expires_in: 3600 });
    }
    if (p === "/youtube/v3/channels") return json({ items: [{ id: "UC1", snippet: { title: "Raat Ki Kahani" } }] });
    if (p === "/upload/youtube/v3/videos" && req.method === "POST") return json({}, 200, { Location: `http://127.0.0.1:${FAKE}/upload-session/abc` });
    if (p === "/upload-session/abc") return json({ id: "vid123" });
    if (p === "/youtube/v3/videos") return json({ items: [{ statistics: { viewCount: "1500", likeCount: "90", commentCount: "7" } }] });
    if (p === "/oauth/v2/accessToken") return json({ access_token: "li-access", expires_in: 5184000 });
    if (p === "/v2/userinfo") return json({ sub: "abc123", name: "Test Creator" });
    if (p === "/rest/posts") return json({}, 201, { "x-restli-id": "urn:li:share:999" });
    if (p.startsWith("/v25.0/111") && p.endsWith("/feed")) return json({ id: "111_555" });
    if (p === "/v25.0/111/videos") return json({ id: "fbvid1" });
    if (p === "/v25.0/111") return u.searchParams.get("access_token") === "EAAGoodPageToken-1234567890" ? json({ name: "Horror Page" }) : json({ error: { message: "Invalid OAuth access token." } }, 400);
    if (p === "/v25.0/222") return json({ username: "raat.ki.kahani" });
    if (p === "/v25.0/222/media") return json({ id: "cont1" });
    if (p === "/ig-api-upload/v25.0/cont1") return json({ success: true });
    if (p === "/v25.0/cont1") return json({ status_code: ++igPolls < 2 ? "IN_PROGRESS" : "FINISHED" });
    if (p === "/v25.0/222/media_publish") return json({ id: "igmedia1" });
    if (p === "/v25.0/igmedia1") return u.searchParams.get("fields") === "permalink" ? json({ permalink: "https://www.instagram.com/reel/XYZ/" }) : json({ like_count: 40, comments_count: 3 });
    if (p === "/v25.0/igmedia1/insights") return json({ data: [{ name: "views", values: [{ value: 800 }] }, { name: "saved", values: [{ value: 12 }] }] });
    json({ error: { message: "fake: unknown " + p } }, 404);
  });
});
await new Promise((r) => fake.listen(FAKE, "127.0.0.1", r));
const F = `http://127.0.0.1:${FAKE}`;

const safeEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(AI_PROVIDER|ALLOW_|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|GOOGLE|LINKEDIN|META|GRAPH|YOUTUBE|RUPLOAD|APP_SECRET)/i.test(k)) delete e[k];
  return e;
};
const BASE_ENV = {
  AI_PROVIDER: "manual",
  GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gsecret", GOOGLE_AUTH_BASE: F, GOOGLE_TOKEN_URL: `${F}/token`, YOUTUBE_API_BASE: F,
  LINKEDIN_CLIENT_ID: "lid", LINKEDIN_CLIENT_SECRET: "lsecret", LINKEDIN_OAUTH_BASE: F, LINKEDIN_API_BASE: F,
  GRAPH_API_BASE: F, GRAPH_VIDEO_BASE: F, RUPLOAD_BASE: F, PUBLISH_POLL_MS: "50",
};
const W = join(HERE, "work");
rmSync(W, { recursive: true, force: true });
mkdirSync(W, { recursive: true });
cpSync(join(ROOT, "prompts"), join(W, "prompts"), { recursive: true });
function start(env) {
  const child = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], { cwd: W, env: { ...safeEnv(), PORT: String(PORT), ...env } });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  return new Promise((resolve, reject) => {
    const t = setInterval(() => log.includes("API on") && (clearInterval(t), resolve({ child, log: () => log })), 100);
    setTimeout(() => reject(new Error(log)), 60000);
  });
}
const stop = (s) => new Promise((r) => (s.child.on("exit", r), s.child.kill()));

// ---- 1. Publishing OFF ----
let s = await start(BASE_ENV);
ok(/version [67]/.test(s.log()), "migrates to version 6+");
const db = new DatabaseSync(join(W, "data/studio.db"));
const idea = Number(db.prepare("INSERT INTO ideas (text, status) VALUES ('2am office', 'drafted')").run().lastInsertRowid);
const mk = (platform, status = "approved", body = "Raat ke 2 baje… #horror #hindi") =>
  Number(db.prepare("INSERT INTO drafts (ideaId, platform, title, body, status) VALUES (?, ?, 'Raat 2 Baje', ?, ?)").run(idea, platform, body, status).lastInsertRowid);
const yt = mk("YouTube Short"), ig = mk("Instagram Post"), fb = mk("Facebook"), li = mk("LinkedIn"), x = mk("X Thread"), story = mk("Instagram Story"), draftOnly = mk("LinkedIn", "draft");
// A rendered video for the idea (auto-picked as media).
mkdirSync(join(W, "data/assets"), { recursive: true });
copyFileSync(join(HERE, "../p3/music.mp3"), join(W, "data/assets/v.mp4"));
const asset = Number(db.prepare("INSERT INTO assets (ideaId, file, kind, name, mime, licence) VALUES (?, 'v.mp4', 'video', 'Render', 'video/mp4', 'own')").run(idea).lastInsertRowid);
const script = Number(db.prepare("INSERT INTO scripts (title, script, ideaId) VALUES ('S', 'x', ?)").run(idea).lastInsertRowid);
db.prepare("INSERT INTO renders (scriptId, status, assetId) VALUES (?, 'done', ?)").run(script, asset);

let st = await call("/publish/status");
ok(st.allowed === false && st.connections.length === 3 && st.connections.every((c) => !c.connected), "status: off, nothing connected");
let q = await call("/publish/queue");
const item = (id) => q.list.find((i) => i.draftId === id);
ok(item(yt).problem?.includes("Connect YouTube"), "queue says connect first");
ok(item(yt).media?.auto === true && item(yt).media.id === asset, "latest render auto-picked as video");
ok(item(story).target === null && item(story).problem.includes("yourself"), "story = post yourself");
ok(item(x).target === "x-intent" && item(x).problem === null, "X = open in X");
let r = await call(`/drafts/${yt}/publish`, "POST", { confirm: true });
ok(r.status === 400 && /ALLOW_PUBLISHING/.test(r.error), "publish refused while publishing is off");

// ---- Connect YouTube (OAuth + PKCE) ----
const startRes = await call("/connect/youtube/start", "GET", undefined, true);
const loc = new URL(startRes.headers.get("location"));
ok(startRes.status === 302 && loc.pathname === "/o/oauth2/v2/auth" && loc.searchParams.get("code_challenge_method") === "S256", "YouTube sign-in redirect with PKCE");
ok(loc.searchParams.get("redirect_uri") === `http://127.0.0.1:${PORT}/api/connect/youtube/callback`, "redirect back to this computer");
let cb = await fetch(`${API}/connect/youtube/callback?code=c1&state=wrong`);
ok(cb.status === 400 && (await cb.text()).includes("expired"), "bad state refused");
cb = await fetch(`${API}/connect/youtube/callback?code=c1&state=${loc.searchParams.get("state")}`);
ok(cb.status === 200 && (await cb.text()).includes("Raat Ki Kahani"), "YouTube connected");
cb = await fetch(`${API}/connect/youtube/callback?code=c1&state=${loc.searchParams.get("state")}`);
ok(cb.status === 400, "state can't be reused");
const secret = db.prepare("SELECT secret FROM connections WHERE platform = 'youtube'").get().secret;
ok(!secret.includes("yt-refresh") && !secret.includes("yt-access"), "tokens encrypted in the database");
st = await call("/publish/status");
ok(!JSON.stringify(st).includes("yt-"), "tokens never sent to the browser");

// ---- Connect LinkedIn + Meta ----
const l = new URL((await call("/connect/linkedin/start", "GET", undefined, true)).headers.get("location"));
ok(l.searchParams.get("scope").includes("w_member_social"), "LinkedIn asks to post");
cb = await fetch(`${API}/connect/linkedin/callback?code=c2&state=${l.searchParams.get("state")}`);
ok(cb.status === 200, "LinkedIn connected");
r = await call("/connect/meta", "POST", { pageId: "111", igUserId: "222", token: "bad-token-1234567890xx" });
ok(r.status === 502 && /Invalid OAuth/.test(r.error), "bad Meta token refused");
r = await call("/connect/meta", "POST", { pageId: "abc", token: "x" });
ok(r.status === 400, "bad page id refused");
r = await call("/connect/meta", "POST", { pageId: "111", igUserId: "222", token: "EAAGoodPageToken-1234567890" });
ok(r.name === "Horror Page + @raat.ki.kahani", "Meta connected", JSON.stringify(r));
ok(seen.filter((x) => /upload|media|feed|posts|videos$/.test(x.path) && x.method === "POST").length === 0, "nothing posted while off");
await stop(s);

// ---- 2. Publishing ON ----
s = await start({ ...BASE_ENV, ALLOW_PUBLISHING: "yes" });
r = await call(`/drafts/${yt}/publish`, "POST", {});
ok(r.status === 400 && /Confirm/.test(r.error), "unconfirmed publish refused");
r = await call(`/drafts/${draftOnly}/publish`, "POST", { confirm: true });
ok(r.status === 400 && /Approve/.test(r.error), "unapproved draft refused");
r = await call(`/drafts/${x}/publish`, "POST", { confirm: true });
ok(r.status === 400 && /paid/.test(r.error), "X is never posted by API");
r = await call(`/drafts/${yt}/publish`, "POST", { confirm: true, privacy: "public-ish" });
ok(r.status === 400, "bad privacy refused");

const done = async (id) => until(async () => {
  const l = (await call(`/drafts/${id}/publications`)).list;
  return l?.[0] && ["published", "failed"].includes(l[0].status) ? l[0] : null;
}, "publication " + id);

r = await call(`/drafts/${yt}/publish`, "POST", { confirm: true });
let pub = await done(yt);
ok(pub.status === "published" && pub.url === "https://www.youtube.com/shorts/vid123", "YouTube published", pub.error);
const ytInit = seen.find((x) => x.path === "/upload/youtube/v3/videos");
const meta = JSON.parse(ytInit.text);
ok(meta.status.privacyStatus === "private" && meta.snippet.title === "Raat 2 Baje" && meta.snippet.tags.includes("horror"), "private by default, title and tags");
ok(ytInit.headers.authorization === "Bearer yt-access-2", "expired token refreshed first");
ok(seen.find((x) => x.path === "/upload-session/abc")?.size > 1000, "video bytes uploaded");
r = await call(`/drafts/${yt}/publish`, "POST", { confirm: true });
ok(r.status === 400, "never published twice");
const d = db.prepare("SELECT status, url, posted FROM drafts WHERE id = ?").get(yt);
ok(d.status === "posted" && d.url.includes("vid123") && d.posted, "draft marked posted with link");

await call(`/drafts/${ig}/publish`, "POST", { confirm: true });
pub = await done(ig);
ok(pub.status === "published" && pub.url === "https://www.instagram.com/reel/XYZ/", "Instagram Reel published", pub.error);
const c = seen.find((x) => x.path === "/v25.0/222/media");
ok(c.query.media_type === "REELS" && c.query.upload_type === "resumable", "resumable Reel container");
const up = seen.find((x) => x.path === "/ig-api-upload/v25.0/cont1");
ok(up.headers.authorization.startsWith("OAuth ") && up.headers.offset === "0" && Number(up.headers.file_size) === up.size, "file uploaded with offset and size");
ok(igPolls >= 2, "waited for Instagram to finish processing");

await call(`/drafts/${fb}/publish`, "POST", { confirm: true });
pub = await done(fb);
ok(pub.status === "published" && pub.remoteId === "111_555", "Facebook text post", pub.error);
await call(`/drafts/${li}/publish`, "POST", { confirm: true });
pub = await done(li);
ok(pub.status === "published" && pub.url.includes("urn:li:share:999"), "LinkedIn post", pub.error);
const lp = seen.find((x) => x.path === "/rest/posts");
ok(JSON.parse(lp.text).author === "urn:li:person:abc123" && lp.headers["linkedin-version"], "LinkedIn author and version header");

// Facebook with a chosen video
const fb2 = mk("Facebook");
r = await call(`/drafts/${fb2}/media`, "PUT", { assetId: 99999 });
ok(r.status === 400, "unknown media refused");
await call(`/drafts/${fb2}/media`, "PUT", { assetId: asset });
await call(`/drafts/${fb2}/publish`, "POST", { confirm: true });
pub = await done(fb2);
ok(pub.status === "published" && seen.some((x) => x.path === "/v25.0/111/videos" && x.size > 1000), "Facebook video upload", pub.error);

// ---- Sync numbers ----
r = await call("/publish/sync", "POST");
ok(r.updated === 2, "numbers synced for YouTube + Instagram", JSON.stringify(r));
const posts = (await call("/analytics/posts")).list;
ok(posts.find((p) => p.id === yt)?.views === 1500 && posts.find((p) => p.id === ig)?.saves === 12, "synced numbers in analytics");

// ---- Auto-publish ----
const auto = mk("LinkedIn");
const today = new Date().toLocaleDateString("en-CA");
db.prepare("INSERT INTO schedule (draftId, date, time) VALUES (?, ?, '00:00')").run(auto, today);
await sleep(1500);
ok(!(await call(`/drafts/${auto}/publications`)).list.length, "auto-publish off by default");
r = await call("/connections/linkedin", "PATCH", { autoPublish: true });
ok(r.autoPublish === true, "auto-publish switched on");
ok((await call("/connections/youtube", "PATCH", { privacy: "everyone" })).status === 400, "bad privacy setting refused");
await stop(s);
s = await start({ ...BASE_ENV, ALLOW_PUBLISHING: "yes" }); // scheduler checks at start
pub = await done(auto);
ok(pub.status === "published" && pub.source === "auto", "scheduled post published by itself", pub?.error);

// ---- Disconnect ----
await call("/connections/linkedin", "DELETE");
q = await call("/publish/queue");
ok(q.list.find((i) => i.draftId === draftOnly)?.problem?.includes("Connect LinkedIn"), "disconnected account shows in queue");
ok((await call("/drafts/1/plan", "PATCH", { time: "25:00" })).status === 400, "bad time refused");

await stop(s);
db.close();
fake.close();
console.log(`\n${pass} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
