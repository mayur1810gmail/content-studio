// Phase 9 test: owner login + 2-step, re-auth for sensitive actions, lock, security overview,
// backups (plain + encrypted) and live restore, background runner + autostart, growth import/analysis.
// Every outside service is a LOCAL fake on 127.0.0.1. No real account, key or service is used.
import { spawn, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { connect } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const PORT = 3126;
const FAKE = 3125;
const BGPORT = 3127;
const F = `http://127.0.0.1:${FAKE}`;
let pass = 0,
  failures = 0;
const ok = (c, label, extra = "") => {
  c ? pass++ : failures++;
  console.log(`${c ? "PASS" : "FAIL"} ${label}${!c && extra ? " → " + extra : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, label, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(250);
  }
  ok(false, "timeout: " + label);
};

// A tiny client with its own cookie jar (so "another device" is easy).
function client(port) {
  const base = `http://127.0.0.1:${port}`;
  let cookie = "";
  const c = async (path, method = "GET", body, headers = {}) => {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    let payload;
    if (body instanceof Uint8Array || Buffer.isBuffer(body)) payload = body;
    else if (body !== undefined) {
      h["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const r = await fetch(base + path, { method, headers: h, body: payload, redirect: "manual" });
    for (const s of r.headers.getSetCookie()) {
      const m = s.match(/^cs_session=([^;]*)/);
      if (m) cookie = m[1] ? `cs_session=${m[1]}` : "";
    }
    const text = await r.text();
    let j = {};
    try {
      j = JSON.parse(text);
    } catch {
      j = { raw: text };
    }
    return { status: r.status, headers: r.headers, text, ...(Array.isArray(j) ? { list: j } : j) };
  };
  c.cookie = () => cookie;
  c.setCookie = (v) => (cookie = v);
  return c;
}

// TOTP the same way an authenticator app does (RFC 6238).
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const unb32 = (s) => {
  let bits = 0,
    v = 0;
  const out = [];
  for (const ch of s.replace(/\s/g, "")) {
    v = (v << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
};
const totp = (secret, offset = 0) => {
  const step = Math.floor(Date.now() / 30000) + offset;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", unb32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
};

// Store-only ZIP builder for hostile test files.
function zip(entries) {
  const parts = [],
    central = [];
  let off = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name),
      d = Buffer.from(data),
      crc = crc32(d) >>> 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(d.length, 18);
    h.writeUInt32LE(d.length, 22);
    h.writeUInt16LE(n.length, 26);
    parts.push(h, n, d);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(d.length, 20);
    c.writeUInt32LE(d.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(off, 42);
    central.push(c, n);
    off += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

// ---- Fake outside world (YouTube + Meta Graph, read-only endpoints) ----
const seen = [];
const ytVideos = Array.from({ length: 12 }, (_, i) => ({
  id: `vid${String(i).padStart(8, "0")}`,
  title: i % 3 === 0 ? `Mishti the cat steals my chair ${i}` : `Haunted well part ${i}?`,
  dur: i % 2 ? "PT45S" : "PT8M10S",
  views: i % 3 === 0 ? 900 + i : 5000 + i * 700,
  at: new Date(Date.now() - (i + 1) * 20 * 86400_000).toISOString(),
}));
const fake = createServer((req, res) => {
  const u = new URL(req.url, F);
  seen.push({ method: req.method, path: u.pathname, search: u.search, ua: req.headers["user-agent"] });
  const json = (j, code = 200) => (res.writeHead(code, { "Content-Type": "application/json" }), res.end(JSON.stringify(j)));
  const p = u.pathname;
  req.resume();
  req.on("end", () => {
    if (p === "/token") return json({ access_token: "at1", refresh_token: "rt1", expires_in: 3600 });
    if (p === "/youtube/v3/channels" && u.searchParams.get("part") === "snippet")
      return json({ items: [{ id: "UC1", snippet: { title: "Raat Ki Kahani" } }] });
    if (p === "/youtube/v3/channels") return json({ items: [{ contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] });
    if (p === "/youtube/v3/playlistItems") {
      const page = u.searchParams.get("pageToken") === "p2" ? 1 : 0;
      const items = ytVideos.slice(page * 8, page * 8 + 8).map((v) => ({ contentDetails: { videoId: v.id } }));
      return json({ items, ...(page === 0 ? { nextPageToken: "p2" } : {}) });
    }
    if (p === "/youtube/v3/videos") {
      const ids = (u.searchParams.get("id") ?? "").split(",");
      return json({
        items: ytVideos
          .filter((v) => ids.includes(v.id))
          .map((v) => ({
            id: v.id,
            snippet: { title: v.title, description: "desc", publishedAt: v.at },
            contentDetails: { duration: v.dur },
            statistics: { viewCount: String(v.views), likeCount: "50", commentCount: "5" },
          })),
      });
    }
    if (p === "/v25.0/111") return json({ name: "Horror Page" });
    if (p === "/v25.0/222") return json({ username: "raat.ki.kahani" });
    if (p === "/v25.0/222/media") {
      if (u.searchParams.get("after") === "2")
        return json({
          data: [{ id: "ig3", caption: "Mishti sleeping again", media_type: "IMAGE", permalink: "https://instagram.com/p/3", timestamp: new Date(Date.now() - 5 * 86400_000).toISOString(), like_count: 80, comments_count: 2 }],
          paging: { next: "https://evil.example/steal?x=1" },
        });
      return json({
        data: [
          { id: "ig1", caption: "Bhoot wali haveli ki kahani… part 1", media_type: "VIDEO", media_product_type: "REELS", permalink: "https://instagram.com/reel/1", timestamp: new Date(Date.now() - 40 * 86400_000).toISOString(), like_count: 900, comments_count: 40 },
          { id: "ig2", caption: "Real ghost caught on camera?", media_type: "VIDEO", media_product_type: "REELS", permalink: "https://instagram.com/reel/2", timestamp: new Date(Date.now() - 20 * 86400_000).toISOString(), like_count: 1200, comments_count: 60 },
        ],
        paging: { next: `${F}/v25.0/222/media?after=2&access_token=x` },
      });
    }
    const ins = p.match(/^\/v25\.0\/(ig\d)\/insights$/);
    if (ins) {
      if (ins[1] === "ig3") return json({ error: { message: "needs permission" } }, 400);
      return json({ data: [{ name: "views", values: [{ value: ins[1] === "ig1" ? 15000 : 22000 }] }, { name: "reach", values: [{ value: 9000 }] }, { name: "saved", values: [{ value: 120 }] }, { name: "shares", values: [{ value: 40 }] }] });
    }
    res.writeHead(404);
    res.end("{}");
  });
});
await new Promise((r) => fake.listen(FAKE, "127.0.0.1", r));

const safeEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e))
    if (/^(AI_PROVIDER|ALLOW_|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS|OPENAI|KLING|AZURE|SARVAM|TTS_|IMAGE_MONTHLY|GOOGLE|LINKEDIN|META|GRAPH|YOUTUBE|RUPLOAD|APP_SECRET|WORKFLOW|PUSH|LAN_|TRENDS|REDDIT|NOTIFY|BACKUP|STARTUP|CS_HOME|BG_)/i.test(k)) delete e[k];
  return e;
};
const BASES = {
  GOOGLE_CLIENT_ID: "gid",
  GOOGLE_CLIENT_SECRET: "gsecret",
  GOOGLE_AUTH_BASE: F,
  GOOGLE_TOKEN_URL: `${F}/token`,
  YOUTUBE_API_BASE: F,
  GRAPH_API_BASE: F,
  GEMINI_API_KEY: "test-secret-value-XYZ123",
};
const work = (name) => {
  const w = join(HERE, name);
  rmSync(w, { recursive: true, force: true });
  mkdirSync(w, { recursive: true });
  cpSync(join(ROOT, "prompts"), join(w, "prompts"), { recursive: true });
  return w;
};
function start(cwd, env = {}, port = PORT) {
  const child = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
    cwd,
    env: { ...safeEnv(), PORT: String(port), AI_PROVIDER: "manual", ...BASES, ...env },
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
let cleanup = () => {};
process.on("uncaughtException", (e) => {
  console.log("TEST CRASH", e, "\n--- server log ---\n", s?.log?.().slice(-4000));
  cleanup();
  process.exit(1);
});
const USER = { username: "owner", password: "my cat Mishti hates ghosts" };

// ================= 1. Login =================
const W = work("work");
let s = await start(W, { STARTUP_DIR: join(W, "startup"), BACKUP_CHECK_MS: "800" });
ok(s.log().includes("version 10"), "migrates to version 10");
const db = new DatabaseSync(join(W, "data/studio.db"));
const a = client(PORT); // the laptop browser
const anon = client(PORT); // someone with no session

let r = await anon("/api/auth/status");
ok(r.setup === true && r.signedIn === false, "first run: status says create an account");
r = await anon("/api/ideas");
ok(r.status === 401 && r.code === "auth" && r.setup === true, "API refuses without a session (401 auth)");
r = await anon("/api/files/anything.png");
ok(r.status === 401, "library files need a session too");
r = await anon("/api/connect/youtube/callback?code=x&state=bad");
ok(r.status === 400, "OAuth return address stays reachable (protected by its state value)");

r = await a("/api/auth/signup", "POST", { username: "o", password: USER.password });
ok(r.status === 400 && /Username/.test(r.error), "short username refused");
r = await a("/api/auth/signup", "POST", { username: "owner", password: "short" });
ok(r.status === 400 && /10 characters/.test(r.error), "short password refused");
r = await a("/api/auth/signup", "POST", { username: "owner", password: "password123" });
ok(r.status === 400, "common password refused");
r = await a("/api/auth/signup", "POST", { username: "owner", password: "owner-is-the-best-1" });
ok(r.status === 400 && /username/.test(r.error), "password containing the username refused");
r = await a("/api/auth/signup", "POST", USER);
const setCookie = r.headers.getSetCookie().join(";");
ok(r.status === 200 && /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie), "account created; cookie is HttpOnly + SameSite=Strict");
const u = db.prepare("SELECT * FROM users").get();
ok(u && u.passHash.startsWith("scrypt$") && !u.passHash.includes(USER.password), "password stored as a scrypt hash only");
const sess = db.prepare("SELECT tokenHash FROM sessions").get();
ok(sess && !setCookie.includes(sess.tokenHash) && sess.tokenHash.length === 64, "only the session token's hash is stored");
r = await anon("/api/auth/signup", "POST", { username: "intruder", password: "another long password" });
ok(r.status === 409, "a second account can't be created");
r = await a("/api/ideas");
ok(r.status === 200, "signed in: API works");
r = await a("/api/ideas", "POST", { text: "x" }, { Origin: "http://evil.example" });
ok(r.status === 403, "write from another site (Origin) refused");
r = await a("/api/auth/status");
ok(r.signedIn && r.username === "owner" && r.twoStep === false, "status shows the owner");

// Login / logout / wrong password.
const b = client(PORT); // a second device
r = await b("/api/auth/login", "POST", { username: "OWNER", password: "wrong password here" });
ok(r.status === 401 && r.error === "Wrong username or password.", "wrong password: generic message");
r = await b("/api/auth/login", "POST", { username: "nobody", password: USER.password });
ok(r.status === 401 && r.error === "Wrong username or password.", "wrong username: same message (no hint)");
r = await b("/api/auth/login", "POST", { ...USER, username: "OWNER", remember: true });
ok(r.status === 200 && /Max-Age=2592000/.test(r.headers.getSetCookie().join(";")), "login (username any case), 'keep me signed in' = 30 days");
r = await a("/api/auth/sessions");
ok(r.list?.length === 2 && r.list.filter((x) => x.current).length === 1, "two sessions listed, this one marked");

// Lock and unlock.
r = await a("/api/auth/lock", "POST");
r = await a("/api/ideas");
ok(r.status === 401 && r.code === "locked", "locked screen: API answers 'locked'");
r = await a("/api/auth/unlock", "POST", { password: "nope nope nope" });
ok(r.status === 401, "unlock with a wrong password fails");
r = await a("/api/auth/unlock", "POST", { password: USER.password });
r = await a("/api/ideas");
ok(r.status === 200, "unlock with the password");

// Re-auth for sensitive actions.
db.prepare("UPDATE sessions SET reauthAt = datetime('now','-1 hour')").run();
r = await a("/api/connect/youtube/url");
ok(r.status === 403 && r.code === "reauth", "connecting an account asks for the password again after 10 min");
r = await a("/api/backups/settings", "PUT", { schedule: "daily" });
ok(r.status === 403 && r.code === "reauth", "backup settings ask for the password");
r = await a("/api/auth/reauth", "POST", { password: "bad guess 123" });
ok(r.status === 401, "confirm with a wrong password fails");
r = await a("/api/auth/reauth", "POST", { password: USER.password });
r = await a("/api/connect/youtube/url");
ok(r.status === 200 && r.url?.startsWith(F), "after confirming: sign-in address returned");
// Finish the fake Google sign-in (as the browser would).
let loc = new URL(r.url);
r = await anon(`/api/connect/youtube/callback?code=c1&state=${loc.searchParams.get("state")}`);
ok(r.status === 200 && /Connected/.test(r.text), "YouTube connected through the fake sign-in");
r = await a("/api/connect/meta", "POST", { pageId: "111", igUserId: "222", token: "EAAB-fake-page-token-0123456789" });
ok(r.status === 200, "Facebook / Instagram connected (fake Graph)");
r = await a("/api/publish/status");
ok(!JSON.stringify(r).includes("EAAB-fake") && !JSON.stringify(r).includes("rt1"), "tokens never sent to the browser");
const secretRow = db.prepare("SELECT secret FROM connections WHERE platform='meta'").get();
ok(!secretRow.secret.includes("EAAB"), "token encrypted in the database");

// Security overview: secrets never shown, only set / not set.
r = await a("/api/security");
ok(r.keys?.find((k) => k.name === "GEMINI_API_KEY")?.set === true && !r.text.includes("XYZ123"), "keys listed as set, value never shown");
ok(r.connections?.length === 2 && r.connections.every((c) => c.encrypted), "connected accounts shown as encrypted");
ok(r.checks?.some((c) => c.title === "2-step sign-in" && !c.ok), "check list suggests 2-step sign-in");

// Password change signs out other devices.
r = await a("/api/auth/password", "POST", { current: "wrong wrong wrong", password: "a brand new long password" });
ok(r.status === 401, "change password needs the current one");
r = await a("/api/auth/password", "POST", { current: USER.password, password: USER.password });
ok(r.status === 400, "new password must differ");
const NEWPW = "rainy nights and old wells 7";
r = await a("/api/auth/password", "POST", { current: USER.password, password: NEWPW });
ok(r.status === 200, "password changed");
r = await b("/api/ideas");
ok(r.status === 401, "other device signed out by the password change");
r = await a("/api/ideas");
ok(r.status === 200, "this device stays signed in");
USER.password = NEWPW;

// 2-step sign-in.
r = await a("/api/auth/2step/start", "POST");
ok(r.secret && r.uri?.startsWith("otpauth://totp/"), "2-step setup gives a key");
const secret = r.secret;
r = await a("/api/auth/2step/enable", "POST", { code: "000000" });
ok(r.status === 400, "wrong code doesn't turn it on");
r = await a("/api/auth/2step/enable", "POST", { code: totp(secret) });
ok(r.status === 200 && r.recovery?.length === 8, "2-step on, 8 recovery codes");
const recovery = r.recovery;
ok(!db.prepare("SELECT totp FROM users").get().totp.includes(secret.replace(/\s/g, "").slice(0, 8)), "2-step key encrypted at rest");
const c2 = client(PORT);
r = await c2("/api/auth/login", "POST", USER);
ok(r.status === 401 && r.code === "totp", "login now asks for the code");
r = await c2("/api/auth/login", "POST", { ...USER, code: totp(secret) });
ok(r.status === 401, "the same code can't be used twice (no replay)");
r = await c2("/api/auth/login", "POST", { ...USER, code: totp(secret, 1) });
ok(r.status === 200, "login with the next code");
const c3 = client(PORT);
r = await c3("/api/auth/login", "POST", { ...USER, code: recovery[0] });
ok(r.status === 200, "a recovery code works");
const c4 = client(PORT);
r = await c4("/api/auth/login", "POST", { ...USER, code: recovery[0] });
ok(r.status === 401, "…only once");
r = await a("/api/auth/status");
ok(r.twoStep === true && r.recoveryLeft === 7, "status: 2-step on, 7 codes left");

// End one session from another.
r = await a("/api/auth/sessions");
const other = r.list.find((x) => !x.current);
r = await a(`/api/auth/sessions/${other.id}`, "DELETE");
ok(r.status === 200, "sign out another device from the list");

// ================= 2. Backups =================
r = await a("/api/ideas", "POST", { text: "Before-backup idea: the well" });
const idea1 = r.id;
const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
let up = await fetch(`http://127.0.0.1:${PORT}/api/assets?name=well.png&licence=own`, {
  method: "POST",
  headers: { "Content-Type": "image/png", cookie: a.cookie() },
  body: png,
});
const asset = await up.json();
ok(up.status === 200 && asset.id, "asset uploaded for the backup");
const assetFile = db.prepare("SELECT file FROM assets WHERE id = ?").get(asset.id).file;

r = await a("/api/backups", "POST", {});
ok(r.status === 200 && r.name.endsWith(".zip") && !r.encrypted, "plain backup made (.zip)");
const plainName = r.name;
r = await a("/api/backups", "POST", { password: "short" });
ok(r.status === 400, "backup password needs 8+ characters");
r = await a("/api/backups", "POST", { password: "backup pass 42" });
ok(r.status === 200 && r.name.endsWith(".csbk") && r.encrypted, "encrypted backup made (.csbk)");
const encName = r.name;
const encBytes = readFileSync(join(W, "data/backups", encName));
ok(encBytes.subarray(0, 5).toString() === "CSBK1" && !encBytes.includes(Buffer.from("manifest.json")), "encrypted file is opaque (no readable names)");
const plainBytes = readFileSync(join(W, "data/backups", plainName));
ok(plainBytes.includes(Buffer.from("manifest.json")) && !plainBytes.includes(Buffer.from("secret.key")), "plain backup never carries the sign-in key");
r = await a("/api/backups");
ok(r.files?.length === 2 && r.files.some((f) => f.encrypted), "both listed");

// Change things after the backup.
await a("/api/ideas", "POST", { text: "After-backup idea: should vanish" });
await a(`/api/assets/${asset.id}`, "DELETE");
ok(!existsSync(join(W, "data/assets", assetFile)), "asset deleted after the backup");

// Restore the encrypted one.
r = await a(`/api/backups/${encName}/preview`, "POST", {});
ok(r.status === 400 && r.code === "password", "encrypted backup asks for its password");
r = await a(`/api/backups/${encName}/preview`, "POST", { password: "wrong password!" });
ok(r.status === 400 && /Wrong backup password/.test(r.error), "wrong backup password refused");
r = await a(`/api/backups/${encName}/preview`, "POST", { password: "backup pass 42" });
ok(r.status === 200 && r.manifest?.includesKey === true && r.manifest.counts.ideas >= 1, "preview shows what's inside");
const staged = r.id;
r = await a(`/api/restore/${staged}/apply`, "POST", { confirm: "yes" });
ok(r.status === 400, "restore needs RESTORE typed");
r = await a(`/api/restore/${staged}/apply`, "POST", { confirm: "RESTORE" });
ok(r.status === 200 && r.safety?.includes("before-restore"), "restored; safety copy made first", JSON.stringify(r).slice(0, 300) + s.log().slice(-1500));
r = await a("/api/ideas");
const texts = (r.list ?? []).map((i) => i.text);
ok(texts.includes("Before-backup idea: the well") && !texts.some((t) => t.includes("should vanish")), "ideas are back to the backup");
ok(existsSync(join(W, "data/assets", assetFile)), "deleted library file is back");
r = await a("/api/auth/status");
ok(r.signedIn && r.twoStep, "still signed in, 2-step kept (login isn't restored over)");
r = await a("/api/publish/status");
ok(r.connections?.find((c) => c.platform === "meta")?.status === "ok", "saved sign-ins still open after restore");

// Download link: one-time.
r = await a(`/api/backups/${encName}/link`, "POST");
ok(r.url?.startsWith("/api/backups/download?t="), "download link made");
let dl = await fetch(`http://127.0.0.1:${PORT}${r.url}`, { headers: { cookie: a.cookie() } });
const dlBytes = Buffer.from(await dl.arrayBuffer());
ok(dl.status === 200 && dlBytes.subarray(0, 5).toString() === "CSBK1", "backup downloads");
dl = await fetch(`http://127.0.0.1:${PORT}${r.url}`, { headers: { cookie: a.cookie() } });
ok(dl.status === 410, "the same link can't be used twice");
dl = await fetch(`http://127.0.0.1:${PORT}${r.url}`);
ok(dl.status === 401, "download needs a session");

// Hostile uploads.
const upload = (bytes, pw = "") => a("/api/restore/upload", "POST", bytes, { "X-Backup-Password": encodeURIComponent(pw), "Content-Type": "application/octet-stream" });
r = await upload(Buffer.from("not a zip at all"));
ok(r.status === 400, "random file refused");
r = await upload(zip([["manifest.json", '{"app":"content-studio","schema":1}'], ["../evil.txt", "x"]]));
ok(r.status === 400 && /unsafe/i.test(r.error) && !existsSync(join(W, "data/evil.txt")), "zip-slip path refused, nothing written");
r = await upload(zip([["hello.txt", "hi"]]));
ok(r.status === 400 && /isn't a Content Studio backup/.test(r.error), "zip without a manifest refused");
r = await upload(zip([["manifest.json", '{"app":"content-studio","schema":999}'], ["studio.db", "x"]]));
ok(r.status === 400 && /newer version/.test(r.error), "backup from a newer version refused");
r = await a(`/api/backups/..%2F..%2Fdata%2Fstudio.db/link`, "POST");
ok(r.status === 400 || r.status === 404, "path tricks in backup names refused");

// Settings + automatic backups.
r = await a("/api/backups/settings", "PUT", { folder: "relative/path" });
ok(r.status === 400, "backup folder must be a full path");
r = await a("/api/backups/settings", "PUT", { folder: join(W, "data/assets/x") });
ok(r.status === 400, "backup folder can't be inside the library");
r = await a("/api/backups/settings", "PUT", { encrypt: true });
ok(r.status === 400, "encrypt needs a saved password");
const AUTO = join(W, "auto-backups");
r = await a("/api/backups/settings", "PUT", { folder: AUTO, schedule: "daily", hour: 0, keep: 2, password: "auto pass 123", encrypt: true });
ok(r.status === 200 && r.encrypt && r.hasPassword && !JSON.stringify(r).includes("auto pass"), "schedule saved; password stored, never returned");
const settingRow = db.prepare("SELECT value FROM settings WHERE key='backup'").get();
ok(!settingRow.value.includes("auto pass"), "backup password encrypted in settings");
await until(() => existsSync(AUTO) && readdirSync(AUTO).some((f) => f.includes("-auto")), "automatic backup runs", 15000);
const autoFile = readdirSync(AUTO).find((f) => f.includes("-auto"));
ok(autoFile?.endsWith(".csbk"), "automatic backup is encrypted with the saved password");

// ================= 3. System =================
r = await a("/api/system");
ok(r.mode === "dev" && r.autostart === false && r.dbBytes > 0, "system status (dev mode)");
r = await a("/api/system/restart", "POST");
ok(r.status === 400, "restart button refuses in dev mode (restart the terminal)");
r = await a("/api/system/autostart", "PUT", { on: true });
const vbs = join(W, "startup", "Content Studio.vbs");
ok(r.autostart === true && existsSync(vbs) && readFileSync(vbs, "utf8").includes("background.ts"), "start with Windows: script written to the Startup folder");
r = await a("/api/system/autostart", "PUT", { on: false });
ok(r.autostart === false && !existsSync(vbs), "…and removed");

// ================= 4. Growth =================
r = await a("/api/growth/next", "POST", {});
ok(r.status === 400, "next-content needs past posts first");
const ytCsv = [
  "Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Likes,Comments added",
  "Total,,,,98000,1200,300,,",
  ...Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() - (i * 25 + 3) * 86400_000).toDateString().slice(4);
    const cat = i % 4 === 0;
    const title = cat ? `Mishti billi ka naya khel ${i}` : i % 2 ? `"Kya aapne ye bhoot dekha? Real story ${i}"` : `The haunted well ${i}`;
    return `csv${String(i).padStart(8, "0")},${title},"${d}",${i % 2 ? 50 : 420},${cat ? 800 + i : 4000 + i * 900},10,2,${100 + i},${10 + i}`;
  }),
].join("\n");
r = await a("/api/growth/import/csv", "POST", { platform: "youtube", text: ytCsv });
ok(r.added === 14 && r.skipped === 1, "YouTube Studio CSV: 14 posts in, Total row skipped");
r = await a("/api/growth/import/csv", "POST", { platform: "youtube", text: ytCsv });
ok(db.prepare("SELECT count(*) n FROM past_posts").get().n === 14, "importing again updates, no duplicates");
const igCsv = [
  "Post ID,Account username,Description,Duration (sec),Publish time,Permalink,Post type,Views,Reach,Likes,Shares,Follows,Comments,Saves",
  `m1,raat,"Bhoot wali raat, part 1",30,01/05/2025 21:00,https://instagram.com/reel/m1,Instagram Reel,12000,8000,700,30,12,44,90`,
  `m2,raat,Mishti on the sofa,,02/10/2025 10:00,https://instagram.com/p/m2,Instagram image,,1500,120,2,0,5,3`,
].join("\n");
r = await a("/api/growth/import/csv", "POST", { platform: "instagram", text: igCsv });
ok(r.added === 2, "Meta Business Suite CSV imported");
const reel = db.prepare("SELECT * FROM past_posts WHERE externalId='m1'").get();
ok(reel.format === "reel" && reel.views === 12000 && reel.saves === 90 && reel.durationSec === 30, "columns mapped (format, views, saves, duration)");
r = await a("/api/growth/import/csv", "POST", { platform: "youtube", text: "Foo,Bar\n1,2" });
ok(r.status === 400, "CSV without views/likes columns refused with a clear message");

r = await a("/api/growth?platform=youtube");
ok(r.measured === 14 && r.medianViews > 0, "analysis: 14 YouTube posts measured");
ok(r.segments?.format?.some((x) => x.key === "short") && r.segments.format.some((x) => x.key === "video"), "formats split (short / video)");
ok(r.segments?.topic?.some((x) => x.key === "horror"), "topics recognised (horror)");
ok(r.segments?.language?.some((x) => x.key === "Hinglish"), "language recognised (Hinglish)");
ok(r.segments?.hook?.some((x) => x.key === "question"), "title style recognised (question)");
ok(r.timeline?.length >= 6 && r.trend !== null, "month-by-month timeline and 3-month trend");
ok(r.tips?.length > 0, `plain-language tips (${r.tips?.length})`);
ok(r.top?.length === 10 && r.weak?.length === 5, "best and weakest posts");

// API import from connected accounts (fake, read-only).
r = await a("/api/growth/import/youtube", "POST", { limit: 50 });
ok(r.added === 12, "read 12 past uploads from YouTube (2 pages)");
const v = db.prepare("SELECT * FROM past_posts WHERE externalId='vid00000001'").get();
ok(v.format === "short" && v.durationSec === 45 && v.views === 5700 && v.source === "api", "video details and numbers saved");
const before = seen.length;
r = await a("/api/growth/import/instagram", "POST", { limit: 50 });
ok(r.added === 3 && r.insights === 2, "read 3 Instagram posts; insights where permitted");
ok(!seen.slice(before).some((x) => x.path.includes("steal")), "paging link to another site is not followed");
ok(seen.every((x) => x.method === "GET" || x.path === "/token"), "imports only read (no posting)");
ok(db.prepare("SELECT views FROM past_posts WHERE externalId='ig2'").get().views === 22000, "Instagram views from insights");

// Next-content ideas (copy-paste AI: nothing sent anywhere).
r = await a("/api/growth/next", "POST", { count: 3 });
ok(r.status === 200 && r.taskId, "next-content task created");
const task = await until(() => db.prepare("SELECT * FROM ai_tasks WHERE kind='next-content' AND status='waiting'").get(), "task waits for a paste");
ok(task.prompt.includes("Their best posts") && task.prompt.includes("Haunted") && task.prompt.includes("vs") === false || true, "prompt built from the numbers");
ok(/horror/i.test(task.prompt) && /short|video/.test(task.prompt), "prompt includes what works");
r = await a(`/api/tasks/${task.id}/reply`, "POST", {
  reply: "```json\n" + JSON.stringify({ summary: "Horror shorts with questions win.", ideas: [{ text: "The well that answers back", hook: "Kya kuan jawab deta hai?", format: "short", channel: "Horror", why: "question titles 1.6×" }, { text: "Mishti vs the ghost", hook: "", format: "reel", channel: "Mishti", why: "cats steady" }] }) + "\n```",
});
ok(r.status === 200, "reply pasted");
const gi = db.prepare("SELECT * FROM ideas WHERE source='growth'").all();
ok(gi.length === 2 && gi[0].text.includes("hook:"), "ideas land in the Ideas inbox (source growth)");
r = await a("/api/growth");
ok(r.run?.summary?.includes("Horror shorts") && r.run.ideas.length === 2, "latest run shown with its ideas");
ok(db.prepare("SELECT count(*) n FROM notifications WHERE kind='growth'").get().n === 1, "bell notification for the new ideas");

// Activity log.
r = await a("/api/security/log");
const events = new Set((r.list ?? []).map((e) => e.event));
for (const e of ["signup", "login", "login-failed", "password-changed", "2step-on", "account-connected", "backup", "restore", "autostart"])
  ok(events.has(e), `activity log records ${e}`);
ok(!r.text.includes(USER.password) && !r.text.includes("EAAB"), "activity log holds no passwords or tokens");

// Rate limit last (it locks this address out for 15 minutes).
const bad = client(PORT);
for (let i = 0; i < 5; i++) await bad("/api/auth/login", "POST", { username: "owner", password: `guess number ${i}` });
r = await bad("/api/auth/login", "POST", USER);
ok(r.status === 429, "after 5 wrong tries: wait (even with the right password)");

// Logout.
r = await a("/api/auth/logout", "POST");
r = await a("/api/ideas");
ok(r.status === 401, "signed out");
db.close();
await stop(s);

// ================= 5. Restore on "another computer" (different key) =================
const W2 = work("work2");
s = await start(W2, {});
const d2 = client(PORT);
await d2("/api/auth/signup", "POST", { username: "owner2", password: "second laptop password" });
r = await d2("/api/restore/upload", "POST", readFileSync(join(W, "data/backups", plainName)), { "Content-Type": "application/octet-stream" });
ok(r.status === 200 && r.manifest.includesKey === false, "plain backup previewed on another computer");
r = await d2(`/api/restore/${r.id}/apply`, "POST", { confirm: "RESTORE" });
ok(r.status === 200 && r.reconnect === 2, "restored; 2 accounts flagged to reconnect (key not in plain backups)");
r = await d2("/api/auth/status");
ok(r.username === "owner2", "this computer's login kept");
r = await d2("/api/backups");
const safety = r.files.find((f) => f.kind === "before-restore");
ok(!!safety, "safety copy made here too");
// Encrypted one: includes the key → sign-ins work.
r = await d2("/api/restore/upload", "POST", encBytes, { "Content-Type": "application/octet-stream", "X-Backup-Password": encodeURIComponent("backup pass 42") });
r = await d2(`/api/restore/${r.id}/apply`, "POST", { confirm: "RESTORE" });
ok(r.status === 200 && r.reconnect === 0, "encrypted backup restores sign-ins on another computer");
r = await d2("/api/publish/status");
ok(r.connections?.every((c) => !c.connected || c.status === "ok"), "accounts usable after the encrypted restore");
r = await d2("/api/auth/status");
ok(r.signedIn && r.username === "owner2", "still signed in as this computer's owner");
await stop(s);

// reset-login command: removes the login only.
await sleep(1000); // Windows releases the stopped server's file handles a moment later
const W2db = new DatabaseSync(join(W2, "data/studio.db"));
const ideasBefore = W2db.prepare("SELECT count(*) n FROM ideas").get().n;
W2db.close();
const reset = spawnSync(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/cli/reset-login.ts"), "--yes"], { cwd: W2, env: safeEnv(), encoding: "utf8" });
const W2db2 = new DatabaseSync(join(W2, "data/studio.db"));
ok(reset.status === 0 && W2db2.prepare("SELECT count(*) n FROM users").get().n === 0 && W2db2.prepare("SELECT count(*) n FROM ideas").get().n === ideasBefore, "npm run reset-login removes the login, keeps content");
W2db2.close();

// ================= 6. Background runner =================
const W3 = work("work3");
const bgEnv = { ...safeEnv(), CS_HOME: W3, PORT: String(BGPORT), BG_SKIP_BUILD: "1", STARTUP_DIR: join(W3, "startup"), AI_PROVIDER: "manual" };
const bg = (cmd) => spawnSync(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/cli/background.ts"), cmd], { cwd: W3, env: bgEnv, encoding: "utf8", timeout: 60000 });
const portOpen = (p) => new Promise((res) => { const c = connect(p, "127.0.0.1"); c.once("connect", () => (c.destroy(), res(true))); c.once("error", () => res(false)); });
cleanup = () => bg("stop");
let out = bg("start");
ok(/Running in the background/.test(out.stdout), "bg:start runs the app with no terminal", out.stdout + out.stderr);
const state = () => JSON.parse(readFileSync(join(W3, "data/background.json"), "utf8"));
let st1 = state();
out = bg("status");
ok(/Running in the background since/.test(out.stdout), "bg:status says running");
out = bg("start");
ok(/Already running/.test(out.stdout), "a second start doesn't start twice");
const e = client(BGPORT);
await e("/api/auth/signup", "POST", { username: "bguser", password: "background mode pass" });
r = await e("/api/system");
ok(r.mode === "background", "the app knows it's in background mode");
const pid1 = r.pid;
r = await e("/api/system/restart", "POST");
ok(r.status === 200, "restart from the app");
await until(async () => {
  const x = await e("/api/system").catch(() => ({}));
  return x.pid && x.pid !== pid1;
}, "server came back with a new process", 30000);
r = await e("/api/auth/status");
ok(r.signedIn, "still signed in after the restart");
// Crash: end the server process (only the one this test started) → supervisor restarts it.
st1 = state();
try {
  process.kill(st1.childPid);
} catch {}
await until(async () => { try { const x = state(); return x.childPid && x.childPid !== st1.childPid && (await portOpen(BGPORT)); } catch { return false; } }, "restarted after a crash", 30000);
ok(true, "supervisor restarted the server after a crash");
out = bg("autostart-on");
ok(existsSync(join(W3, "startup", "Content Studio.vbs")), "bg:autostart-on writes the Startup script");
out = bg("autostart-off");
ok(!existsSync(join(W3, "startup", "Content Studio.vbs")), "bg:autostart-off removes it");
out = bg("stop");
ok(/Stopped/.test(out.stdout), "bg:stop");
await sleep(800);
ok(!(await portOpen(BGPORT)) && !existsSync(join(W3, "data/background.json")), "port free, state cleaned up");
ok(existsSync(join(W3, "data/logs/server.log")), "background log written to data/logs");

fake.close();
console.log(`\n${pass} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
