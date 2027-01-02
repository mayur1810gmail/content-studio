import { getDailySettings, saveDailySettings } from "../agents/daily.ts";
import { getWeeklySettings, saveWeeklySettings } from "../agents/review.ts";
import { todayLocal } from "../context.ts";
import { db } from "../db/index.ts";
import { enqueue } from "./queue.ts";

/**
 * Local scheduler: once a minute, queues the daily run and the weekly
 * review when they're due (both off by default).
 * If the laptop was off at the set time, it runs at the next start that day.
 */
export function startScheduler() {
  const weekly = () => {
    const w = getWeeklySettings();
    if (!w.enabled) return;
    const today = todayLocal();
    const d = new Date();
    if (w.lastRun === today || d.getDay() !== w.day || d.toTimeString().slice(0, 5) < w.time) return;
    saveWeeklySettings({ lastRun: today });
    enqueue("weekly-review", {}, { maxAttempts: 1 });
    console.log(`Weekly review queued (${today}).`);
  };
  const check = () => {
    try {
      weekly();
    } catch (e) {
      console.warn("Weekly review check failed:", (e as Error).message);
    }
    const s = getDailySettings();
    if (!s.enabled) return;
    const today = todayLocal();
    const hhmm = new Date().toTimeString().slice(0, 5);
    if (s.lastRun === today || hhmm < s.time) return;
    const pending = db.prepare("SELECT 1 FROM jobs WHERE type = 'daily' AND status IN ('queued','running')").get();
    if (pending) return;
    saveDailySettings({ lastRun: today }); // mark first, so a slow run can't be queued twice
    enqueue("daily", { source: "daily" }, { maxAttempts: 1 });
    console.log(`Daily drafts queued (${today} ${hhmm}).`);
  };
  check();
  const timer = setInterval(check, 60_000);
  return { stop: () => clearInterval(timer) };
}
