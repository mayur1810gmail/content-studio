import { addDays, bestTimes } from "./analytics.ts";
import { todayLocal } from "./context.ts";
import { db } from "./db/index.ts";

/**
 * Puts an idea's unscheduled drafts (not posted, not rejected) on the next
 * free days, at most 2 posts a day, at my best posting hour (or 19:00).
 * Only dates are set: nothing is approved or posted.
 */
export function scheduleIdea(ideaId: number, perDay = 2): number {
  const drafts = db
    .prepare(
      `SELECT d.id FROM drafts d LEFT JOIN schedule s ON s.draftId = d.id
       WHERE d.ideaId = ? AND d.status IN ('draft','approved') AND s.id IS NULL ORDER BY d.id`,
    )
    .all(ideaId) as { id: number }[];
  if (!drafts.length) return 0;
  const slot = bestTimes(90).bestSlot;
  const time = `${String(slot?.hour ?? 19).padStart(2, "0")}:00`;
  const count = db.prepare("SELECT COUNT(*) AS n FROM schedule WHERE date = ?");
  const insert = db.prepare("INSERT INTO schedule (draftId, date, time) VALUES (?, ?, ?)");
  let date = todayLocal(1);
  for (const d of drafts) {
    for (let guard = 0; guard < 365 && (count.get(date) as { n: number }).n >= perDay; guard++) date = addDays(date, 1);
    insert.run(d.id, date, time);
  }
  return drafts.length;
}
