import type { AppNotification } from "../shared/types.ts";
import { todayLocal } from "./context.ts";
import { db } from "./db/index.ts";
import { pushAll, pushAllowed } from "./push.ts";

/**
 * Notification center: things that need you (a reply to paste, a failed
 * job, a reminder, a bill, a brand comment). Shown under the bell in the
 * app; the open app also shows them as desktop notifications if you allow
 * it, and phones get a push when ALLOW_PUSH=yes.
 */

type Row = Omit<AppNotification, "read"> & { read: number };
const toN = (r: Row): AppNotification => ({ ...r, read: !!r.read });

export function notify(n: { key?: string; kind: string; title: string; body?: string; link?: string | null }) {
  const r = db
    .prepare(
      "INSERT INTO notifications (key, kind, title, body, link) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING",
    )
    .run(n.key ?? null, n.kind, n.title.slice(0, 160), (n.body ?? "").slice(0, 600), n.link ?? null);
  if (!r.changes) return null;
  const id = Number(r.lastInsertRowid);
  if (pushAllowed())
    pushAll({ title: n.title, body: n.body ?? "", link: n.link }).then(
      (x) => x.sent && db.prepare("UPDATE notifications SET pushed = 1 WHERE id = ?").run(id),
      () => {},
    );
  return id;
}

export const listNotifications = (limit = 50) =>
  (db.prepare("SELECT * FROM notifications ORDER BY id DESC LIMIT ?").all(limit) as Row[]).map(toN);
export const unreadCount = () =>
  (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE read = 0").get() as { n: number }).n;
export function markRead(id: number | "all") {
  if (id === "all") db.prepare("UPDATE notifications SET read = 1 WHERE read = 0").run();
  else db.prepare("UPDATE notifications SET read = 1 WHERE id = ?").run(id);
}
export const clearRead = () => db.prepare("DELETE FROM notifications WHERE read = 1").run();

const PAGE_OF: Record<string, string> = {
  review: "analytics",
  pitch: "brands",
  "ad-script": "ad-maker",
  "ad-plan": "ad-maker",
  "ad-scene": "ad-maker",
  "post-plan": "post-maker",
  repurpose: "repurpose",
  chat: "assistant",
  drafts: "studio",
  replies: "inbox",
  "trend-brief": "trends",
  "voice-learn": "voices",
  hooks: "hook-lab",
};

const localNow = () => {
  const d = new Date();
  return { date: todayLocal(), time: d.toTimeString().slice(0, 5), day: d.getDate(), month: todayLocal().slice(0, 7) };
};

/** Looks for new things that need you. Runs every minute; each thing notifies once. */
export function checkNotifications() {
  // Only recent work, so the first start doesn't flood the bell with old items.
  const recent = "datetime('now', '-1 day')";
  for (const t of db
    .prepare(`SELECT id, kind FROM ai_tasks WHERE status = 'waiting' AND created > ${recent}`)
    .all() as { id: number; kind: string }[])
    notify({
      key: `task:${t.id}`,
      kind: "paste",
      title: "An AI reply is waiting for you",
      body: `Copy the ${t.kind} prompt into your AI and paste the reply.`,
      link: `#${PAGE_OF[t.kind] ?? "flow"}`,
    });
  for (const j of db
    .prepare(`SELECT id, type, error FROM jobs WHERE status = 'failed' AND COALESCE(finished, created) > ${recent}`)
    .all() as { id: number; type: string; error: string | null }[])
    notify({
      key: `job:${j.id}`,
      kind: "failed",
      title: `A ${j.type} job failed`,
      body: j.error ?? "",
      link: "#automation",
    });
  for (const r of db
    .prepare(
      `SELECT r.id, w.name, r.error FROM workflow_runs r JOIN workflows w ON w.id = r.workflowId
       WHERE r.status = 'failed' AND COALESCE(r.finished, r.created) > ${recent}`,
    )
    .all() as { id: number; name: string; error: string | null }[])
    notify({
      key: `wf:${r.id}`,
      kind: "failed",
      title: `Workflow "${r.name}" stopped`,
      body: r.error ?? "",
      link: "#workflows",
    });

  const now = localNow();
  // Personal reminders: tasks due today with a time that has come.
  for (const t of db
    .prepare("SELECT id, title, due, time FROM tasks WHERE done = 0 AND due = ? AND time IS NOT NULL AND time <= ?")
    .all(now.date, now.time) as { id: number; title: string; due: string; time: string }[])
    notify({
      key: `ptask:${t.id}:${t.due}`,
      kind: "reminder",
      title: `Reminder: ${t.title}`,
      body: `Due ${t.time}`,
      link: "#personal",
    });
  // Bills: due within 2 days (or overdue this month) and not paid.
  for (const b of db.prepare("SELECT id, name, amount, dueDay, autopay, paidMonth FROM bills").all() as {
    id: number;
    name: string;
    amount: number;
    dueDay: number;
    autopay: number;
    paidMonth: string | null;
  }[]) {
    if (b.paidMonth === now.month || b.autopay) continue;
    const last = new Date(Number(now.month.slice(0, 4)), Number(now.month.slice(5, 7)), 0).getDate();
    const due = Math.min(b.dueDay, last);
    if (due - now.day <= 2)
      notify({
        key: `bill:${b.id}:${now.month}`,
        kind: "bill",
        title:
          due < now.day
            ? `${b.name} is overdue`
            : `${b.name} is due ${due === now.day ? "today" : due === now.day + 1 ? "tomorrow" : `on ${due} ${new Date(Number(now.month.slice(0, 4)), Number(now.month.slice(5, 7)) - 1, due).toLocaleDateString("en-IN", { month: "short" })}`}`,
        body: b.amount ? `₹${b.amount.toLocaleString("en-IN")}` : "",
        link: "#personal",
      });
  }
}

let timer: NodeJS.Timeout | null = null;
export function startNotificationTimer() {
  if (timer) return;
  const ms = Math.max(2000, Number(process.env.NOTIFY_CHECK_MS) || 60_000);
  const tick = () => {
    try {
      checkNotifications();
    } catch (e) {
      console.warn("Notification check failed:", (e as Error).message);
    }
  };
  setTimeout(tick, 1500);
  timer = setInterval(tick, ms);
  timer.unref?.();
}
