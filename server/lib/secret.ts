import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

/**
 * Encrypts account tokens before they go into the database (AES-256-GCM),
 * so a copied database or backup doesn't leak sign-ins. The key comes from
 * APP_SECRET in .env, or a random key created once in data/.secret.
 */
const KEY_FILE = "data/.secret";
let key: Buffer | undefined;

function getKey(): Buffer {
  if (key) return key;
  const fromEnv = process.env.APP_SECRET?.trim();
  if (fromEnv) return (key = createHash("sha256").update(fromEnv).digest());
  if (!existsSync(KEY_FILE)) {
    mkdirSync("data", { recursive: true });
    writeFileSync(KEY_FILE, randomBytes(32).toString("hex"), { mode: 0o600 });
    try {
      chmodSync(KEY_FILE, 0o600);
    } catch {
      // Windows ignores modes; the data folder is private to this user anyway.
    }
  }
  return (key = createHash("sha256").update(readFileSync(KEY_FILE, "utf8").trim()).digest());
}

export function seal(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function open<T>(sealed: string): T {
  const raw = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", getKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
}

export const SECRET_KEY_FILE = KEY_FILE;
/** True when the key lives in data/.secret (not APP_SECRET in .env). */
export const keyInFile = () => !process.env.APP_SECRET?.trim();
/** Forget the cached key (after a restore swapped data/.secret). */
export function resetKey() {
  key = undefined;
}
