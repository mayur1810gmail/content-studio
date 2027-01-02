import { useState } from "react";
import { GOAL_METRICS } from "../../../shared/types.ts";
import { api, useList } from "../lib/api.ts";

export type Field = {
  key: string;
  label: string;
  type?: "text" | "number" | "date" | "select";
  options?: string[];
  /** Display names for select options. */
  labels?: Record<string, string>;
  required?: boolean;
  placeholder?: string;
};
type Row = Record<string, any> & { id: number };

export const RECORD_PAGES: Record<string, { path: string; fields: Field[] }> = {
  Accounts: {
    path: "/channels",
    fields: [
      { key: "name", label: "Account name", placeholder: "Raat Ki Kahani", required: true },
      {
        key: "platform",
        label: "Platform",
        type: "select",
        options: ["YouTube", "Instagram", "Facebook", "LinkedIn", "Spotify", "X"],
      },
      { key: "handle", label: "Handle", placeholder: "@raatkikahani" },
      { key: "niche", label: "Niche", placeholder: "Horror stories" },
      { key: "link", label: "Link", placeholder: "https://…" },
      { key: "followers", label: "Followers", placeholder: "12000", type: "number" },
      { key: "status", label: "Status", type: "select", options: ["planned", "active", "paused"] },
    ],
  },
  Money: {
    path: "/transactions",
    fields: [
      { key: "date", label: "Date", type: "date", required: true },
      { key: "item", label: "Item", placeholder: "Ring light", required: true },
      { key: "kind", label: "Type", type: "select", options: ["expense", "income"], required: true },
      { key: "amount", label: "Amount ₹", placeholder: "1899", type: "number", required: true },
      { key: "category", label: "Category", placeholder: "gear, food, brand deal…" },
    ],
  },
  Goals: {
    path: "/goals",
    fields: [
      { key: "goal", label: "Goal", placeholder: "Reach 10K subscribers", required: true },
      { key: "due", label: "Due date", type: "date" },
      { key: "status", label: "Status", type: "select", options: ["not started", "in progress", "done"] },
      {
        key: "metric",
        label: "Track (optional)",
        type: "select",
        options: Object.keys(GOAL_METRICS),
        labels: GOAL_METRICS,
      },
      { key: "target", label: "Target number", placeholder: "10000", type: "number" },
    ],
  },
};

const today = () => new Date().toLocaleDateString("en-CA");
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const DEFAULTS: Record<string, () => Record<string, any>> = {
  Money: () => ({ date: today(), kind: "expense" }),
  Accounts: () => ({ status: "active" }),
  Goals: () => ({ status: "not started" }),
};
const SINGULAR: Record<string, string> = { Accounts: "account", Money: "entry", Goals: "goal" };

/** Totals shown above the list. */
function Summary({ name, rows }: { name: string; rows: Row[] }) {
  if (!rows.length) return null;
  if (name === "Money") {
    const income = rows.filter((r) => r.kind === "income").reduce((n, r) => n + Number(r.amount || 0), 0);
    const spend = rows.filter((r) => r.kind !== "income").reduce((n, r) => n + Number(r.amount || 0), 0);
    return (
      <div className="growth-kpis records-kpis">
        <div className="kpi">
          <span>Income</span>
          <b className="up">{inr(income)}</b>
        </div>
        <div className="kpi">
          <span>Spent</span>
          <b className="down">{inr(spend)}</b>
        </div>
        <div className="kpi">
          <span>Net</span>
          <b className={income - spend >= 0 ? "up" : "down"}>{inr(income - spend)}</b>
        </div>
      </div>
    );
  }
  if (name === "Accounts") {
    const f = rows.reduce((n, r) => n + Number(r.followers || 0), 0);
    return (
      <div className="growth-kpis records-kpis">
        <div className="kpi">
          <span>Accounts</span>
          <b>{rows.length}</b>
        </div>
        <div className="kpi">
          <span>Followers in all</span>
          <b>{f.toLocaleString("en-IN")}</b>
        </div>
      </div>
    );
  }
  const done = rows.filter((r) => r.status === "done").length;
  return (
    <div className="growth-kpis records-kpis">
      <div className="kpi">
        <span>Goals</span>
        <b>{rows.length}</b>
      </div>
      <div className="kpi">
        <span>Done</span>
        <b className="up">{done}</b>
      </div>
      <div className="kpi">
        <span>In progress</span>
        <b>{rows.filter((r) => r.status === "in progress").length}</b>
      </div>
    </div>
  );
}

function Cell({ f, r }: { f: Field; r: Row }) {
  const v = r[f.key];
  if (v === null || v === undefined || v === "") return <span className="mut">–</span>;
  if (f.key === "amount") return <b className={r.kind === "income" ? "up" : ""}>{inr(Number(v))}</b>;
  if (f.key === "kind" || f.key === "status")
    return (
      <span
        className={`chip${v === "income" || v === "done" || v === "active" ? " done" : v === "in progress" ? " running" : ""}`}
      >
        {v}
      </span>
    );
  if (f.key === "link" && /^https:\/\//.test(String(v)))
    return (
      <a href={String(v)} target="_blank" rel="noreferrer noopener">
        open
      </a>
    );
  if (f.type === "number") return <>{Number(v).toLocaleString("en-IN")}</>;
  return <>{f.labels?.[v] ?? v}</>;
}

/** A form plus table for one simple record type. */
export function RecordsPage({ name }: { name: keyof typeof RECORD_PAGES }) {
  const { path, fields } = RECORD_PAGES[name];
  const { rows, error, setError, reload } = useList<Row>(path);
  const fresh = () => DEFAULTS[name]?.() ?? {};
  const [form, setForm] = useState<Record<string, any>>(fresh);
  const [q, setQ] = useState("");

  const run = async (f: () => Promise<unknown>) => {
    try {
      await f();
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const submit = () =>
    run(async () => {
      const { id, created, ...data } = form;
      if (id) await api(`${path}/${id}`, "PATCH", data);
      else await api(path, "POST", data);
      setForm(fresh());
    });

  const shown = q
    ? rows.filter((r) =>
        fields.some((f) =>
          String(r[f.key] ?? "")
            .toLowerCase()
            .includes(q.toLowerCase()),
        ),
      )
    : rows;

  return (
    <>
      <section>
        <div className="row">
          <h2>{form.id ? `Edit ${SINGULAR[name]}` : `Add ${SINGULAR[name]}`}</h2>
        </div>
        {error && (
          <p role="alert" className="notice bad">
            {error}
          </p>
        )}
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {fields.map((f) => (
            <label className="cap" key={f.key}>
              <span>
                {f.label}
                {f.required && (
                  <span className="req" aria-hidden="true">
                    {" "}
                    *
                  </span>
                )}
              </span>
              {f.type === "select" ? (
                <select
                  required={f.required}
                  value={form[f.key] ?? ""}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                >
                  <option value="">Choose…</option>
                  {f.options!.map((o) => (
                    <option key={o} value={o}>
                      {f.labels?.[o] ?? o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  required={f.required}
                  type={f.type ?? "text"}
                  inputMode={f.type === "number" ? "decimal" : undefined}
                  placeholder={f.placeholder}
                  value={form[f.key] ?? ""}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                />
              )}
            </label>
          ))}
          <div className="form-actions">
            <button className="main">{form.id ? "Save changes" : "Add"}</button>
            {form.id && (
              <button type="button" className="ghost" onClick={() => setForm(fresh())}>
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>
      <section>
        <div className="row">
          <h2>
            {name} <span className="mut">· {rows.length}</span>
          </h2>
          {rows.length > 5 && (
            <input
              className="auto"
              style={{ width: 220 }}
              type="search"
              placeholder="Search…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label={`Search ${name}`}
            />
          )}
        </div>
        <Summary name={name} rows={rows} />
        {rows.length === 0 ? (
          <p className="empty">Nothing here yet. Add your first {SINGULAR[name]} above.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {fields.map((f) => (
                    <th key={f.key} className={f.type === "number" ? "num" : undefined}>
                      {f.label}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={form.id === r.id ? "editing" : undefined}>
                    {fields.map((f) => (
                      <td key={f.key} className={f.type === "number" ? "num" : undefined}>
                        <Cell f={f} r={r} />
                      </td>
                    ))}
                    <td className="actions">
                      <button type="button" onClick={() => (setForm(r), scrollTo({ top: 0, behavior: "smooth" }))}>
                        Edit
                      </button>
                      <button
                        className="danger"
                        type="button"
                        onClick={() => confirm("Delete this row?") && run(() => api(`${path}/${r.id}`, "DELETE"))}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
