import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { KeyStatus, SecurityOverview, SystemStatus } from "../shared/types.ts";
import { autostartFile, autostartOn, autostartScript } from "./autostart.ts";
import { backupSettings } from "./backup.ts";
import { db } from "./db/index.ts";
import { keyInFile } from "./lib/secret.ts";
import { lanEnabled, tlsOptions } from "./lan.ts";
import { getSetting } from "./settings.ts";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** The System page (background running, storage) and the Security page's overview. */

const bootedAt = new Date().toISOString();
export const inBackground = () => process.env.BACKGROUND === "1";

function folderSize(dir: string): number {
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    n += e.isDirectory() ? folderSize(p) : e.isFile() ? statSync(p).size : 0;
  }
  return n;
}

export function systemStatus(): SystemStatus {
  let log: string[] = [];
  if (inBackground() && existsSync("data/logs/server.log"))
    log = readFileSync("data/logs/server.log", "utf8").split(/\r?\n/).filter(Boolean).slice(-40);
  const build = "dist/client/index.html";
  return {
    mode: inBackground() ? "background" : "dev",
    started: bootedAt,
    pid: process.pid,
    node: process.version,
    port: Number(process.env.PORT) || 3001,
    platform: process.platform,
    autostart: autostartOn(),
    autostartPath: autostartFile(),
    built: existsSync(build) ? statSync(build).mtime.toISOString() : null,
    dbBytes: existsSync("data/studio.db") ? statSync("data/studio.db").size : 0,
    assetBytes: folderSize("data/assets"),
    log,
  };
}

export function setAutostart(on: boolean) {
  if (process.platform !== "win32") throw new Error("Start-with-Windows is for Windows only.");
  const f = autostartFile();
  if (on) {
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, autostartScript(), "utf8");
  } else rmSync(f, { force: true });
  return autostartOn();
}

// ---- Security overview ----

const KEYS: { name: string; purpose: string; group: KeyStatus["group"] }[] = [
  { name: "APP_SECRET", purpose: "Encrypts saved sign-ins", group: "app" },
  { name: "ANTHROPIC_API_KEY", purpose: "Claude API (paid)", group: "ai" },
  { name: "OPENAI_API_KEY", purpose: "ChatGPT text and images (paid)", group: "ai" },
  { name: "GEMINI_API_KEY", purpose: "Gemini text, images, voice", group: "ai" },
  { name: "ELEVENLABS_API_KEY", purpose: "ElevenLabs voice (paid)", group: "media" },
  { name: "SARVAM_API_KEY", purpose: "Sarvam Indian voices", group: "media" },
  { name: "AZURE_SPEECH_KEY", purpose: "Azure voices", group: "media" },
  { name: "KLING_API_KEY", purpose: "Kling AI video (paid)", group: "media" },
  { name: "GOOGLE_CLIENT_ID", purpose: "YouTube sign-in app", group: "accounts" },
  { name: "GOOGLE_CLIENT_SECRET", purpose: "YouTube sign-in app", group: "accounts" },
  { name: "LINKEDIN_CLIENT_ID", purpose: "LinkedIn sign-in app", group: "accounts" },
  { name: "LINKEDIN_CLIENT_SECRET", purpose: "LinkedIn sign-in app", group: "accounts" },
];

const FLAGS: { name: string; on: string; off: string }[] = [
  { name: "ALLOW_PAID_AI", on: "Paid AI calls allowed", off: "Paid AI locked" },
  { name: "ALLOW_PAID_MEDIA", on: "Paid images/voice/video allowed", off: "Paid media locked" },
  { name: "ALLOW_PUBLISHING", on: "Posting to your accounts allowed", off: "Posting locked" },
  { name: "ALLOW_PUSH", on: "Phone push on", off: "Phone push off" },
  { name: "LAN_ACCESS", on: "Phone access on home Wi-Fi", off: "Laptop only" },
];

const set = (k: string) => !!process.env[k]?.trim();
const yes = (k: string) => process.env[k]?.trim().toLowerCase() === "yes";

export function securityOverview(): SecurityOverview {
  const user = db.prepare("SELECT totp, passChanged FROM users LIMIT 1").get() as
    { totp: string | null; passChanged: string } | undefined;
  const connections = (
    db.prepare("SELECT platform, name, status, updated FROM connections ORDER BY platform").all() as {
      platform: string;
      name: string | null;
      status: string;
      updated: string | null;
    }[]
  ).map((c) => ({ ...c, encrypted: true }));
  const sessions = Number((db.prepare("SELECT count(*) AS n FROM sessions").get() as { n: number }).n);
  const devices = Number((db.prepare("SELECT count(*) AS n FROM devices").get() as { n: number }).n);
  const failed = Number(
    (
      db
        .prepare("SELECT count(*) AS n FROM security_log WHERE event LIKE '%failed' AND at > datetime('now','-7 days')")
        .get() as { n: number }
    ).n,
  );
  const bs = backupSettings();
  const lastBackup = getSetting<{ lastAuto?: string }>("backup", {}).lastAuto ?? null;

  const checks: SecurityOverview["checks"] = [];
  const add = (ok: boolean, title: string, fix: string, level: "warn" | "info" = "warn") =>
    checks.push({ ok, title, fix: ok ? "" : fix, level });
  add(!!user?.totp, "2-step sign-in", "Turn on 2-step sign-in below (any authenticator app).");
  add(
    !user || Date.now() - Date.parse(user.passChanged.replace(" ", "T") + "Z") < 365 * 86400_000,
    "Password changed in the last year",
    "Change your password.",
    "info",
  );
  add(
    !keyInFile(),
    "Sign-in key kept in .env",
    "Add APP_SECRET=<long random text> to .env, then reconnect accounts. Today the key sits in data/.secret next to the database, so a copy of the data folder holds both.",
    "info",
  );
  add(bs.schedule !== "off", "Automatic backups", "Turn on daily or weekly backups on the System page.");
  add(bs.schedule === "off" || bs.encrypt, "Backups encrypted", "Set a backup password on the System page.", "info");
  add(
    !lanEnabled() || !!tlsOptions(),
    "Phone access uses https",
    "Set LAN_TLS_CERT and LAN_TLS_KEY (see the setup guide).",
  );
  add(
    failed < 5,
    "No run of wrong passwords this week",
    `${failed} wrong password tries in 7 days: see the activity list.`,
  );
  add(existsSync(".env"), ".env file present", "Copy .env.example to .env.", "info");

  return {
    checks,
    keys: KEYS.map((k) => ({ ...k, set: set(k.name) })),
    flags: FLAGS.map((f) => ({ name: f.name, on: yes(f.name), label: yes(f.name) ? f.on : f.off })),
    connections,
    sessions,
    devices,
    keyInFile: keyInFile(),
    lastBackup,
  };
}
