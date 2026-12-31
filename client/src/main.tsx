import { useEffect, useState } from "react";
import { Icon } from "./icons.tsx";
import { createRoot } from "react-dom/client";
import Studio from "./Studio.tsx";
import Videos from "./Videos.tsx";
import "./style.css";

type Row = Record<string, any>;
const PAGES = ["Overview", "Accounts", "Studio", "Videos", "Pipeline", "Calendar", "Analytics", "Brands", "Money", "Goals"];
const FORMS: Record<string, string[]> = { Accounts: ["account name", "platform", "handle", "niche", "link", "followers", "status"], Brands: ["brand", "contact", "stage", "value", "follow up date"], Money: ["date", "item", "income", "expense"], Goals: ["goal", "due date", "status"] };
async function call(path: string, method = "GET", data?: object) {
  const r = await fetch("/api" + path, { method, headers: { "Content-Type": "application/json" }, body: data && JSON.stringify(data) });
  if (!r.ok) throw new Error("Request failed. Check the terminal.");
  return r.json();
}
const sum = (rows: Row[], k: string) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);

function App() {
  const [page, setPage] = useState("Overview");
  const [drafts, setDrafts] = useState<Row[]>([]);
  const [rows, setRows] = useState<Record<string, Row[]>>({ Brands: [], Money: [], Goals: [] });
  const [form, setForm] = useState<Row>({});
  const [error, setError] = useState("");
  const load = async () => {
    try {
      setDrafts(await call("/drafts"));
      const all = await Promise.all(Object.keys(FORMS).map(async (k) => [k, await call("/records/" + k)]));
      setRows(Object.fromEntries(all)); setError("");
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { load(); setForm({}); }, [page]);
  const act = async (path: string, method: string, data?: object) => { try { await call(path, method, data); await load(); } catch (e) { setError((e as Error).message); } };
  const count = (s: string) => drafts.filter((d) => d.status === s).length;
  const today = new Date().toLocaleDateString("en-CA");
  const card = (d: Row) => (
    <div className="item" key={d.id}>
      <b className="label"><Icon name={d.platform} />{d.platform}</b><span className="mut">{d.idea}</span>
      <select aria-label="Status" value={d.status} onChange={(e) => act(`/drafts/${d.id}`, "PATCH", { status: e.target.value })}>{["draft", "approved", "posted"].map((s) => <option key={s}>{s}</option>)}</select>
      <input type="date" aria-label="Publish date" value={d.date ?? ""} onChange={(e) => act(`/drafts/${d.id}/plan`, "PATCH", { date: e.target.value })} />
    </div>
  );
  const table = (name: string) => (
    <section>
      <form onSubmit={(e) => { e.preventDefault(); const { id, ...data } = form; call("/records/" + name, "POST", data).then(() => (id ? call(`/records/${name}/${id}`, "DELETE") : null)).then(load).then(() => setForm({})).catch((x) => setError(x.message)); }} className="fields">
        {FORMS[name].map((f, i) => <label className="cap" key={f}>{f}<input required={i === 0} type={f.includes("date") ? "date" : ["income", "expense", "value"].includes(f) ? "number" : "text"} value={form[f] ?? ""} onChange={(e) => setForm({ ...form, [f]: e.target.value })} /></label>)}
        <button className="main">{form.id ? "Save changes" : "Add"}</button>
      </form>
      <div className="scroll"><table><thead><tr>{FORMS[name].map((f) => <th key={f}>{f}</th>)}<th /></tr></thead>
        <tbody>{(rows[name] ?? []).map((r) => <tr key={r.id}>{FORMS[name].map((f) => <td key={f}>{r[f]}</td>)}<td><button type="button" onClick={() => setForm(r)}>Edit</button> <button onClick={() => act(`/records/${name}/${r.id}`, "DELETE")}>Delete</button></td></tr>)}</tbody></table></div>
    </section>
  );

  return (
    <div className="shell">
      <nav><strong>Content OS</strong>{PAGES.map((p) => <button key={p} aria-current={p === page} onClick={() => setPage(p)}><Icon name={p} />{p}</button>)}</nav>
      <div className="content">
        <h1 className="title">{page}</h1>
        {error && <p role="alert">{error}</p>}
        <div hidden={page !== "Studio"}><Studio /></div>
        {page === "Videos" && <Videos />}
        {page === "Overview" && <>
          <div className="stats">{[["Drafts", count("draft")], ["Approved", count("approved")], ["Posted", count("posted")], ["Total views", sum(drafts, "views")], ["Net ₹", sum(rows.Money, "income") - sum(rows.Money, "expense")]].map(([k, v]) => <section key={k}><span className="mut">{k}</span><b>{v}</b></section>)}</div>
          <section><h2>Publishing progress</h2><progress max={drafts.length || 1} value={count("posted")} /><span className="mut"> {count("posted")} of {drafts.length} posted</span></section>
          <section><h2>Due today or overdue</h2>{drafts.filter((d) => d.date && d.date <= today && d.status !== "posted").map(card)}</section>
        </>}
        {page === "Pipeline" && <div className="board">{["draft", "approved", "posted"].map((s) => <section key={s}><h2>{s} · {count(s)}</h2>{drafts.filter((d) => d.status === s).map(card)}</section>)}</div>}
        {page === "Calendar" && <div className="board">{Array.from({ length: 14 }, (_, i) => { const x = new Date(); x.setDate(x.getDate() + i); const day = x.toLocaleDateString("en-CA"); return <section key={day}><h2>{x.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</h2>{drafts.filter((d) => d.date === day).map(card)}</section>; })}</div>}
        {page === "Analytics" && <section><h2>Enter views for posted content</h2>{drafts.filter((d) => d.status === "posted").map((d) => <div className="metric" key={d.id}><span>{d.platform}: {d.idea}</span><progress max={Math.max(1, ...drafts.map((x) => x.views || 0))} value={d.views || 0} /><input type="number" min="0" aria-label="Views" defaultValue={d.views ?? ""} onBlur={(e) => e.target.value && act(`/drafts/${d.id}/plan`, "PATCH", { views: Number(e.target.value) })} /></div>)}</section>}
        {FORMS[page] && table(page)}
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
