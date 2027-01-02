import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { backup as sqliteBackup, DatabaseSync } from "node:sqlite";
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Request } from "express";
import type { BackupFile, BackupInfo, BackupPreview, BackupSettings } from "../shared/types.ts";
import { logEvent } from "./auth.ts";
import { DB_PATH, db, reopenDb } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";
import { SECRET_KEY_FILE, keyInFile, open, resetKey, seal } from "./lib/secret.ts";
import { byteLimit, decryptFile, encryptFile, isEncrypted, unzip, ZipWriter } from "./lib/zip.ts";
import { notify } from "./notifications.ts";
import { getSetting, setSetting } from "./settings.ts";

/**
 * Backups: the database (a consistent snapshot), every library file and,
 * when encrypted, the key that unlocks saved sign-ins. One file, restorable
 * on this or another computer. Restores happen live: a safety backup is
 * made first, then the files are swapped and the database reopened. Your
 * login (account, sessions, security log) is kept as it is now.
 */

const ASSETS = "data/assets";
const WORK = "data/.backup-work";
const NAME = /^content-studio-backup-[\w-]+\.(zip|csbk)$/;
const MAX_UPLOAD = 4 * 1024 ** 3;

const DEFAULTS: BackupSettings = { folder: "", schedule: "off", hour: 3, keep: 7, encrypt: false, hasPassword: false };

type Stored = Omit<BackupSettings, "hasPassword"> & { password?: string; lastAuto?: string };

export const defaultFolder = () => resolve("data/backups");
const stored = (): Stored => ({ ...DEFAULTS, ...getSetting<Partial<Stored>>("backup", {}) });
const folder = () => stored().folder || defaultFolder();

export function backupSettings(): BackupSettings {
  const s = stored();
  return {
    folder: s.folder,
    schedule: s.schedule,
    hour: s.hour,
    keep: s.keep,
    encrypt: s.encrypt && !!s.password,
    hasPassword: !!s.password,
  };
}

export function saveBackupSettings(body: Partial<BackupSettings> & { password?: unknown }) {
  const s = stored();
  if (body.folder !== undefined) {
    const f = String(body.folder ?? "").trim();
    if (f) {
      if (!isAbsolute(f)) throw new HttpError(400, "Use a full folder path, like D:\\Backups\\Content Studio.");
      const inside = relative(resolve(ASSETS), resolve(f));
      if (!inside.startsWith("..") && !isAbsolute(inside))
        throw new HttpError(400, "Pick a folder outside the library folder.");
    }
    s.folder = f;
  }
  if (body.schedule !== undefined) {
    if (!["off", "daily", "weekly"].includes(body.schedule))
      throw new HttpError(400, "Schedule: off, daily or weekly.");
    s.schedule = body.schedule;
  }
  if (body.hour !== undefined) {
    const h = Number(body.hour);
    if (!Number.isInteger(h) || h < 0 || h > 23) throw new HttpError(400, "Hour must be 0–23.");
    s.hour = h;
  }
  if (body.keep !== undefined) {
    const k = Number(body.keep);
    if (!Number.isInteger(k) || k < 1 || k > 60) throw new HttpError(400, "Keep 1–60 backups.");
    s.keep = k;
  }
  if (body.password !== undefined) {
    const p = typeof body.password === "string" ? body.password : "";
    if (p && p.length < 8) throw new HttpError(400, "Backup password: at least 8 characters.");
    s.password = p ? seal(p) : undefined;
    if (!p) s.encrypt = false;
  }
  if (body.encrypt !== undefined) {
    if (body.encrypt && !s.password) throw new HttpError(400, "Set a backup password first.");
    s.encrypt = !!body.encrypt;
  }
  setSetting("backup", s);
  return backupSettings();
}

const savedPassword = () => {
  const s = stored();
  return s.encrypt && s.password ? open<string>(s.password) : "";
};

// ---- making backups ----

async function walk(dir: string, base = dir): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p, base)));
    else if (e.isFile()) out.push(relative(base, p).replace(/\\/g, "/"));
  }
  return out;
}

const stamp = () =>
  new Date()
    .toLocaleString("sv-SE")
    .replace(/[: ]/g, "-")
    .replace(/-(\d\d)$/, "$1");

const schemaVersion = () => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);

function counts() {
  const n = (t: string) => {
    try {
      return Number((db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n);
    } catch {
      return 0;
    }
  };
  return { ideas: n("ideas"), drafts: n("drafts"), assets: n("assets"), tasks: n("tasks"), notes: n("notes") };
}

/** Writes a backup file. Password → encrypted (.csbk) with the sign-in key inside; else a plain .zip. */
export async function createBackup(opts: { password?: string; kind?: "manual" | "auto" | "before-restore" } = {}) {
  const kind = opts.kind ?? "manual";
  const password = opts.password ?? savedPassword();
  const dir = folder();
  await mkdir(dir, { recursive: true });
  await mkdir(WORK, { recursive: true });
  const tag = randomBytes(3).toString("hex");
  const snap = resolve(WORK, `snap-${tag}.db`);
  const zipPath = resolve(WORK, `zip-${tag}.zip`);
  try {
    db.exec(`VACUUM INTO '${snap.replace(/'/g, "''")}'`);
    const zip = await ZipWriter.create(zipPath);
    const files = await walk(ASSETS);
    const manifest = {
      app: "content-studio",
      format: 1,
      schema: schemaVersion(),
      created: new Date().toISOString(),
      kind,
      encrypted: !!password,
      // The sign-in key only travels inside encrypted backups.
      includesKey: !!password && keyInFile() && existsSync(SECRET_KEY_FILE),
      files: files.length,
      counts: counts(),
    };
    await zip.add("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2)));
    await zip.addFile("studio.db", snap);
    for (const f of files) await zip.addFile(`assets/${f}`, join(ASSETS, f));
    if (manifest.includesKey) await zip.addFile("secret.key", SECRET_KEY_FILE);
    await zip.close();
    const name = `content-studio-backup-${stamp()}${kind === "manual" ? "" : `-${kind}`}.${password ? "csbk" : "zip"}`;
    const dest = join(dir, name);
    if (password) await encryptFile(zipPath, dest, password);
    else await rename(zipPath, dest).catch(() => cp(zipPath, dest));
    const size = (await stat(dest)).size;
    if (kind !== "before-restore")
      logEvent("backup", `${name} (${Math.round(size / 1024)} KB${password ? ", encrypted" : ""})`);
    return { name, size, encrypted: !!password };
  } finally {
    await rm(snap, { force: true });
    await rm(zipPath, { force: true });
  }
}

export async function listBackups(): Promise<BackupInfo> {
  const dir = folder();
  const files: BackupFile[] = [];
  if (existsSync(dir))
    for (const name of await readdir(dir)) {
      if (!NAME.test(name)) continue;
      const st = await stat(join(dir, name));
      files.push({
        name,
        size: st.size,
        created: st.mtime.toISOString(),
        encrypted: name.endsWith(".csbk"),
        kind: name.includes("-before-restore") ? "before-restore" : name.includes("-auto") ? "auto" : "manual",
      });
    }
  files.sort((a, b) => b.created.localeCompare(a.created));
  const s = stored();
  return { folder: dir, files, settings: backupSettings(), lastAuto: s.lastAuto ?? null, keyInFile: keyInFile() };
}

export function backupPath(name: string) {
  if (!NAME.test(name)) throw new HttpError(400, "Not a backup file name.");
  const p = join(folder(), name);
  if (!existsSync(p)) throw new HttpError(404, "That backup isn't there any more.");
  return p;
}

export async function deleteBackup(name: string, req: Request) {
  await rm(backupPath(name));
  logEvent("backup-deleted", name, req);
}

// One-time download links (so the download itself needs no extra header).
const links = new Map<string, { name: string; at: number }>();
export function downloadLink(name: string) {
  backupPath(name);
  const t = randomBytes(24).toString("base64url");
  links.set(t, { name, at: Date.now() });
  return t;
}
export function useDownloadLink(t: string) {
  const l = links.get(t);
  links.delete(t);
  if (!l || Date.now() - l.at > 60_000)
    throw new HttpError(410, "That download link has expired. Click Download again.");
  return backupPath(l.name);
}

// ---- restore ----

type Staged = { dir: string; manifest: BackupPreview["manifest"]; at: number };
const staged = new Map<string, Staged>();

async function stage(file: string, password: string): Promise<BackupPreview> {
  for (const [k, v] of staged)
    if (Date.now() - v.at > 30 * 60_000) {
      staged.delete(k);
      await rm(v.dir, { recursive: true, force: true });
    }
  const id = randomBytes(8).toString("hex");
  const dir = resolve(WORK, `restore-${id}`);
  await mkdir(dir, { recursive: true });
  let zipFile = file;
  try {
    if (await isEncrypted(file)) {
      if (!password) throw new HttpError(400, "This backup is encrypted. Enter its password.", "password");
      zipFile = join(dir, "decrypted.zip");
      await decryptFile(file, zipFile, password).catch((e) => {
        throw new HttpError(400, (e as Error).message, "password");
      });
    }
    const names = await unzip(zipFile, dir).catch((e) => {
      throw new HttpError(400, (e as Error).message);
    });
    if (zipFile !== file) await rm(zipFile, { force: true });
    if (!names.includes("manifest.json") || !names.includes("studio.db"))
      throw new HttpError(400, "This isn't a Content Studio backup.");
    const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
    if (manifest.app !== "content-studio") throw new HttpError(400, "This isn't a Content Studio backup.");
    if (Number(manifest.schema) > schemaVersion())
      throw new HttpError(400, "This backup is from a newer version of the app. Update the app first.");
    staged.set(id, { dir, manifest, at: Date.now() });
    return { id, manifest };
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}

export const previewStored = (name: string, password: string) => stage(backupPath(name), password);

/** Saves an uploaded backup (streamed, 4 GB cap) and stages it. */
export async function previewUpload(req: Request, password: string) {
  await mkdir(WORK, { recursive: true });
  const tmp = resolve(WORK, `upload-${randomBytes(6).toString("hex")}`);
  try {
    await pipeline(req, byteLimit(MAX_UPLOAD), createWriteStream(tmp)).catch((e) => {
      throw new HttpError(413, (e as Error).message);
    });
    return await stage(tmp, password);
  } finally {
    await rm(tmp, { force: true });
  }
}

const swapDir = async (from: string, to: string) => {
  try {
    await rename(from, to);
  } catch {
    await cp(from, to, { recursive: true });
    await rm(from, { recursive: true, force: true });
  }
};

export async function applyRestore(id: string, req: Request) {
  const s = staged.get(id);
  if (!s) throw new HttpError(404, "Pick the backup again (the preview expired).");
  staged.delete(id);
  const safety = await createBackup({ kind: "before-restore" });

  // Keep today's login: account, sessions and security history.
  const keep = {
    users: db.prepare("SELECT * FROM users").all() as Record<string, unknown>[],
    sessions: db.prepare("SELECT * FROM sessions").all() as Record<string, unknown>[],
    log: db.prepare("SELECT * FROM security_log").all() as Record<string, unknown>[],
  };
  // 2-step secrets are sealed with today's key; open them now, seal again after.
  const totp = keep.users.map((u) => (u.totp ? open<string>(String(u.totp)) : null));
  const newKey = join(s.dir, "secret.key");
  const swapKey = keyInFile() && existsSync(newKey);

  const oldAssets = `data/.assets-before-restore-${Date.now()}`;
  // SQLite's own backup copies the restored database into place page by
  // page, with proper locks, so it works even if another program (or
  // `npm run daily`) has the file open. Then reopen and bring it up to date.
  const src = new DatabaseSync(join(s.dir, "studio.db"), { readOnly: true });
  try {
    await sqliteBackup(src, resolve(DB_PATH));
  } finally {
    src.close();
  }
  reopenDb(() => {});
  if (existsSync(ASSETS)) await swapDir(ASSETS, oldAssets);
  if (existsSync(join(s.dir, "assets"))) await swapDir(join(s.dir, "assets"), ASSETS);
  else await mkdir(ASSETS, { recursive: true });
  if (swapKey) {
    await writeFile(SECRET_KEY_FILE, await readFile(newKey));
    resetKey();
  }

  const put = (table: string, rows: Record<string, unknown>[]) => {
    db.exec(`DELETE FROM ${table}`);
    for (const r of rows) {
      const cols = Object.keys(r);
      db.prepare(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(
        ...(cols.map((c) => r[c]) as never[]),
      );
    }
  };
  db.exec("PRAGMA foreign_keys = OFF; BEGIN");
  try {
    put(
      "users",
      keep.users.map((u, i) => ({ ...u, totp: totp[i] ? seal(totp[i]) : null })),
    );
    put("sessions", keep.sessions);
    put("security_log", keep.log);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }

  // Sign-ins saved with a key we don't have can't be used: ask to reconnect.
  let reconnect = 0;
  for (const c of db.prepare("SELECT platform, secret FROM connections").all() as {
    platform: string;
    secret: string;
  }[]) {
    try {
      open(c.secret);
    } catch {
      reconnect++;
      db.prepare("UPDATE connections SET status = 'error', error = ? WHERE platform = ?").run(
        "Restored from a backup without its key. Disconnect and connect again.",
        c.platform,
      );
    }
  }
  await rm(s.dir, { recursive: true, force: true });
  rm(oldAssets, { recursive: true, force: true }).catch(() => {});
  logEvent("restore", `Restored backup from ${s.manifest.created} (safety copy ${safety.name})`, req);
  return { safety: safety.name, reconnect };
}

export async function discardStaged(id: string) {
  const s = staged.get(id);
  staged.delete(id);
  if (s) await rm(s.dir, { recursive: true, force: true });
}

// ---- schedule ----

let running = false;
export async function backupDue(date = new Date()) {
  const s = stored();
  if (s.schedule === "off" || running) return null;
  if (date.getHours() < s.hour) return null;
  const last = s.lastAuto ? new Date(s.lastAuto) : null;
  const gapDays = s.schedule === "daily" ? 1 : 7;
  if (last && date.getTime() - last.getTime() < gapDays * 86400_000 - 3 * 3600_000) return null;
  running = true;
  try {
    const made = await createBackup({ kind: "auto" });
    setSetting("backup", { ...stored(), lastAuto: date.toISOString() });
    // Keep the newest `keep` automatic backups; manual ones are never removed.
    const autos = (await listBackups()).files.filter((f) => f.kind === "auto");
    for (const f of autos.slice(s.keep)) await rm(join(folder(), f.name), { force: true });
    return made;
  } catch (e) {
    notify({
      key: `backup-failed-${date.toISOString().slice(0, 10)}`,
      kind: "backup",
      title: "Automatic backup failed",
      body: (e as Error).message,
      link: "system",
    });
    return null;
  } finally {
    running = false;
  }
}

export function startBackupTimer() {
  const ms = Number(process.env.BACKUP_CHECK_MS) || 10 * 60_000;
  setTimeout(() => backupDue().catch(() => {}), Math.min(30_000, ms)).unref();
  setInterval(() => backupDue().catch(() => {}), ms).unref();
}

export const backupFileName = (p: string) => basename(p);
