import { useEffect, useState } from "react";
import type { Bill, Expense, Habit, MyDay, Note, PersonalTask } from "../../../shared/types.ts";
import { Toast } from "../components/Toast.tsx";
import { api, todayIso, useList } from "../lib/api.ts";

type Tab = "day" | "tasks" | "habits" | "notes" | "money";
const TABS: [Tab, string][] = [
  ["day", "My day"],
  ["tasks", "Tasks"],
  ["habits", "Habits"],
  ["notes", "Notes"],
  ["money", "Money & bills"],
];
const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const lastDays = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (n - 1 - i));
    return d.toLocaleDateString("en-CA");
  });
const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-IN", { weekday: "narrow" });
const niceDate = (iso: string | null) => {
  if (!iso) return "";
  const t = todayIso();
  const tm = new Date();
  tm.setDate(tm.getDate() + 1);
  if (iso === t) return "today";
  if (iso === tm.toLocaleDateString("en-CA")) return "tomorrow";
  if (iso < t) return `overdue · ${iso.slice(5)}`;
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

/** Phase 8: personal manager. Tasks, habits, notes, bills and money, next to the content work. */
export default function Personal({ go }: { go: (page: string) => void }) {
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem("personalTab") as Tab) || "day");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    sessionStorage.setItem("personalTab", tab);
  }, [tab]);
  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="tabs" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {tab === "day" && <Day run={run} go={go} />}
      {tab === "tasks" && <Tasks run={run} />}
      {tab === "habits" && <Habits run={run} />}
      {tab === "notes" && <Notes run={run} />}
      {tab === "money" && <Money run={run} />}
    </>
  );
}

type Run = (f: () => Promise<unknown>, done?: string) => Promise<void>;

function TaskRow({ t, onChange, run }: { t: PersonalTask; onChange: () => void; run: Run }) {
  return (
    <li className={`ptask${t.done ? " done" : ""}${t.priority === 2 ? " high" : ""}`}>
      <input
        type="checkbox"
        checked={t.done}
        aria-label={`Done: ${t.title}`}
        onChange={(e) =>
          run(
            async () => {
              await api(`/personal/tasks/${t.id}/done`, "POST", { done: e.target.checked });
              onChange();
            },
            t.repeat !== "none" && e.target.checked ? `Done. Next one: ${t.repeat}.` : undefined,
          )
        }
      />
      <div className="grow">
        <span className="ptask-title">{t.title}</span>
        <small className="mut">
          {[t.due && niceDate(t.due), t.time, t.repeat !== "none" && `↻ ${t.repeat}`, t.list !== "personal" && t.list]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </div>
      <button
        className="sm ghost danger"
        aria-label={`Delete ${t.title}`}
        onClick={() =>
          run(async () => {
            await api(`/personal/tasks/${t.id}`, "DELETE");
            onChange();
          })
        }
      >
        ✕
      </button>
    </li>
  );
}

function QuickTask({ onAdded, run }: { onAdded: () => void; run: Run }) {
  const [f, setF] = useState({ title: "", due: "", time: "", repeat: "none", priority: 0 });
  const add = () =>
    run(async () => {
      await api("/personal/tasks", "POST", f);
      setF({ title: "", due: "", time: "", repeat: "none", priority: 0 });
      onAdded();
    }, "Task added.");
  return (
    <form
      className="quick-task"
      onSubmit={(e) => {
        e.preventDefault();
        if (f.title.trim()) add();
      }}
    >
      <input
        className="grow"
        value={f.title}
        onChange={(e) => setF({ ...f, title: e.target.value })}
        placeholder="Add a task, e.g. Pay rent"
        aria-label="Task"
      />
      <input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} aria-label="Due date" />
      <input
        type="time"
        value={f.time}
        onChange={(e) => setF({ ...f, time: e.target.value })}
        aria-label="Reminder time"
      />
      <select value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value })} aria-label="Repeat">
        <option value="none">Once</option>
        <option value="daily">Daily</option>
        <option value="weekly">Weekly</option>
        <option value="monthly">Monthly</option>
      </select>
      <select
        value={f.priority}
        onChange={(e) => setF({ ...f, priority: Number(e.target.value) })}
        aria-label="Priority"
      >
        <option value={0}>Normal</option>
        <option value={1}>Medium</option>
        <option value={2}>High</option>
      </select>
      <button className="main" disabled={!f.title.trim()}>
        Add
      </button>
    </form>
  );
}

function HabitDots({ h, onChange, run, days = 7 }: { h: Habit; onChange: () => void; run: Run; days?: number }) {
  const [logged, setLogged] = useState(new Set(h.week));
  useEffect(() => setLogged(new Set(h.week)), [h.week.join()]);
  return (
    <div className="habit-dots">
      {lastDays(days).map((d) => (
        <button
          key={d}
          className={`dot${logged.has(d) ? " on" : ""}`}
          title={d}
          aria-pressed={logged.has(d)}
          aria-label={`${h.name} on ${d}`}
          onClick={() =>
            run(async () => {
              await api(`/personal/habits/${h.id}/log`, "POST", { date: d, done: !logged.has(d) });
              onChange();
            })
          }
        >
          {dayName(d)}
        </button>
      ))}
    </div>
  );
}

function Day({ run, go }: { run: Run; go: (p: string) => void }) {
  const [day, setDay] = useState<MyDay | null>(null);
  const load = () => api<MyDay>("/personal/day").then(setDay, () => {});
  useEffect(() => {
    load();
  }, []);
  if (!day) return null;
  const nothing = !day.tasks.length && !day.overdue.length;
  return (
    <>
      {day.content.length > 0 && (
        <div className="stats">
          {day.content.map((c) => (
            <section
              key={c.label}
              className="clickable"
              onClick={() => go(c.page.replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase()))}
            >
              <span className="mut">{c.label}</span>
              <b>{c.count}</b>
            </section>
          ))}
        </div>
      )}
      <div className="grid">
        <section className="card">
          <h2>Today · {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}</h2>
          <QuickTask onAdded={load} run={run} />
          {nothing && (
            <p className="mut">
              Nothing due today. Add a task above, or ask the Assistant (“remind me to call mom at 7”).
            </p>
          )}
          {day.overdue.length > 0 && <h3 className="err-text">Overdue</h3>}
          <ul className="ptask-list">
            {day.overdue.map((t) => (
              <TaskRow key={t.id} t={t} onChange={load} run={run} />
            ))}
          </ul>
          {day.tasks.length > 0 && day.overdue.length > 0 && <h3>Today</h3>}
          <ul className="ptask-list">
            {day.tasks.map((t) => (
              <TaskRow key={t.id} t={t} onChange={load} run={run} />
            ))}
          </ul>
        </section>
        <section className="card">
          <h2>Habits</h2>
          {!day.habits.length && <p className="mut">No habits yet. Add them in the Habits tab.</p>}
          <ul className="habit-list">
            {day.habits.map((h) => (
              <li key={h.id}>
                <div className="grow">
                  <b>{h.name}</b>
                  <small className="mut">
                    {" "}
                    {h.streak ? `🔥 ${h.streak} day${h.streak > 1 ? "s" : ""}` : "start today"}
                  </small>
                </div>
                <HabitDots h={h} onChange={load} run={run} />
              </li>
            ))}
          </ul>
          <h2>Bills this week</h2>
          {!day.bills.length && <p className="mut">No unpaid bills due in the next 7 days.</p>}
          <ul className="plain-list">
            {day.bills.map((b) => (
              <li key={b.id} className="row">
                <div className="grow">
                  <b>{b.name}</b>{" "}
                  <span className="mut">
                    {rupees(b.amount)} · {niceDate(b.nextDue)}
                  </span>
                </div>
                <button
                  className="sm main alt"
                  onClick={() =>
                    run(async () => {
                      await api(`/personal/bills/${b.id}/pay`, "POST", {});
                      load();
                    }, `${b.name} marked paid.`)
                  }
                >
                  Paid
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

function Tasks({ run }: { run: Run }) {
  const [view, setView] = useState("open");
  const tasks = useList<PersonalTask>(`/personal/tasks?view=${view}`);
  return (
    <section className="card">
      <QuickTask onAdded={tasks.reload} run={run} />
      <div className="seg" role="group" aria-label="Show">
        {[
          ["open", "All open"],
          ["today", "Today"],
          ["upcoming", "Upcoming"],
          ["someday", "No date"],
          ["done", "Done"],
        ].map(([k, l]) => (
          <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>
            {l}
          </button>
        ))}
      </div>
      {!tasks.rows.length && <p className="mut">Nothing here.</p>}
      <ul className="ptask-list">
        {tasks.rows.map((t) => (
          <TaskRow key={t.id} t={t} onChange={tasks.reload} run={run} />
        ))}
      </ul>
      <p className="mut">
        A task with a date and time reminds you at that time (bell, desktop and phone notifications).
      </p>
    </section>
  );
}

function Habits({ run }: { run: Run }) {
  const habits = useList<Habit>("/personal/habits");
  const [name, setName] = useState("");
  const [perWeek, setPerWeek] = useState(7);
  return (
    <div className="grid">
      <section className="card">
        <h2>Habits</h2>
        {!habits.rows.length && (
          <p className="mut">Add something you want to do regularly: gym, reading, 10k steps, posting daily.</p>
        )}
        <ul className="habit-list big">
          {habits.rows.map((h) => (
            <li key={h.id}>
              <div className="grow">
                <b>{h.name}</b>
                <small className="mut">
                  {" "}
                  {h.week.length}/{h.perWeek} this week · {h.streak ? `🔥 ${h.streak}` : "no streak"}
                </small>
                <div className="meter" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, (h.week.length / h.perWeek) * 100)}%` }} />
                </div>
              </div>
              <HabitDots h={h} onChange={habits.reload} run={run} />
              <button
                className="sm ghost danger"
                aria-label={`Delete ${h.name}`}
                onClick={() =>
                  confirm(`Delete ${h.name} and its history?`) &&
                  run(async () => {
                    await api(`/personal/habits/${h.id}`, "DELETE");
                    habits.reload();
                  })
                }
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>New habit</h2>
        <div className="form-grid">
          <label className="span2">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Gym" />
          </label>
          <label>
            Times a week
            <select value={perWeek} onChange={(e) => setPerWeek(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <button
          className="main"
          disabled={!name.trim()}
          onClick={() =>
            run(async () => {
              await api("/personal/habits", "POST", { name, perWeek });
              setName("");
              habits.reload();
            }, "Habit added.")
          }
        >
          Add habit
        </button>
      </section>
    </div>
  );
}

function Notes({ run }: { run: Run }) {
  const [q, setQ] = useState("");
  const notes = useList<Note>(`/personal/notes?q=${encodeURIComponent(q)}`);
  const [draft, setDraft] = useState({ title: "", body: "" });
  const [editing, setEditing] = useState<Record<number, Note>>({});
  const save = (n: Note) =>
    run(async () => {
      await api(`/personal/notes/${n.id}`, "PUT", n);
      setEditing(({ [n.id]: _, ...rest }) => rest);
      notes.reload();
    }, "Saved.");
  return (
    <>
      <section className="card">
        <div className="form-grid">
          <label className="span2">
            New note
            <input
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="Title (optional)"
            />
          </label>
          <label className="span2">
            <textarea
              rows={3}
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              placeholder="Write anything…"
              aria-label="Note"
            />
          </label>
        </div>
        <div className="row">
          <button
            className="main"
            disabled={!draft.title.trim() && !draft.body.trim()}
            onClick={() =>
              run(async () => {
                await api("/personal/notes", "POST", draft);
                setDraft({ title: "", body: "" });
                notes.reload();
              }, "Note saved.")
            }
          >
            Save note
          </button>
          <input
            className="grow"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search notes"
            aria-label="Search notes"
          />
        </div>
      </section>
      <div className="notes-grid">
        {notes.rows.map((n) => {
          const e = editing[n.id];
          return (
            <article key={n.id} className={`card note${n.pinned ? " pinned" : ""}`}>
              {e ? (
                <>
                  <input
                    value={e.title}
                    onChange={(x) => setEditing({ ...editing, [n.id]: { ...e, title: x.target.value } })}
                    aria-label="Title"
                  />
                  <textarea
                    rows={6}
                    value={e.body}
                    onChange={(x) => setEditing({ ...editing, [n.id]: { ...e, body: x.target.value } })}
                    aria-label="Note"
                  />
                  <div className="row">
                    <button className="sm main" onClick={() => save(e)}>
                      Save
                    </button>
                    <button className="sm" onClick={() => setEditing(({ [n.id]: _, ...rest }) => rest)}>
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {n.title && <h3>{n.title}</h3>}
                  <p className="note-body">{n.body}</p>
                  <div className="row note-actions">
                    <small className="mut grow">{n.updated.slice(0, 10)}</small>
                    <button
                      className="sm ghost"
                      aria-label={n.pinned ? "Unpin" : "Pin"}
                      onClick={() => save({ ...n, pinned: !n.pinned })}
                    >
                      {n.pinned ? "★" : "☆"}
                    </button>
                    <button className="sm ghost" onClick={() => setEditing({ ...editing, [n.id]: n })}>
                      Edit
                    </button>
                    <button
                      className="sm ghost danger"
                      onClick={() =>
                        confirm("Delete this note?") &&
                        run(async () => {
                          await api(`/personal/notes/${n.id}`, "DELETE");
                          notes.reload();
                        })
                      }
                    >
                      Delete
                    </button>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}

type MoneyData = {
  month: string;
  items: Expense[];
  spent: number;
  earned: number;
  categories: { category: string; amount: number }[];
};
const CATS = ["food", "travel", "bills", "shopping", "health", "fun", "work", "family", "other"];

function Money({ run }: { run: Run }) {
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [data, setData] = useState<MoneyData | null>(null);
  const bills = useList<Bill>("/personal/bills");
  const [e, setE] = useState({ amount: "", kind: "expense", category: "food", note: "", date: todayIso() });
  const [b, setB] = useState({ name: "", amount: "", dueDay: "5", category: "bills", autopay: false });
  const load = () => api<MoneyData>(`/personal/money?month=${month}`).then(setData, () => {});
  useEffect(() => {
    load();
  }, [month]);
  const max = Math.max(1, ...(data?.categories.map((c) => c.amount) ?? [1]));
  return (
    <>
      <div className="stats">
        <section>
          <span className="mut">Spent</span>
          <b>{rupees(data?.spent ?? 0)}</b>
        </section>
        <section>
          <span className="mut">Earned</span>
          <b>{rupees(data?.earned ?? 0)}</b>
        </section>
        <section>
          <span className="mut">Left</span>
          <b className={(data?.earned ?? 0) - (data?.spent ?? 0) < 0 ? "err-text" : ""}>
            {rupees((data?.earned ?? 0) - (data?.spent ?? 0))}
          </b>
        </section>
        <section>
          <span className="mut">Month</span>
          <input
            type="month"
            value={month}
            onChange={(x) => setMonth(x.target.value || todayIso().slice(0, 7))}
            aria-label="Month"
          />
        </section>
      </div>
      <div className="grid">
        <section className="card">
          <h2>Add spend or income</h2>
          <form
            className="form-grid"
            onSubmit={(x) => {
              x.preventDefault();
              run(async () => {
                await api("/personal/money", "POST", { ...e, amount: Number(e.amount) });
                setE({ ...e, amount: "", note: "" });
                load();
              }, "Saved.");
            }}
          >
            <label>
              Amount (₹)
              <input
                type="number"
                min="0"
                step="1"
                inputMode="decimal"
                value={e.amount}
                onChange={(x) => setE({ ...e, amount: x.target.value })}
              />
            </label>
            <label>
              Type
              <select value={e.kind} onChange={(x) => setE({ ...e, kind: x.target.value })}>
                <option value="expense">Spent</option>
                <option value="income">Earned</option>
              </select>
            </label>
            <label>
              Category
              <select value={e.category} onChange={(x) => setE({ ...e, category: x.target.value })}>
                {CATS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Date
              <input type="date" value={e.date} onChange={(x) => setE({ ...e, date: x.target.value })} />
            </label>
            <label className="span2">
              Note
              <input
                value={e.note}
                onChange={(x) => setE({ ...e, note: x.target.value })}
                placeholder="chai + samosa"
              />
            </label>
            <button className="main span2" disabled={!(Number(e.amount) > 0)}>
              Save
            </button>
          </form>
          <h2>By category</h2>
          {!data?.categories.length && <p className="mut">No spending this month.</p>}
          <ul className="cat-bars">
            {data?.categories.map((c) => (
              <li key={c.category}>
                <span>{c.category}</span>
                <div className="bar-track">
                  <i style={{ width: `${(c.amount / max) * 100}%` }} />
                </div>
                <b>{rupees(c.amount)}</b>
              </li>
            ))}
          </ul>
          <h2>Entries</h2>
          <ul className="plain-list money-list">
            {data?.items.map((x) => (
              <li key={x.id} className="row">
                <span className="mut">{x.date.slice(5)}</span>
                <span className="grow">
                  {x.note || x.category} <span className="chip plain">{x.category}</span>
                </span>
                <b className={x.kind === "income" ? "ok-text" : ""}>
                  {x.kind === "income" ? "+" : "−"}
                  {rupees(x.amount)}
                </b>
                <button
                  className="sm ghost danger"
                  aria-label="Delete entry"
                  onClick={() =>
                    run(async () => {
                      await api(`/personal/money/${x.id}`, "DELETE");
                      load();
                    })
                  }
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <h2>Monthly bills</h2>
          {!bills.rows.length && (
            <p className="mut">Add rent, electricity, internet, phone, EMIs… You'll be reminded 2 days before.</p>
          )}
          <ul className="plain-list bill-list">
            {bills.rows.map((x) => (
              <li key={x.id} className={`row${x.paid ? " paid" : ""}`}>
                <div className="grow">
                  <b>{x.name}</b> <span className="mut">{rupees(x.amount)}</span>
                  <br />
                  <small className="mut">
                    {x.paid ? `paid · next ${niceDate(x.nextDue)}` : `due ${niceDate(x.nextDue)}`}
                    {x.autopay && " · autopay"}
                  </small>
                </div>
                <button
                  className={`sm${x.paid ? "" : " main alt"}`}
                  onClick={() =>
                    run(
                      async () => {
                        await api(`/personal/bills/${x.id}/pay`, "POST", { paid: !x.paid });
                        bills.reload();
                        load();
                      },
                      x.paid ? "Marked unpaid." : `${x.name} paid and logged.`,
                    )
                  }
                >
                  {x.paid ? "Undo" : "Paid"}
                </button>
                <button
                  className="sm ghost danger"
                  aria-label={`Delete ${x.name}`}
                  onClick={() =>
                    confirm(`Delete the bill ${x.name}?`) &&
                    run(async () => {
                      await api(`/personal/bills/${x.id}`, "DELETE");
                      bills.reload();
                    })
                  }
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <h3>Add a bill</h3>
          <div className="form-grid">
            <label className="span2">
              Name
              <input value={b.name} onChange={(x) => setB({ ...b, name: x.target.value })} placeholder="Rent" />
            </label>
            <label>
              Amount (₹)
              <input type="number" min="0" value={b.amount} onChange={(x) => setB({ ...b, amount: x.target.value })} />
            </label>
            <label>
              Due day
              <select value={b.dueDay} onChange={(x) => setB({ ...b, dueDay: x.target.value })}>
                {Array.from({ length: 31 }, (_, i) => (
                  <option key={i + 1}>{i + 1}</option>
                ))}
              </select>
            </label>
            <label className="switch span2">
              <input type="checkbox" checked={b.autopay} onChange={(x) => setB({ ...b, autopay: x.target.checked })} />
              <span>Autopay (no reminder)</span>
            </label>
          </div>
          <button
            className="main"
            disabled={!b.name.trim()}
            onClick={() =>
              run(async () => {
                await api("/personal/bills", "POST", { ...b, amount: Number(b.amount) || 0, dueDay: Number(b.dueDay) });
                setB({ name: "", amount: "", dueDay: "5", category: "bills", autopay: false });
                bills.reload();
              }, "Bill added.")
            }
          >
            Add bill
          </button>
          <p className="mut">Business income and brand payments stay in Money (Manage). This is your personal money.</p>
        </section>
      </div>
    </>
  );
}
