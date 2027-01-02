import { readFileSync } from "node:fs";
import type { Character } from "../shared/types.ts";
import { assetPath, getAsset, requireAsset } from "./assets.ts";
import { db } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";

/**
 * Phase 7: the cast. A character (or product) has one fixed description,
 * repeated word for word in every prompt, and reference pictures from the
 * Library. Tools that accept reference images get them (in-app: the OpenAI
 * edits endpoint; copy-paste: the app tells you which pictures to attach).
 */

type Row = Omit<Character, "refs"> & { refs: string };
const toChar = (r: Row): Character => {
  let refs: number[] = [];
  try {
    refs = JSON.parse(r.refs);
  } catch {
    // damaged row: no references
  }
  return { ...r, refs: refs.filter((x) => Number.isInteger(x)) };
};

export const listCast = () => (db.prepare("SELECT * FROM characters ORDER BY name").all() as Row[]).map(toChar);

export function getCharacter(id: number): Character {
  const r = db.prepare("SELECT * FROM characters WHERE id = ?").get(id) as Row | undefined;
  if (!r) throw new HttpError(404, "Cast member not found.");
  return toChar(r);
}

const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");

function clean(body: any, current?: Character) {
  const name = body?.name !== undefined ? str(body.name, 80) : (current?.name ?? "");
  if (!name) throw new HttpError(400, "Give the character a name.");
  const kind =
    body?.kind === "product" ? "product" : body?.kind === "character" ? "character" : (current?.kind ?? "character");
  const description = body?.description !== undefined ? str(body.description, 1000) : (current?.description ?? "");
  if (!description) throw new HttpError(400, "Describe how they look, in a fixed sentence or two.");
  const refs: number[] = Array.isArray(body?.refs)
    ? [...new Set((body.refs as unknown[]).map((x) => requireAsset(x, "image").id))].slice(0, 8)
    : (current?.refs ?? []);
  let refUrl = body?.refUrl !== undefined ? str(body.refUrl, 500) || null : (current?.refUrl ?? null);
  if (refUrl && !/^https:\/\//i.test(refUrl)) throw new HttpError(400, "The reference link must start with https://");
  const notes = body?.notes !== undefined ? str(body.notes, 1000) || null : (current?.notes ?? null);
  return { name, kind, description, refs: JSON.stringify(refs), refUrl, notes };
}

export function createCharacter(body: any): Character {
  const c = clean(body);
  const r = db
    .prepare("INSERT INTO characters (name, kind, description, refs, refUrl, notes) VALUES (?, ?, ?, ?, ?, ?)")
    .run(c.name, c.kind, c.description, c.refs, c.refUrl, c.notes);
  return getCharacter(Number(r.lastInsertRowid));
}

export function updateCharacter(id: number, body: any): Character {
  const c = clean(body, getCharacter(id));
  db.prepare(
    "UPDATE characters SET name = ?, kind = ?, description = ?, refs = ?, refUrl = ?, notes = ? WHERE id = ?",
  ).run(c.name, c.kind, c.description, c.refs, c.refUrl, c.notes, id);
  return getCharacter(id);
}

export function deleteCharacter(id: number) {
  getCharacter(id);
  db.prepare("DELETE FROM characters WHERE id = ?").run(id);
}

/** Reference pictures as bytes, for the in-app OpenAI edits call (PNG/JPG/WebP only). */
export function referenceImages(id: number | null | undefined) {
  if (!id) return [];
  const c = db.prepare("SELECT * FROM characters WHERE id = ?").get(id) as Row | undefined;
  if (!c) return [];
  return toChar(c)
    .refs.map((a) => getAsset(a))
    .filter((a): a is NonNullable<typeof a> => !!a && ["image/png", "image/jpeg", "image/webp"].includes(a.mime ?? ""))
    .map((a) => ({ bytes: readFileSync(assetPath(a)), mime: a.mime! }));
}

/** The style fields a cast member fills: character or product wording. */
export function castStyle(id: number | null | undefined): { character?: string; product?: string } {
  if (!id) return {};
  const c = db.prepare("SELECT kind, description FROM characters WHERE id = ?").get(id) as
    { kind: string; description: string } | undefined;
  if (!c) return {};
  return c.kind === "product" ? { product: c.description } : { character: c.description };
}
