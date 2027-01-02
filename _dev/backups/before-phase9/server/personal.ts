import type { Bill, Expense, Habit, MyDay, Note, PersonalTask } from "../shared/types.ts";
import { todayLocal } from "./context.ts";
import { db, now, transaction } from "./db/index.ts";
import { HttpError } from "./lib/http.ts";

/**
 * Personal manager: tasks (with repeats and reminders), habits, notes,
 * bills and a simple money log. All local; reminders come through the
 * notification center.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const str = (v: unknown, max = 500) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const dateOr = (v: unknown, fallback: string | null) => (typeof v === "string" && DATE.test(v) ? v : fallback);

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};
const addMonth = (date: string) => {
  const [y, m, day] = date.split("-").map(Number);
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(day, last), 12).toLocaleDateString("en-CA");
};

// ---- Tasks ----

type TaskRow = Omit<PersonalTask, "done"> & { done: number };
const toTask = (r: TaskRow): PersonalTask => ({ ...r, done: !!r.done });
const REPEATS = ["none", "daily", "weekly", "monthly"] as const;

export function getTask(id: number): PersonalTask {
  const r = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as TaskRow | undefined;
  if (!r) throw new HttpError(404, "Task not found.");
  return toTask(r);
}

export function listTasks(view = "open"): PersonalTask[] {
  const today = todayLocal();
  const sql: Record<string, string> = {
    open: "done = 0 ORDER BY due IS NULL, due, time IS NULL, time, priority DESC, id",
    today: `done = 0 AND due <= '${today}' ORDER BY due, time IS NULL, time, priority DESC`,
    upcoming: `done = 0 AND due > '${today}' ORDER BY due, time`,
    someday: "done = 0 AND due IS NULL ORDER BY priority DESC, id DESC",
    done: "done = 1 ORDER BY doneAt DESC LIMIT 100",
  };
  return (db.prepare(`SELECT * FROM tasks WHERE ${sql[view] ?? sql.open}`).all() as TaskRow[]).map(toTask);
}

export function saveTask(id: number | null, b: any): PersonalTask {
  const title = str(b.title, 200);
  if (id == null && !title) throw new HttpError(400, "What do you need to do?");
  const cur = id != null ? getTask(id) : null;
  const time =
    b.time === null || b.time === ""
      ? null
      : typeof b.time === "string" && TIME.test(b.time)
        ? b.time
        : (cur?.time ?? null);
  const due = b.due === null || b.due === "" ? null : dateOr(b.due, cur?.due ?? null);
  if (b.due && !DATE.test(b.due)) throw new HttpError(400, "Due date must look like 2027-01-31.");
  const vals = [
    title || cur!.title,
    b.notes !== undefined ? str(b.notes, 4000) || null : (cur?.notes ?? null),
    str(b.list, 40) || cur?.list || "personal",
    // A time without a date means today.
    time && !due ? todayLocal() : due,
    time,
    REPEATS.includes(b.repeat) ? b.repeat : (cur?.repeat ?? "none"),
    Number.isInteger(b.priority) ? Math.max(0, Math.min(2, b.priority)) : (cur?.priority ?? 0),
  ];
  if (id == null) {
    const r = db
      .prepare("INSERT INTO tasks (title, notes, list, due, time, repeat, priority) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(...vals);
    return getTask(Number(r.lastInsertRowid));
  }
  db.prepare(
    "UPDATE tasks SET title = ?, notes = ?, list = ?, due = ?, time = ?, repeat = ?, priority = ? WHERE id = ?",
  ).run(...vals, id);
  return getTask(id);
}

/** Done: repeating tasks move to their next date; others are ticked off. */
export function completeTask(id: number, done = true): PersonalTask {
  const t = getTask(id);
  if (!done) {
    db.prepare("UPDATE tasks SET done = 0, doneAt = NULL WHERE id = ?").run(id);
    return getTask(id);
  }
  if (t.repeat !== "none") {
    const from = t.due ?? todayLocal();
    let next = t.repeat === "daily" ? addDays(from, 1) : t.repeat === "weekly" ? addDays(from, 7) : addMonth(from);
    // Don't leave a repeating task in the past.
    while (next < todayLocal())
      next = t.repeat === "daily" ? addDays(next, 1) : t.repeat === "weekly" ? addDays(next, 7) : addMonth(next);
    db.prepare("UPDATE tasks SET due = ?, doneAt = ? WHERE id = ?").run(next, now(), id);
  } else db.prepare("UPDATE tasks SET done = 1, doneAt = ? WHERE id = ?").run(now(), id);
  return getTask(id);
}

export function deleteTask(id: number) {
  getTask(id);
  db.prepare("DELETE FROM tasks WHERE id = ?").run(id);
}

// ---- Habits ----

type HabitRow = { id: number; name: string; perWeek: number; archived: number };
function habitOf(r: HabitRow): Habit {
  const today = todayLocal();
  const logs = new Set(
    (
      db.prepare("SELECT date FROM habit_logs WHERE habitId = ? AND date >= ?").all(r.id, addDays(today, -400)) as {
        date: string;
      }[]
    ).map((l) => l.date),
  );
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).filter((d) => logs.has(d));
  // Streak: days in a row up to today (or yesterday, if today isn't ticked yet).
  let streak = 0;
  let d = logs.has(today) ? today : addDays(today, -1);
  while (logs.has(d)) {
    streak++;
    d = addDays(d, -1);
  }
  return {
    id: r.id,
    name: r.name,
    perWeek: r.perWeek,
    archived: !!r.archived,
    week,
    streak,
    doneToday: logs.has(today),
  };
}

export const listHabits = (all = false) =>
  (db.prepare(`SELECT * FROM habits ${all ? "" : "WHERE archived = 0"} ORDER BY id`).all() as HabitRow[]).map(habitOf);

export function saveHabit(id: number | null, b: any): Habit {
  const name = str(b.name, 80);
  const perWeek = Math.max(1, Math.min(7, Number(b.perWeek) || 7));
  if (id == null) {
    if (!name) throw new HttpError(400, "Name the habit.");
    const r = db.prepare("INSERT INTO habits (name, perWeek) VALUES (?, ?)").run(name, perWeek);
    id = Number(r.lastInsertRowid);
  } else {
    const cur = db.prepare("SELECT * FROM habits WHERE id = ?").get(id) as HabitRow | undefined;
    if (!cur) throw new HttpError(404, "Habit not found.");
    db.prepare("UPDATE habits SET name = ?, perWeek = ?, archived = ? WHERE id = ?").run(
      name || cur.name,
      b.perWeek !== undefined ? perWeek : cur.perWeek,
      b.archived !== undefined ? (b.archived ? 1 : 0) : cur.archived,
      id,
    );
  }
  return habitOf(db.prepare("SELECT * FROM habits WHERE id = ?").get(id) as HabitRow);
}

export function logHabit(id: number, b: { date?: string; done?: boolean } = {}): Habit {
  const h = db.prepare("SELECT * FROM habits WHERE id = ?").get(id) as HabitRow | undefined;
  if (!h) throw new HttpError(404, "Habit not found.");
  const date = dateOr(b.date, todayLocal())!;
  if (date > todayLocal()) throw new HttpError(400, "Can't tick a day that hasn't come yet.");
  if (b.done === false) db.prepare("DELETE FROM habit_logs WHERE habitId = ? AND date = ?").run(id, date);
  else db.prepare("INSERT OR IGNORE INTO habit_logs (habitId, date) VALUES (?, ?)").run(id, date);
  return habitOf(h);
}

export function findHabit(name: string): number | null {
  const n = name.trim().toLowerCase();
  const rows = db.prepare("SELECT id, name FROM habits WHERE archived = 0").all() as { id: number; name: string }[];
  return (
    (
      rows.find((r) => r.name.toLowerCase() === n) ??
      rows.find((r) => r.name.toLowerCase().includes(n) || n.includes(r.name.toLowerCase()))
    )?.id ?? null
  );
}

export function deleteHabit(id: number) {
  db.prepare("DELETE FROM habits WHERE id = ?").run(id);
}

// ---- Notes ----

type NoteRow = Omit<Note, "pinned"> & { pinned: number };
const toNote = (r: NoteRow): Note => ({ ...r, pinned: !!r.pinned });
export function listNotes(q = ""): Note[] {
  const like = `%${q.trim()}%`;
  return (
    db
      .prepare("SELECT * FROM notes WHERE title LIKE ? OR body LIKE ? ORDER BY pinned DESC, updated DESC LIMIT 200")
      .all(like, like) as NoteRow[]
  ).map(toNote);
}
export function saveNote(id: number | null, b: any): Note {
  const title = str(b.title, 160);
  const body = str(b.body, 20000);
  if (id == null) {
    if (!title && !body) throw new HttpError(400, "Write something first.");
    const r = db.prepare("INSERT INTO notes (title, body, pinned) VALUES (?, ?, ?)").run(title, body, b.pinned ? 1 : 0);
    id = Number(r.lastInsertRowid);
  } else {
    const cur = db.prepare("SELECT * FROM notes WHERE id = ?").get(id) as NoteRow | undefined;
    if (!cur) throw new HttpError(404, "Note not found.");
    db.prepare("UPDATE notes SET title = ?, body = ?, pinned = ?, updated = ? WHERE id = ?").run(
      b.title !== undefined ? title : cur.title,
      b.body !== undefined ? body : cur.body,
      b.pinned !== undefined ? (b.pinned ? 1 : 0) : cur.pinned,
      now(),
      id,
    );
  }
  return toNote(db.prepare("SELECT * FROM notes WHERE id = ?").get(id) as NoteRow);
}
export function deleteNote(id: number) {
  db.prepare("DELETE FROM notes WHERE id = ?").run(id);
}

// ---- Bills ----

type BillRow = Omit<Bill, "autopay" | "nextDue" | "paid"> & { autopay: number };
function billOf(r: BillRow): Bill {
  const today = todayLocal();
  const month = today.slice(0, 7);
  const paid = r.paidMonth === month;
  const due = (ym: string) => {
    const [y, m] = ym.split("-").map(Number);
    const last = new Date(y, m, 0).getDate();
    return `${ym}-${String(Math.min(r.dueDay, last)).padStart(2, "0")}`;
  };
  const nextDue = paid ? due(addMonth(`${month}-01`).slice(0, 7)) : due(month);
  return { ...r, autopay: !!r.autopay, nextDue, paid };
}
export const listBills = () =>
  (db.prepare("SELECT * FROM bills ORDER BY dueDay, id").all() as BillRow[])
    .map(billOf)
    .sort((a, b) => a.nextDue.localeCompare(b.nextDue));

export function saveBill(id: number | null, b: any): Bill {
  const name = str(b.name, 80);
  const dueDay = Number(b.dueDay);
  const amount = Math.max(0, Number(b.amount) || 0);
  if (id == null) {
    if (!name) throw new HttpError(400, "Name the bill.");
    if (!(Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31)) throw new HttpError(400, "Due day is 1 to 31.");
    const r = db
      .prepare("INSERT INTO bills (name, amount, dueDay, category, autopay) VALUES (?, ?, ?, ?, ?)")
      .run(name, amount, dueDay, str(b.category, 40) || null, b.autopay ? 1 : 0);
    id = Number(r.lastInsertRowid);
  } else {
    const cur = db.prepare("SELECT * FROM bills WHERE id = ?").get(id) as BillRow | undefined;
    if (!cur) throw new HttpError(404, "Bill not found.");
    if (b.dueDay !== undefined && !(Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31))
      throw new HttpError(400, "Due day is 1 to 31.");
    db.prepare("UPDATE bills SET name = ?, amount = ?, dueDay = ?, category = ?, autopay = ? WHERE id = ?").run(
      name || cur.name,
      b.amount !== undefined ? amount : cur.amount,
      b.dueDay !== undefined ? dueDay : cur.dueDay,
      b.category !== undefined ? str(b.category, 40) || null : cur.category,
      b.autopay !== undefined ? (b.autopay ? 1 : 0) : cur.autopay,
      id,
    );
  }
  return billOf(db.prepare("SELECT * FROM bills WHERE id = ?").get(id) as BillRow);
}

/** Marks this month paid and logs it as an expense. */
export function payBill(id: number, paid = true): Bill {
  const cur = db.prepare("SELECT * FROM bills WHERE id = ?").get(id) as BillRow | undefined;
  if (!cur) throw new HttpError(404, "Bill not found.");
  const month = todayLocal().slice(0, 7);
  transaction(() => {
    if (paid && cur.paidMonth !== month) {
      db.prepare("UPDATE bills SET paidMonth = ? WHERE id = ?").run(month, id);
      if (cur.amount > 0)
        db.prepare("INSERT INTO expenses (date, amount, kind, category, note) VALUES (?, ?, 'expense', ?, ?)").run(
          todayLocal(),
          cur.amount,
          cur.category || "bills",
          `Paid: ${cur.name}`,
        );
    } else if (!paid) db.prepare("UPDATE bills SET paidMonth = NULL WHERE id = ?").run(id);
  });
  return billOf(db.prepare("SELECT * FROM bills WHERE id = ?").get(id) as BillRow);
}
export function deleteBill(id: number) {
  db.prepare("DELETE FROM bills WHERE id = ?").run(id);
}

// ---- Money log ----

export function listExpenses(month = todayLocal().slice(0, 7)) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new HttpError(400, "Month like 2027-01.");
  const items = db
    .prepare("SELECT * FROM expenses WHERE date LIKE ? ORDER BY date DESC, id DESC")
    .all(`${month}-%`) as Expense[];
  const byCat: Record<string, number> = {};
  let spent = 0;
  let earned = 0;
  for (const e of items) {
    if (e.kind === "income") earned += e.amount;
    else {
      spent += e.amount;
      byCat[e.category] = (byCat[e.category] ?? 0) + e.amount;
    }
  }
  const categories = Object.entries(byCat)
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);
  return { month, items, spent, earned, categories };
}

export function saveExpense(id: number | null, b: any): Expense {
  const amount = Number(b.amount);
  if (!(amount > 0)) throw new HttpError(400, "Amount must be more than 0.");
  const date = dateOr(b.date, todayLocal())!;
  const kind = b.kind === "income" ? "income" : "expense";
  const category = str(b.category, 40).toLowerCase() || "other";
  const note = str(b.note, 300) || null;
  if (id == null) {
    const r = db
      .prepare("INSERT INTO expenses (date, amount, kind, category, note) VALUES (?, ?, ?, ?, ?)")
      .run(date, amount, kind, category, note);
    id = Number(r.lastInsertRowid);
  } else {
    if (!db.prepare("SELECT 1 FROM expenses WHERE id = ?").get(id)) throw new HttpError(404, "Entry not found.");
    db.prepare("UPDATE expenses SET date = ?, amount = ?, kind = ?, category = ?, note = ? WHERE id = ?").run(
      date,
      amount,
      kind,
      category,
      note,
      id,
    );
  }
  return db.prepare("SELECT * FROM expenses WHERE id = ?").get(id) as Expense;
}
export function deleteExpense(id: number) {
  db.prepare("DELETE FROM expenses WHERE id = ?").run(id);
}

// ---- My day: personal + content in one list ----

export function myDay(): MyDay {
  const today = todayLocal();
  const all = listTasks("today");
  const count = (sql: string, ...a: string[]) => (db.prepare(sql).get(...a) as { n: number }).n;
  const content = [
    {
      label: "Drafts to review",
      count: count("SELECT COUNT(*) AS n FROM drafts WHERE status = 'draft'"),
      page: "review",
    },
    {
      label: "Scheduled today",
      count: count("SELECT COUNT(*) AS n FROM schedule WHERE date = ?", today),
      page: "calendar",
    },
    {
      label: "AI replies to paste",
      count: count("SELECT COUNT(*) AS n FROM ai_tasks WHERE status = 'waiting'"),
      page: "flow",
    },
    { label: "New comments", count: count("SELECT COUNT(*) AS n FROM comments WHERE status = 'new'"), page: "inbox" },
    { label: "New ideas", count: count("SELECT COUNT(*) AS n FROM ideas WHERE status = 'new'"), page: "ideas" },
  ].filter((c) => c.count > 0);
  return {
    date: today,
    tasks: all.filter((t) => t.due === today),
    overdue: all.filter((t) => t.due! < today),
    habits: listHabits(),
    bills: listBills().filter((b) => !b.paid && b.nextDue <= addDays(today, 7)),
    content,
  };
}

/** Short text for the assistant: today's tasks and bills. */
export function personalText(): string {
  const d = myDay();
  const lines = [
    ...d.overdue.map((t) => `- overdue: ${t.title} (was due ${t.due})`),
    ...d.tasks.map((t) => `- today${t.time ? ` ${t.time}` : ""}: ${t.title}`),
    ...d.bills.map((b) => `- bill: ${b.name} ₹${b.amount} due ${b.nextDue}`),
    ...d.habits.map((h) => `- habit ${h.name}: ${h.doneToday ? "done today" : "not yet"}, streak ${h.streak}`),
  ];
  return lines.length ? lines.join("\n") : "Nothing personal due today.";
}
