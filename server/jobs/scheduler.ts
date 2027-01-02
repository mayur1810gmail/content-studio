import { getDailySettings, saveDailySettings } from "../agents/daily.ts";
import { getWeeklySettings, saveWeeklySettings } from "../agents/review.ts";
import { todayLocal } from "../context.ts";
import { autoPublishDue, syncStats } from "../publish/index.ts";
import { db } from "../db/index.ts";
import { trendsDue } from "../trends.ts";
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
  /** Approved posts whose time has come, on accounts with auto-publish on (off by default). */
  const publishDue = () => {
    const ids = autoPublishDue();
    if (ids.length) console.log(`Auto-publish queued ${ids.length} post(s).`);
  };
  /** Once a day: fetch views for posts the app published (read-only, free). */
  const statsDaily = () => {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'statsSync'").get() as { value: string } | undefined;
    const today = todayLocal();
    if (row?.value === today) return;
    const has = db
      .prepare("SELECT 1 FROM publications WHERE status = 'published' AND target IN ('youtube','instagram')")
      .get();
    if (!has) return;
    db.prepare(
      "INSERT INTO settings (key, value) VALUES ('statsSync', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run(today);
    syncStats().then(
      (r) => r.updated && console.log(`Synced numbers for ${r.updated} post(s).`),
      (e) => console.warn("Stats sync failed:", e.message),
    );
  };
  const check = () => {
    for (const task of [publishDue, statsDaily, trendsDue]) {
      try {
        task();
      } catch (e) {
        console.warn("Scheduler task failed:", (e as Error).message);
      }
    }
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
