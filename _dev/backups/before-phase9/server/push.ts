import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";
import { db } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";

/**
 * Web Push with no extra packages: VAPID (RFC 8292) and aes128gcm payload
 * encryption (RFC 8291), using node:crypto. The keys are made on this
 * laptop and kept in the database. Pushes only go out when .env says
 * ALLOW_PUSH=yes, only to the browsers' own push services, and the
 * contact sent with them is PUSH_CONTACT (never your account email).
 */

const env = (k: string) => process.env[k]?.trim() || "";
export const pushAllowed = () => env("ALLOW_PUSH").toLowerCase() === "yes";

const b64u = (b: Buffer) => b.toString("base64url");
const fromB64u = (s: string) => Buffer.from(s.replace(/=+$/, ""), "base64url");

type Vapid = { publicKey: string; privateJwk: JsonWebKey };
let cached: { publicKey: string; key: KeyObject } | null = null;

export function vapidKeys() {
  if (cached) return cached;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'vapid'").get() as { value: string } | undefined;
  let v: Vapid;
  if (row) v = JSON.parse(row.value);
  else {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jwk = publicKey.export({ format: "jwk" });
    const raw = Buffer.concat([Buffer.from([4]), fromB64u(jwk.x!), fromB64u(jwk.y!)]);
    v = { publicKey: b64u(raw), privateJwk: privateKey.export({ format: "jwk" }) };
    db.prepare("INSERT INTO settings (key, value) VALUES ('vapid', ?)").run(JSON.stringify(v));
  }
  cached = { publicKey: v.publicKey, key: createPrivateKey({ key: v.privateJwk as any, format: "jwk" }) };
  return cached;
}

/** Browser push services only (plus a test address set in .env for the local tests). */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
];
export function checkEndpoint(endpoint: string): URL {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    throw new HttpError(400, "That push address is not valid.");
  }
  const test = env("PUSH_TEST_ENDPOINT_PREFIX");
  if (test && endpoint.startsWith(test)) return u;
  if (u.protocol !== "https:" || !PUSH_HOSTS.some((h) => h.test(u.hostname)))
    throw new HttpError(400, "Only the browser's own push service is allowed.");
  return u;
}

function vapidHeader(endpoint: URL) {
  const { publicKey, key } = vapidKeys();
  const head = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const contact = env("PUSH_CONTACT") || "mailto:content-studio@localhost";
  const body = b64u(
    Buffer.from(JSON.stringify({ aud: endpoint.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact })),
  );
  const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}

/** RFC 8291 aes128gcm: one record holding the whole payload. */
export function encryptPayload(p256dh: string, auth: string, payload: Buffer) {
  const uaPublic = fromB64u(p256dh);
  const authSecret = fromB64u(auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new HttpError(400, "Push keys are not valid.");
  const ecdh = createECDH("prime256v1");
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const salt = randomBytes(16);
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ct = Buffer.concat([
    cipher.update(Buffer.concat([payload, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, ct]);
}

type Sub = { id: number; endpoint: string; p256dh: string; auth: string };

export function saveSubscription(b: any) {
  const endpoint = String(b?.endpoint ?? "");
  const p256dh = String(b?.keys?.p256dh ?? "");
  const auth = String(b?.keys?.auth ?? "");
  checkEndpoint(endpoint);
  if (fromB64u(p256dh).length !== 65 || fromB64u(auth).length !== 16)
    throw new HttpError(400, "Push keys are not valid.");
  db.prepare(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, label) VALUES (?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
  ).run(endpoint, p256dh, auth, String(b?.label ?? "").slice(0, 60) || null);
}

export const removeSubscription = (endpoint: string) =>
  db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(String(endpoint));
export const subscriptionCount = () =>
  (db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").get() as { n: number }).n;

/** Sends to every saved phone/browser. Dead subscriptions are removed. */
export async function pushAll(msg: { title: string; body: string; link?: string | null }) {
  if (!pushAllowed()) return { sent: 0, skipped: "ALLOW_PUSH is off" };
  const subs = db.prepare("SELECT * FROM push_subscriptions").all() as Sub[];
  // Only a short title and link leave the laptop, encrypted for the browser.
  const payload = Buffer.from(
    JSON.stringify({ title: msg.title.slice(0, 80), body: msg.body.slice(0, 140), link: msg.link ?? "" }),
  );
  let sent = 0;
  for (const s of subs) {
    try {
      const u = checkEndpoint(s.endpoint);
      const r = await fetch(s.endpoint, {
        method: "POST",
        headers: {
          Authorization: vapidHeader(u),
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: "86400",
          Urgency: "normal",
        },
        body: encryptPayload(s.p256dh, s.auth, payload),
        signal: AbortSignal.timeout(15_000),
      });
      if (r.status === 404 || r.status === 410) removeSubscription(s.endpoint);
      else if (r.ok) sent++;
    } catch (e) {
      console.warn("Push failed:", (e as Error).message);
    }
  }
  return { sent };
}
