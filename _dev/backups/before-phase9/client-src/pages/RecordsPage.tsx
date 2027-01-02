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
};
type Row = Record<string, any> & { id: number };

export const RECORD_PAGES: Record<string, { path: string; fields: Field[] }> = {
  Accounts: {
    path: "/channels",
    fields: [
      { key: "name", label: "Account name", required: true },
      {
        key: "platform",
        label: "Platform",
        type: "select",
        options: ["YouTube", "Instagram", "Facebook", "LinkedIn", "Spotify", "X"],
      },
      { key: "handle", label: "Handle" },
      { key: "niche", label: "Niche" },
      { key: "link", label: "Link" },
      { key: "followers", label: "Followers", type: "number" },
      { key: "status", label: "Status", type: "select", options: ["planned", "active", "paused"] },
    ],
  },
  Money: {
    path: "/transactions",
    fields: [
      { key: "date", label: "Date", type: "date", required: true },
      { key: "item", label: "Item", required: true },
      { key: "kind", label: "Type", type: "select", options: ["expense", "income"], required: true },
      { key: "amount", label: "Amount ₹", type: "number", required: true },
      { key: "category", label: "Category" },
    ],
  },
  Goals: {
    path: "/goals",
    fields: [
      { key: "goal", label: "Goal", required: true },
      { key: "due", label: "Due date", type: "date" },
      { key: "status", label: "Status", type: "select", options: ["not started", "in progress", "done"] },
      {
        key: "metric",
        label: "Track (optional)",
        type: "select",
        options: Object.keys(GOAL_METRICS),
        labels: GOAL_METRICS,
      },
      { key: "target", label: "Target number", type: "number" },
    ],
  },
};

/** A form plus table for one simple record type. */
export function RecordsPage({ name }: { name: keyof typeof RECORD_PAGES }) {
  const { path, fields } = RECORD_PAGES[name];
  const { rows, error, setError, reload } = useList<Row>(path);
  const [form, setForm] = useState<Record<string, any>>({});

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
      setForm({});
    });

  return (
    <section>
      {error && <p role="alert">{error}</p>}
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {fields.map((f) => (
          <label className="cap" key={f.key}>
            {f.label}
            {f.type === "select" ? (
              <select
                required={f.required}
                value={form[f.key] ?? ""}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              >
                <option value="" />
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
                value={form[f.key] ?? ""}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              />
            )}
          </label>
        ))}
        <button className="main">{form.id ? "Save changes" : "Add"}</button>
        {form.id && (
          <button type="button" onClick={() => setForm({})}>
            Cancel
          </button>
        )}
      </form>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {fields.map((f) => (
                <th key={f.key}>{f.label}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                {fields.map((f) => (
                  <td key={f.key}>{f.labels?.[r[f.key]] ?? r[f.key]}</td>
                ))}
                <td>
                  <button type="button" onClick={() => setForm(r)}>
                    Edit
                  </button>{" "}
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
    </section>
  );
}
