import { BRAND_EVENT_KINDS, type Brand, type BrandDetail, type BrandEvent } from "../shared/types.ts";
import { listPitches } from "./agents/pitch.ts";
import { todayLocal } from "./context.ts";
import { db, transaction } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";

/** Brand CRM: timeline of contacts, pitches, payments. */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function requireBrand(id: number): Brand {
  const b = db.prepare("SELECT * FROM brands WHERE id = ?").get(id) as Brand | undefined;
  if (!b) throw new HttpError(404, "Brand not found.");
  return b;
}

/** Adds a timeline entry; contacts (not notes) also update "last contact". */
export function addEvent(brandId: number, kind: string, text: string, date = todayLocal()) {
  requireBrand(brandId);
  if (!(BRAND_EVENT_KINDS as readonly string[]).includes(kind))
    throw new HttpError(400, `kind must be one of: ${BRAND_EVENT_KINDS.join(", ")}.`);
  if (!DATE.test(date)) throw new HttpError(400, "date must look like 2027-01-31.");
  const clean = text.trim().slice(0, 2000);
  if (!clean) throw new HttpError(400, "Write what happened.");
  return transaction(() => {
    const r = db
      .prepare("INSERT INTO brand_events (brandId, date, kind, text) VALUES (?, ?, ?, ?)")
      .run(brandId, date, kind, clean);
    if (kind !== "note")
      db.prepare("UPDATE brands SET lastContact = ? WHERE id = ? AND (lastContact IS NULL OR lastContact < ?)").run(
        date,
        brandId,
        date,
      );
    return Number(r.lastInsertRowid);
  });
}

export function brandDetail(id: number): BrandDetail {
  const brand = requireBrand(id);
  const events = db
    .prepare("SELECT * FROM brand_events WHERE brandId = ? ORDER BY date DESC, id DESC")
    .all(id) as BrandEvent[];
  const payments = db
    .prepare("SELECT id, date, item, amount FROM transactions WHERE brandId = ? AND kind = 'income' ORDER BY date DESC")
    .all(id) as BrandDetail["payments"];
  return { ...brand, events, pitches: listPitches(id), payments, received: payments.reduce((n, p) => n + p.amount, 0) };
}

/** Money received from a brand: an income row in Money plus a timeline entry. */
export function recordPayment(brandId: number, body: { amount?: unknown; date?: unknown; item?: unknown }) {
  const brand = requireBrand(brandId);
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, "amount must be more than 0.");
  const date = body.date ? String(body.date) : todayLocal();
  if (!DATE.test(date)) throw new HttpError(400, "date must look like 2027-01-31.");
  const item =
    String(body.item ?? "")
      .trim()
      .slice(0, 200) || `Payment from ${brand.name}`;
  return transaction(() => {
    const r = db
      .prepare(
        "INSERT INTO transactions (date, item, kind, amount, category, brandId) VALUES (?, ?, 'income', ?, 'brand deal', ?)",
      )
      .run(date, item, amount, brandId);
    addEvent(brandId, "payment", `₹${amount} received: ${item}`, date);
    return Number(r.lastInsertRowid);
  });
}
