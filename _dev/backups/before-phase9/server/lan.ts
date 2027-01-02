import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import type { NextFunction, Request, Response } from "express";
import type { Device, PhoneStatus } from "../shared/types.ts";
import { db, now } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";
import { subscriptionCount, vapidKeys } from "./push.ts";

/**
 * Phone access over home Wi-Fi. Off by default: the server listens on
 * 127.0.0.1 only. With LAN_ACCESS=yes it also listens on the home
 * network, but only answers devices that are (1) on a private address
 * (home Wi-Fi, never the internet) and (2) paired with a one-time code
 * shown on the laptop. The laptop itself always works. Pairing and device
 * management are laptop-only.
 */

const env = (k: string) => process.env[k]?.trim() || "";
export const lanEnabled = () => env("LAN_ACCESS").toLowerCase() === "yes";
export const COOKIE = "cs_device";

export function tlsOptions(): { cert: Buffer; key: Buffer } | null {
  const cert = env("LAN_TLS_CERT");
  const key = env("LAN_TLS_KEY");
  if (!cert || !key) return null;
  if (!existsSync(cert) || !existsSync(key)) {
    console.warn("LAN_TLS_CERT / LAN_TLS_KEY not found; phone access stays on http.");
    return null;
  }
  return { cert: readFileSync(cert), key: readFileSync(key) };
}

const strip = (ip: string) => (ip.startsWith("::ffff:") ? ip.slice(7) : ip);
export const isLoopback = (ip: string) => {
  const a = strip(ip);
  return a === "::1" || a.startsWith("127.");
};
export function isLan(ip: string) {
  const a = strip(ip);
  if (/^10\./.test(a) || /^192\.168\./.test(a)) return true;
  const m = a.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return /^f[cd]/i.test(a) || /^fe[89ab]/i.test(a);
}

export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === "IPv4" && !n.internal && isLan(n.address))
    .map((n) => n!.address);
}

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
function cookieOf(req: Request, name: string) {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

function deviceFor(req: Request): number | null {
  const token = cookieOf(req, COOKIE);
  if (!token || token.length < 20) return null;
  const row = db.prepare("SELECT id FROM devices WHERE tokenHash = ?").get(hash(token)) as { id: number } | undefined;
  if (!row) return null;
  db.prepare("UPDATE devices SET lastSeen = ? WHERE id = ?").run(now(), row.id);
  return row.id;
}

const OPEN_PATHS = ["/pair", "/api/phone/claim", "/manifest.webmanifest", "/sw.js", "/icons/", "/assets/"];
const HOSTS = () =>
  new Set([
    "localhost",
    "127.0.0.1",
    "[::1]",
    "::1",
    ...lanAddresses(),
    ...env("LAN_HOSTNAMES")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
  ]);

/**
 * First middleware. Blocks: requests with a foreign Host header (stops
 * DNS-rebinding pages from reaching the local API), anything not from
 * this laptop or the home network, and unpaired home-network devices.
 */
export function guard(req: Request, res: Response, next: NextFunction) {
  const ip = req.socket.remoteAddress ?? "";
  const host = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
  if (!HOSTS().has(host)) return res.status(403).json({ error: "Unknown host." });
  if (isLoopback(ip)) return next();
  if (!lanEnabled() || !isLan(ip)) return res.status(403).json({ error: "Not allowed." });
  (req as Request & { deviceId?: number }).deviceId = deviceFor(req) ?? undefined;
  if ((req as Request & { deviceId?: number }).deviceId) return next();
  if (OPEN_PATHS.some((p) => req.path === p || (p.endsWith("/") && req.path.startsWith(p)))) return next();
  if (req.path.startsWith("/api/")) return res.status(401).json({ error: "Pair this phone first." });
  return res.redirect(302, "/pair");
}

/** Laptop-only routes (pairing, devices). */
export function laptopOnly(req: Request) {
  if (!isLoopback(req.socket.remoteAddress ?? "")) throw new HttpError(403, "Do this on the laptop.");
}

// ---- Pairing ----

let pairing: { code: string; expires: number; tries: number } | null = null;
const attempts = new Map<string, number[]>();

export function startPairing() {
  if (!lanEnabled()) throw new HttpError(400, "Phone access is off. Set LAN_ACCESS=yes in .env and restart.");
  pairing = { code: String(randomInt(0, 1_000_000)).padStart(6, "0"), expires: Date.now() + 5 * 60_000, tries: 0 };
  return { code: pairing.code, expires: new Date(pairing.expires).toISOString() };
}

export function claimPairing(req: Request, res: Response, b: any) {
  const ip = req.socket.remoteAddress ?? "";
  const recent = (attempts.get(ip) ?? []).filter((t) => Date.now() - t < 60_000);
  if (recent.length >= 5) throw new HttpError(429, "Too many tries. Wait a minute.");
  attempts.set(ip, [...recent, Date.now()]);
  const code = String(b?.code ?? "").replace(/\D/g, "");
  if (!pairing || Date.now() > pairing.expires)
    throw new HttpError(400, "No pairing code is active. Start pairing on the laptop.");
  const ok = code.length === 6 && timingSafeEqual(Buffer.from(code), Buffer.from(pairing.code));
  if (!ok) {
    if (++pairing.tries >= 5) pairing = null;
    throw new HttpError(400, "Wrong code.");
  }
  pairing = null;
  const token = randomBytes(32).toString("base64url");
  const name =
    String(b?.name ?? "")
      .trim()
      .slice(0, 60) || "Phone";
  db.prepare("INSERT INTO devices (name, tokenHash, lastSeen) VALUES (?, ?, ?)").run(name, hash(token), now());
  const secure = req.socket && "encrypted" in req.socket && (req.socket as { encrypted?: boolean }).encrypted;
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${60 * 60 * 24 * 365}${secure ? "; Secure" : ""}`,
  );
  return { ok: true, name };
}

export const listDevices = () =>
  db.prepare("SELECT id, name, lastSeen, created FROM devices ORDER BY id").all() as Device[];
export const removeDevice = (id: number) => db.prepare("DELETE FROM devices WHERE id = ?").run(id);

export function phoneStatus(port: number): PhoneStatus {
  const tls = !!tlsOptions();
  const addr = lanAddresses()[0];
  let reason: string | null = null;
  if (!lanEnabled())
    reason = "Off. Set LAN_ACCESS=yes in .env and restart to use the app from your phone on home Wi-Fi.";
  else if (!addr) reason = "No home-network address found on this laptop.";
  else if (!existsSync("dist/client/index.html"))
    reason = "Build the app once (npm run build) so the phone has a page to open.";
  return {
    lan: {
      enabled: lanEnabled(),
      url: lanEnabled() && addr ? `${tls ? "https" : "http"}://${addr}:${port}` : null,
      https: tls,
      reason,
    },
    devices: listDevices(),
    push: { publicKey: vapidKeys().publicKey, subscriptions: subscriptionCount() },
    pairing:
      pairing && Date.now() < pairing.expires
        ? { code: pairing.code, expires: new Date(pairing.expires).toISOString() }
        : null,
  };
}
