import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { AuthSession, AuthStatus, SecurityEvent } from "../shared/types.ts";
import { db, now } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";
import { open, seal } from "./lib/secret.ts";

/**
 * Owner login. One account: sign-up works only while no account exists and
 * only from this laptop. Passwords are hashed with scrypt; the session
 * cookie is HttpOnly + SameSite=Strict and only its hash is stored.
 * Optional 2-step codes (TOTP, any authenticator app) with recovery codes.
 * Sensitive actions ask for the password again (requireRecent).
 */

export const SESSION_COOKIE = "cs_session";
const IDLE_MS = 12 * 3600_000; // without "keep me signed in"
const REMEMBER_MS = 30 * 86400_000;
const ABSOLUTE_MS = 90 * 86400_000;
const REAUTH_MS = 10 * 60_000;

// ---- helpers ----

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const ms = (t: string) => Date.parse(t.replace(" ", "T") + "Z");

export function cookieOf(req: Request, name: string) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

const ipOf = (req: Request) => (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
const isLoopback = (ip: string) => ip === "::1" || ip.startsWith("127.");

export function logEvent(event: string, detail = "", req?: Request) {
  db.prepare("INSERT INTO security_log (event, detail, ip) VALUES (?, ?, ?)").run(
    event,
    detail.slice(0, 300),
    req ? ipOf(req) : null,
  );
  // Keep a year of history.
  db.prepare("DELETE FROM security_log WHERE at < datetime('now', '-365 days')").run();
}

// ---- passwords ----

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize("NFKC"), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, N, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64");
  const got = scryptSync(password.normalize("NFKC"), Buffer.from(salt, "base64"), want.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return got.length === want.length && timingSafeEqual(got, want);
}

const COMMON = new Set([
  "password",
  "password1",
  "password123",
  "1234567890",
  "12345678910",
  "qwertyuiop",
  "iloveyou123",
  "admin12345",
  "letmein123",
  "welcome123",
  "contentstudio",
  "abcdefghij",
  "0987654321",
  "1111111111",
]);

export function passwordProblem(password: unknown, username = ""): string | null {
  if (typeof password !== "string") return "Enter a password.";
  if (password.length < 10) return "Use at least 10 characters.";
  if (password.length > 200) return "That password is too long (200 characters at most).";
  if (new Set(password).size < 4) return "Use more different characters.";
  const low = password.toLowerCase();
  if (COMMON.has(low)) return "That password is too common. Pick something only you would know.";
  if (username && low.includes(username.toLowerCase()) && username.length >= 3)
    return "Don't put your username in the password.";
  return null;
}

function cleanUsername(u: unknown): string {
  const name = typeof u === "string" ? u.trim() : "";
  if (!/^[\p{L}\p{N}._-]{3,40}$/u.test(name))
    throw new HttpError(400, "Username: 3–40 letters, numbers, dots, dashes or underscores.");
  return name;
}

// ---- 2-step codes (TOTP, RFC 6238) ----

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(buf: Buffer) {
  let bits = 0,
    value = 0,
    out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s: string) {
  let bits = 0,
    value = 0;
  const out: number[] = [];
  for (const c of s.replace(/[\s=]/g, "").toUpperCase()) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function totpCode(secret: string, step = Math.floor(Date.now() / 30_000)): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, "0");
}

const usedSteps = new Map<number, number>(); // userId → last accepted step (no replays)
function checkTotp(userId: number, secret: string, code: string): boolean {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return false;
  const step = Math.floor(Date.now() / 30_000);
  for (const s of [step - 1, step, step + 1]) {
    const want = Buffer.from(totpCode(secret, s));
    if (timingSafeEqual(want, Buffer.from(c)) && s > (usedSteps.get(userId) ?? 0)) {
      usedSteps.set(userId, s);
      return true;
    }
  }
  return false;
}

function useRecovery(user: UserRow, code: string): boolean {
  if (!user.recovery) return false;
  const list = JSON.parse(user.recovery) as string[];
  const h = sha(code.replace(/[\s-]/g, "").toLowerCase());
  const i = list.indexOf(h);
  if (i < 0) return false;
  list.splice(i, 1);
  db.prepare("UPDATE users SET recovery = ? WHERE id = ?").run(JSON.stringify(list), user.id);
  return true;
}

// ---- rate limits ----

const failures = new Map<string, number[]>();
const WINDOW = 15 * 60_000;
function limited(key: string): number {
  const list = (failures.get(key) ?? []).filter((t) => Date.now() - t < WINDOW);
  failures.set(key, list);
  if (list.length < 5) return 0;
  return Math.ceil((list[0] + WINDOW - Date.now()) / 60_000);
}
const fail = (key: string) => failures.set(key, [...(failures.get(key) ?? []), Date.now()]);

// ---- users and sessions ----

type UserRow = {
  id: number;
  username: string;
  passHash: string;
  totp: string | null;
  recovery: string | null;
  passChanged: string;
};
type SessionRow = {
  id: number;
  userId: number;
  remember: number;
  reauthAt: string | null;
  locked: number;
  lastSeen: string;
  expires: string;
  created: string;
  ip: string | null;
  agent: string | null;
};

const owner = () => db.prepare("SELECT * FROM users ORDER BY id LIMIT 1").get() as UserRow | undefined;
export const hasOwner = () => !!owner();

function isSecure(req: Request) {
  return (req.socket as { encrypted?: boolean }).encrypted === true;
}

function setCookie(req: Request, res: Response, token: string, maxAgeMs: number | null) {
  const parts = [`${SESSION_COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Strict"];
  if (maxAgeMs !== null) parts.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  if (isSecure(req)) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}
const clearCookie = (req: Request, res: Response) => setCookie(req, res, "", 0);

function startSession(req: Request, res: Response, userId: number, remember: boolean) {
  const token = randomBytes(32).toString("base64url");
  const t = Date.now();
  db.prepare(
    `INSERT INTO sessions (tokenHash, userId, ip, agent, remember, reauthAt, lastSeen, expires)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    sha(token),
    userId,
    ipOf(req),
    String(req.headers["user-agent"] ?? "").slice(0, 200),
    remember ? 1 : 0,
    iso(t),
    iso(t),
    iso(t + (remember ? REMEMBER_MS : IDLE_MS)),
  );
  setCookie(req, res, token, remember ? REMEMBER_MS : null);
}

/** The signed-in session for this request, or null. Slides the expiry. */
export function sessionOf(req: Request): SessionRow | null {
  const token = cookieOf(req, SESSION_COOKIE);
  if (!token || token.length < 30) return null;
  const s = db.prepare("SELECT * FROM sessions WHERE tokenHash = ?").get(sha(token)) as SessionRow | undefined;
  if (!s) return null;
  const t = Date.now();
  if (ms(s.expires) < t || ms(s.created) + ABSOLUTE_MS < t) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(s.id);
    return null;
  }
  if (t - ms(s.lastSeen) > 60_000)
    db.prepare("UPDATE sessions SET lastSeen = ?, expires = ? WHERE id = ?").run(
      iso(t),
      iso(Math.min(t + (s.remember ? REMEMBER_MS : IDLE_MS), ms(s.created) + ABSOLUTE_MS)),
      s.id,
    );
  return s;
}

// ---- middleware ----

/** API paths that work without signing in. */
const OPEN = [
  /^\/api\/auth\/(status|login|signup|logout)$/,
  /^\/api\/phone\/claim$/,
  // Google / LinkedIn send the browser back here from their site, so the
  // SameSite=Strict cookie isn't sent. The one-time state value protects it.
  /^\/api\/connect\/(youtube|linkedin)\/callback$/,
];

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api/")) return next();
  // Cross-site form posts: refuse any write whose Origin isn't this app.
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin) {
    let host = "";
    try {
      host = new URL(req.headers.origin).host;
    } catch {
      // unreadable origin → refused below
    }
    if (host !== req.headers.host) {
      res.status(403).json({ error: "Request from another site refused." });
      return;
    }
  }
  if (OPEN.some((r) => r.test(req.path))) return next();
  const s = sessionOf(req);
  if (!s) {
    res.status(401).json({ error: "Please sign in.", code: "auth", setup: !hasOwner() });
    return;
  }
  if (s.locked && !/^\/api\/auth\/(unlock|status)$/.test(req.path)) {
    res.status(401).json({ error: "Locked. Enter your password to continue.", code: "locked" });
    return;
  }
  res.locals.session = s;
  next();
}

/** Throws 403 {code:"reauth"} unless the password was entered in the last 10 minutes. */
export function requireRecent(req: Request) {
  const s = (req as Request & { res?: Response }).res?.locals.session as SessionRow | undefined;
  const at = s?.reauthAt ? ms(s.reauthAt) : 0;
  if (!s || Date.now() - at > REAUTH_MS) throw new HttpError(403, "Enter your password to confirm this.", "reauth");
}

// ---- actions ----

export function status(req: Request): AuthStatus {
  const u = owner();
  const s = sessionOf(req);
  return {
    setup: !u,
    signedIn: !!s && !s.locked,
    locked: !!s?.locked,
    username: s && u ? u.username : null,
    twoStep: s && u ? !!u.totp : false,
    recoveryLeft: s && u?.recovery ? (JSON.parse(u.recovery) as string[]).length : 0,
    passwordAgeDays: s && u ? Math.floor((Date.now() - ms(u.passChanged)) / 86400_000) : null,
  };
}

export function signup(req: Request, res: Response, body: { username?: unknown; password?: unknown }) {
  if (hasOwner()) throw new HttpError(409, "An account already exists. Sign in instead.");
  if (!isLoopback(ipOf(req))) throw new HttpError(403, "Create the account on the laptop itself, not from a phone.");
  const username = cleanUsername(body.username);
  const problem = passwordProblem(body.password, username);
  if (problem) throw new HttpError(400, problem);
  const info = db
    .prepare("INSERT INTO users (username, passHash) VALUES (?, ?)")
    .run(username, hashPassword(String(body.password)));
  logEvent("signup", `Account ${username} created`, req);
  startSession(req, res, Number(info.lastInsertRowid), false);
}

export function login(
  req: Request,
  res: Response,
  body: { username?: unknown; password?: unknown; code?: unknown; remember?: unknown },
) {
  const ip = ipOf(req);
  // Per address: 5 wrong tries per 15 minutes. Everyone: a 1-minute pause after 20.
  const wait = Math.max(limited(`ip:${ip}`), failuresAll() > 20 ? 1 : 0);
  if (wait) throw new HttpError(429, `Too many wrong tries. Wait ${wait} minute${wait === 1 ? "" : "s"}.`);
  const u = owner();
  if (!u) throw new HttpError(409, "No account yet. Create one first.");
  const name = typeof body.username === "string" ? body.username.trim() : "";
  const pass = typeof body.password === "string" ? body.password : "";
  // Always run the hash so timing doesn't reveal whether the username was right.
  const okPass = verifyPassword(pass, u.passHash);
  if (!okPass || name.toLowerCase() !== u.username.toLowerCase()) {
    fail(`ip:${ip}`);
    fail("all");
    logEvent("login-failed", `Wrong username or password (${name.slice(0, 40) || "blank"})`, req);
    throw new HttpError(401, "Wrong username or password.");
  }
  if (u.totp) {
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!code) throw new HttpError(401, "Enter the 6-digit code from your authenticator app.", "totp");
    const ok = checkTotp(u.id, open<string>(u.totp), code) || useRecovery(u, code);
    if (!ok) {
      fail(`ip:${ip}`);
      logEvent("login-failed", "Wrong 2-step code", req);
      throw new HttpError(401, "That code didn't work. Codes change every 30 seconds.", "totp");
    }
  }
  failures.delete(`ip:${ip}`);
  startSession(req, res, u.id, body.remember === true);
  logEvent("login", `Signed in${body.remember === true ? " (kept signed in)" : ""}`, req);
}
const failuresAll = () => (failures.get("all") ?? []).filter((t) => Date.now() - t < WINDOW).length;

export function logout(req: Request, res: Response) {
  const s = sessionOf(req);
  if (s) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(s.id);
    logEvent("logout", "Signed out", req);
  }
  clearCookie(req, res);
}

function confirmPassword(req: Request, password: unknown, code?: unknown) {
  const u = owner()!;
  const ip = ipOf(req);
  const wait = limited(`re:${ip}`);
  if (wait) throw new HttpError(429, `Too many wrong tries. Wait ${wait} minute${wait === 1 ? "" : "s"}.`);
  if (typeof password !== "string" || !verifyPassword(password, u.passHash)) {
    fail(`re:${ip}`);
    logEvent("reauth-failed", "Wrong password", req);
    throw new HttpError(401, "Wrong password.");
  }
  failures.delete(`re:${ip}`);
  return u;
}

/** Password again → sensitive actions allowed for 10 minutes. Also unlocks a locked screen. */
export function reauth(req: Request, res: Response, body: { password?: unknown }) {
  const s = res.locals.session as SessionRow;
  confirmPassword(req, body.password);
  db.prepare("UPDATE sessions SET reauthAt = ?, locked = 0 WHERE id = ?").run(now(), s.id);
  if (s.locked) logEvent("unlock", "Screen unlocked", req);
}

export function lock(res: Response) {
  const s = res.locals.session as SessionRow;
  db.prepare("UPDATE sessions SET locked = 1, reauthAt = NULL WHERE id = ?").run(s.id);
}

export function changePassword(
  req: Request,
  res: Response,
  body: { current?: unknown; password?: unknown; signOutOthers?: unknown },
) {
  const u = confirmPassword(req, body.current);
  const problem = passwordProblem(body.password, u.username);
  if (problem) throw new HttpError(400, problem);
  if (verifyPassword(String(body.password), u.passHash)) throw new HttpError(400, "That's the same password.");
  db.prepare("UPDATE users SET passHash = ?, passChanged = ? WHERE id = ?").run(
    hashPassword(String(body.password)),
    now(),
    u.id,
  );
  const s = res.locals.session as SessionRow;
  // A new password ends every other session.
  db.prepare("DELETE FROM sessions WHERE id != ?").run(s.id);
  logEvent("password-changed", "Password changed; other devices signed out", req);
}

export function listSessions(res: Response): AuthSession[] {
  const mine = (res.locals.session as SessionRow).id;
  const rows = db.prepare("SELECT * FROM sessions ORDER BY lastSeen DESC").all() as SessionRow[];
  return rows.map((r) => ({
    id: r.id,
    current: r.id === mine,
    device: describeAgent(r.agent),
    ip: r.ip,
    created: r.created,
    lastSeen: r.lastSeen,
    remember: !!r.remember,
  }));
}

function describeAgent(a: string | null): string {
  if (!a) return "Unknown device";
  const os = /Android/i.test(a)
    ? "Android"
    : /iPhone|iPad/i.test(a)
      ? "iPhone"
      : /Windows/i.test(a)
        ? "Windows"
        : /Mac OS/i.test(a)
          ? "Mac"
          : /Linux/i.test(a)
            ? "Linux"
            : "";
  const br = /Edg\//.test(a)
    ? "Edge"
    : /Chrome\//.test(a)
      ? "Chrome"
      : /Firefox\//.test(a)
        ? "Firefox"
        : /Safari\//.test(a)
          ? "Safari"
          : "";
  return [br, os].filter(Boolean).join(" on ") || a.slice(0, 40);
}

export function endSession(req: Request, id: number) {
  const r = db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
  if (!r.changes) throw new HttpError(404, "That session has already ended.");
  logEvent("session-ended", `Signed out session ${id}`, req);
}

export function endOtherSessions(req: Request, res: Response) {
  const s = res.locals.session as SessionRow;
  const r = db.prepare("DELETE FROM sessions WHERE id != ?").run(s.id);
  logEvent("sessions-ended", `Signed out ${r.changes} other session(s)`, req);
  return Number(r.changes);
}

// 2-step setup: the new secret waits here until a correct code proves the app has it.
const pendingTotp = new Map<number, { secret: string; at: number }>();

export function startTotp(res: Response) {
  requireRecent(res.req);
  const u = owner()!;
  if (u.totp) throw new HttpError(409, "2-step sign-in is already on.");
  const secret = base32(randomBytes(20));
  const s = res.locals.session as SessionRow;
  pendingTotp.set(s.id, { secret, at: Date.now() });
  const label = encodeURIComponent(`Content Studio:${u.username}`);
  return {
    secret: secret.replace(/(.{4})/g, "$1 ").trim(),
    uri: `otpauth://totp/${label}?secret=${secret}&issuer=Content%20Studio&digits=6&period=30`,
  };
}

export function enableTotp(req: Request, res: Response, code: unknown) {
  const s = res.locals.session as SessionRow;
  const p = pendingTotp.get(s.id);
  if (!p || Date.now() - p.at > 15 * 60_000) throw new HttpError(400, "Start the setup again.");
  const u = owner()!;
  if (typeof code !== "string" || !checkTotp(u.id, p.secret, code))
    throw new HttpError(400, "That code didn't match. Check the phone's time is automatic and try the newest code.");
  const codes = Array.from({ length: 8 }, () => randomBytes(5).toString("hex"));
  db.prepare("UPDATE users SET totp = ?, recovery = ? WHERE id = ?").run(
    seal(p.secret),
    JSON.stringify(codes.map((c) => sha(c))),
    u.id,
  );
  pendingTotp.delete(s.id);
  logEvent("2step-on", "2-step sign-in turned on", req);
  return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

export function disableTotp(req: Request) {
  requireRecent(req);
  db.prepare("UPDATE users SET totp = NULL, recovery = NULL").run();
  logEvent("2step-off", "2-step sign-in turned off", req);
}

export function securityLog(limit = 100): SecurityEvent[] {
  return db
    .prepare("SELECT * FROM security_log ORDER BY id DESC LIMIT ?")
    .all(Math.min(500, Math.max(1, limit))) as SecurityEvent[];
}

/** For the forgotten-password command: removes the login, keeps every other record. */
export function resetLogin() {
  db.exec("DELETE FROM sessions; DELETE FROM users;");
  logEvent("login-reset", "Login removed from the command line; a new account can be created");
}
