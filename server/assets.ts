import { randomUUID } from "node:crypto";
import { copyFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Asset, AssetKind, Scene, Script } from "../shared/types.ts";
import { db } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";

export const ASSET_DIR = "data/assets";

/** Allowed upload types. Anything else (HTML, scripts, archives…) is refused. */
export const MIME: Record<string, { ext: string; kind: AssetKind }> = {
  "image/png": { ext: "png", kind: "image" },
  "image/jpeg": { ext: "jpg", kind: "image" },
  "image/webp": { ext: "webp", kind: "image" },
  "audio/mpeg": { ext: "mp3", kind: "audio" },
  "audio/wav": { ext: "wav", kind: "audio" },
  "audio/x-wav": { ext: "wav", kind: "audio" },
  "audio/wave": { ext: "wav", kind: "audio" },
  "audio/mp4": { ext: "m4a", kind: "audio" },
  "audio/x-m4a": { ext: "m4a", kind: "audio" },
  "audio/webm": { ext: "webm", kind: "audio" },
  "audio/ogg": { ext: "ogg", kind: "audio" },
  "video/mp4": { ext: "mp4", kind: "video" },
  "video/webm": { ext: "webm", kind: "video" },
};

export const baseMime = (header: unknown) =>
  String(header ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();

type Meta = {
  ideaId?: number | null;
  name?: string | null;
  source?: string | null;
  licence?: string | null;
  notes?: string | null;
};

function insert(file: string, mime: string, size: number, meta: Meta): number {
  const r = db
    .prepare(
      `INSERT INTO assets (ideaId, file, kind, name, mime, size, source, licence, notes, created)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
    )
    .run(
      meta.ideaId ?? null,
      file,
      MIME[mime].kind,
      meta.name ?? null,
      mime,
      size,
      meta.source ?? null,
      meta.licence ?? null,
      meta.notes ?? null,
    );
  return Number(r.lastInsertRowid);
}

/** Saves uploaded bytes as a new asset. */
export function saveBytes(bytes: Buffer, mimeHeader: unknown, meta: Meta): number {
  const mime = baseMime(mimeHeader);
  if (!MIME[mime])
    throw new HttpError(400, "Use an image (PNG, JPG, WebP), audio (MP3, WAV, M4A, WebM, OGG) or video (MP4, WebM).");
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new HttpError(400, "The file is empty.");
  const file = `${randomUUID()}.${MIME[mime].ext}`;
  writeFileSync(`${ASSET_DIR}/${file}`, bytes);
  return insert(file, mime, bytes.length, meta);
}

/** rename, or copy + delete when the temp folder is on another drive (EXDEV on Windows). */
function moveFile(from: string, to: string) {
  try {
    renameSync(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    copyFileSync(from, to);
    unlinkSync(from);
  }
}

/** Moves a file produced on this computer (voice, render) into the library. */
export function adoptFile(path: string, mime: string, meta: Meta): number {
  const file = `${randomUUID()}.${MIME[mime].ext}`;
  moveFile(path, `${ASSET_DIR}/${file}`);
  return insert(file, mime, statSync(`${ASSET_DIR}/${file}`).size, meta);
}

export const getAsset = (id: number) => db.prepare("SELECT * FROM assets WHERE id = ?").get(id) as Asset | undefined;
export const assetPath = (a: Asset) => resolve(ASSET_DIR, a.file);

export function requireAsset(id: unknown, kind: AssetKind): Asset {
  const a = Number.isInteger(id) ? getAsset(id as number) : undefined;
  if (!a || a.kind !== kind) throw new HttpError(400, `Choose an ${kind} from the library.`);
  return a;
}

export const parseScenes = (s: Pick<Script, "scenes" | "script">): Scene[] => {
  if (s.scenes) {
    try {
      const list = JSON.parse(s.scenes);
      if (Array.isArray(list) && list.length) return list;
    } catch {
      // fall through to the plain script text
    }
  }
  return s.script
    .split(/\n\s*\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((narration) => ({ narration, visual: "" }));
};

/** Which video scripts use each asset (voice, music or a scene image). */
export function usage(): Map<number, string[]> {
  const map = new Map<number, string[]>();
  const add = (id: number | null | undefined, what: string) => {
    if (!id) return;
    map.set(id, [...(map.get(id) ?? []), what]);
  };
  for (const s of db.prepare("SELECT * FROM scripts").all() as Script[]) {
    add(s.voiceAssetId, `voice of “${s.title}”`);
    add(s.musicAssetId, `music of “${s.title}”`);
    parseScenes(s).forEach((sc, i) => {
      add(sc.image, `scene ${i + 1} of “${s.title}”`);
      add(sc.clip, `clip of scene ${i + 1} of “${s.title}”`);
    });
  }
  // Ads (Phase 6): images and clips on scenes, even before the video is built.
  for (const a of db.prepare("SELECT title, scenes FROM ad_projects").all() as { title: string; scenes: string }[]) {
    let list: { image?: number | null; clip?: number | null }[] = [];
    try {
      list = JSON.parse(a.scenes);
    } catch {
      // ignore a damaged row
    }
    list.forEach((sc, i) => {
      add(sc.image, `image of ad scene ${i + 1} (“${a.title}”)`);
      add(sc.clip, `clip of ad scene ${i + 1} (“${a.title}”)`);
    });
  }
  // Phase 7: cast reference pictures and social post slides.
  const json = <T>(s: string | null, fallback: T): T => {
    try {
      return s ? (JSON.parse(s) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  for (const c of db.prepare("SELECT name, refs FROM characters").all() as { name: string; refs: string }[])
    json<number[]>(c.refs, []).forEach((id) => add(id, `reference of “${c.name}” (Cast)`));
  for (const p of db.prepare("SELECT title, slides FROM post_projects").all() as { title: string; slides: string }[])
    json<{ image?: number | null; rendered?: number | null }[]>(p.slides, []).forEach((sl, i) => {
      add(sl.image, `picture of slide ${i + 1} (“${p.title}”)`);
      add(sl.rendered, `slide ${i + 1} of “${p.title}”`);
    });
  return map;
}

export function deleteAsset(id: number) {
  const a = getAsset(id);
  if (!a) throw new HttpError(404, "Asset not found.");
  const used = usage().get(id);
  if (used) throw new HttpError(400, `Still used as ${used.join(", ")}. Remove it there first.`);
  db.prepare("DELETE FROM assets WHERE id = ?").run(id);
  rmSync(assetPath(a), { force: true });
}
