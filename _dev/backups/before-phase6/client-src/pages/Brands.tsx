import { useEffect, useState } from "react";
import { BRAND_EVENT_KINDS, BRAND_STAGES, type Brand, type BrandDetail, type Pitch } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { api, copyText, todayIso, useList } from "../lib/api.ts";
import { Toast } from "../components/Toast.tsx";

const FIELDS: [keyof Brand, string, string?][] = [
  ["name", "Brand"],
  ["category", "Category"],
  ["contact", "Contact person"],
  ["email", "Email"],
  ["website", "Website"],
  ["value", "Deal value ₹", "number"],
  ["followUp", "Follow up on", "date"],
];

const money = (n: number | null) => (n ? `₹${n.toLocaleString("en-IN")}` : "");

function PitchCard({
  p,
  onChange,
  onMessage,
  go,
}: {
  p: Pitch;
  onChange: () => void;
  onMessage: (m: string) => void;
  go: (page: string) => void;
}) {
  const [edit, setEdit] = useState({ subject: p.subject ?? "", email: p.email ?? "", dm: p.dm ?? "" });
  useEffect(
    () => setEdit({ subject: p.subject ?? "", email: p.email ?? "", dm: p.dm ?? "" }),
    [p.subject, p.email, p.dm],
  );
  const dirty = edit.subject !== (p.subject ?? "") || edit.email !== (p.email ?? "") || edit.dm !== (p.dm ?? "");
  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) onMessage(done);
      onChange();
    } catch (e) {
      onMessage((e as Error).message);
    }
  };
  const status = (s: Pitch["status"]) =>
    run(() => api(`/pitches/${p.id}`, "PATCH", { ...edit, status: s }), `Marked ${s}.`);

  return (
    <article className="pitch">
      <div className="row">
        <b>Pitch #{p.id}</b>
        <span className="chip">{p.status}</span>
        {p.sent && <span className="mut">sent {p.sent}</span>}
        {p.brief && <span className="mut">· {p.brief.slice(0, 80)}</span>}
        <button
          className="del"
          onClick={() => confirm("Delete this pitch?") && run(() => api(`/pitches/${p.id}`, "DELETE"))}
        >
          Delete
        </button>
      </div>
      {p.status === "generating" && <TaskBox task={p.task} label="pitch" onChange={onChange} onMessage={onMessage} />}
      {p.email && (
        <>
          <label className="cap">
            Subject
            <input value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />
          </label>
          <label className="cap">
            Email
            <textarea rows={8} value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
          </label>
          <label className="cap">
            DM
            <textarea rows={3} value={edit.dm} onChange={(e) => setEdit({ ...edit, dm: e.target.value })} />
          </label>
          <div className="row">
            <button onClick={() => run(() => copyText(`Subject: ${edit.subject}\n\n${edit.email}`), "Email copied.")}>
              Copy email
            </button>
            <button onClick={() => run(() => copyText(edit.dm), "DM copied.")}>Copy DM</button>
            <button disabled={!dirty} onClick={() => run(() => api(`/pitches/${p.id}`, "PATCH", edit), "Saved.")}>
              Save edits
            </button>
          </div>
          <div className="row" hidden={p.status === "won"}>
            <span className="mut">I have…</span>
            {p.status === "draft" && <button onClick={() => status("sent")}>sent it</button>}
            {(p.status === "sent" || p.status === "draft") && (
              <button onClick={() => status("replied")}>got a reply</button>
            )}
            {p.status !== "won" && <button onClick={() => status("won")}>won the deal</button>}
            {p.status !== "lost" && p.status !== "won" && <button onClick={() => status("lost")}>lost it</button>}
          </div>
        </>
      )}
      {p.sampleAd && (
        <details>
          <summary>Sample ad: {p.sampleAd.title}</summary>
          <p className="mut">Hook: {p.sampleAd.hook}</p>
          <ol>
            {p.sampleAd.scenes.map((s, i) => (
              <li key={i}>
                {s.narration} <span className="mut">[{s.visual}]</span>
              </li>
            ))}
          </ol>
          <button
            className="main alt"
            onClick={() =>
              run(async () => {
                await api(`/pitches/${p.id}/script`, "POST");
                go("Videos");
              }, "Sample ad is ready in Videos.")
            }
          >
            {p.scriptId ? "Open sample video in Videos" : "Make sample video"}
          </button>
        </details>
      )}
    </article>
  );
}

function Detail({
  id,
  onChange,
  onMessage,
  go,
}: {
  id: number;
  onChange: () => void;
  onMessage: (m: string) => void;
  go: (page: string) => void;
}) {
  const [b, setB] = useState<BrandDetail | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [event, setEvent] = useState({ kind: "note", text: "", date: todayIso() });
  const [pay, setPay] = useState({ amount: "", item: "", date: todayIso() });
  const [brief, setBrief] = useState("");

  const load = () =>
    api<BrandDetail>(`/brands/${id}/detail`).then(
      (d) => {
        setB(d);
        setForm({ ...d, notes: d.notes ?? "" });
      },
      (e) => onMessage(e.message),
    );
  useEffect(() => {
    load();
  }, [id]);
  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) onMessage(done);
      await load();
      onChange();
    } catch (e) {
      onMessage((e as Error).message);
    }
  };
  if (!b) return null;

  return (
    <section>
      <div className="row">
        <h2>{b.name}</h2>
        {b.received > 0 && <span className="chip">received {money(b.received)}</span>}
        {b.lastContact && <span className="mut">last contact {b.lastContact}</span>}
      </div>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          const { id: _i, created, events, pitches, payments, received, ...data } = form;
          run(() => api(`/brands/${id}`, "PATCH", data), "Brand saved.");
        }}
      >
        {FIELDS.map(([k, label, type]) => (
          <label className="cap" key={k}>
            {label}
            <input
              type={type ?? "text"}
              value={form[k] ?? ""}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            />
          </label>
        ))}
        <label className="cap">
          Stage
          <select value={form.stage ?? "lead"} onChange={(e) => setForm({ ...form, stage: e.target.value })}>
            {BRAND_STAGES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="cap wide">
          Notes
          <input value={form.notes ?? ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </label>
        <button className="main">Save</button>
        <button
          type="button"
          className="del"
          onClick={() =>
            confirm(`Delete ${b.name}, its timeline and pitches? Payments stay in Money.`) &&
            run(() => api(`/brands/${id}`, "DELETE"), "Brand deleted.")
          }
        >
          Delete brand
        </button>
      </form>

      <h3>Pitch</h3>
      <div className="row">
        <input
          className="grow"
          placeholder="What to pitch (optional): e.g. one cat Reel with their new treats, ₹5,000"
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
        />
        <button
          className="main"
          onClick={() =>
            run(async () => {
              await api(`/brands/${id}/pitches`, "POST", { brief });
              setBrief("");
            }, "Writing the pitch with your real numbers…")
          }
        >
          Write pitch + sample ad
        </button>
      </div>
      {b.pitches.map((p) => (
        <PitchCard key={p.id} p={p} onChange={load} onMessage={onMessage} go={go} />
      ))}

      <div className="grid">
        <div>
          <h3>Timeline</h3>
          <div className="row">
            <select aria-label="Kind" value={event.kind} onChange={(e) => setEvent({ ...event, kind: e.target.value })}>
              {BRAND_EVENT_KINDS.filter((k) => k !== "payment").map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <input
              type="date"
              aria-label="Date"
              value={event.date}
              onChange={(e) => setEvent({ ...event, date: e.target.value })}
            />
          </div>
          <input
            placeholder="What happened"
            value={event.text}
            onChange={(e) => setEvent({ ...event, text: e.target.value })}
          />
          <button
            onClick={() =>
              run(async () => {
                await api(`/brands/${id}/events`, "POST", event);
                setEvent({ ...event, text: "" });
              })
            }
          >
            Add to timeline
          </button>
          {b.events.map((e) => (
            <div className="event" key={e.id}>
              <span className="mut">{e.date}</span> <span className="chip">{e.kind}</span> {e.text}
              <button
                className="link"
                onClick={() => run(() => api(`/brand-events/${e.id}`, "DELETE"))}
                aria-label="Delete entry"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <div>
          <h3>Payments</h3>
          <div className="row">
            <input
              className="num"
              type="number"
              min={1}
              placeholder="₹"
              aria-label="Amount"
              value={pay.amount}
              onChange={(e) => setPay({ ...pay, amount: e.target.value })}
            />
            <input
              type="date"
              aria-label="Date"
              value={pay.date}
              onChange={(e) => setPay({ ...pay, date: e.target.value })}
            />
          </div>
          <input
            placeholder="For what (optional)"
            value={pay.item}
            onChange={(e) => setPay({ ...pay, item: e.target.value })}
          />
          <button
            onClick={() =>
              run(async () => {
                await api(`/brands/${id}/payments`, "POST", { ...pay, amount: Number(pay.amount) });
                setPay({ amount: "", item: "", date: todayIso() });
              }, "Payment recorded (also in Money).")
            }
          >
            Record payment
          </button>
          {b.payments.map((p) => (
            <div className="event" key={p.id}>
              <span className="mut">{p.date}</span> {money(p.amount)} · {p.item}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Brand CRM: pipeline, timeline, pitches with real numbers, payments. */
export function Brands({ go }: { go: (page: string) => void }) {
  const brands = useList<Brand>("/brands");
  const [open, setOpen] = useState<number | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const today = todayIso();

  const add = async () => {
    try {
      const { id } = await api("/brands", "POST", {
        ...form,
        stage: "lead",
        value: form.value ? Number(form.value) : null,
      });
      setForm({});
      await brands.reload();
      setOpen(id);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <section>
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          {FIELDS.slice(0, 5).map(([k, label]) => (
            <label className="cap" key={k}>
              {label}
              <input
                required={k === "name"}
                value={form[k] ?? ""}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              />
            </label>
          ))}
          <button className="main">Add brand</button>
        </form>
      </section>
      <div className="board">
        {BRAND_STAGES.map((stage) => {
          const list = brands.rows.filter((b) => (b.stage ?? "lead") === stage);
          const total = list.reduce((n, b) => n + (b.value ?? 0), 0);
          return (
            <section key={stage}>
              <h2>
                {stage} · {list.length}
                {total ? ` · ${money(total)}` : ""}
              </h2>
              {list.map((b) => {
                const due = b.followUp && b.followUp <= today && stage !== "won" && stage !== "lost";
                return (
                  <button
                    key={b.id}
                    className="brand"
                    aria-pressed={open === b.id}
                    onClick={() => setOpen(open === b.id ? null : b.id)}
                  >
                    <b>{b.name}</b>
                    <span className="mut">{[b.category, money(b.value)].filter(Boolean).join(" · ")}</span>
                    {b.followUp && (
                      <span className={due ? "err" : "mut"}>
                        {due ? "⚠ follow up due " : "follow up "}
                        {b.followUp}
                      </span>
                    )}
                  </button>
                );
              })}
            </section>
          );
        })}
      </div>
      {open && (
        <Detail
          key={open}
          id={open}
          onChange={async () => {
            await brands.reload();
            if (!(await api<Brand[]>("/brands")).some((b) => b.id === open)) setOpen(null);
          }}
          onMessage={setMsg}
          go={go}
        />
      )}
      {!brands.rows.length && (
        <p className="mut">Add brands you'd like to work with. Start with ones you already use.</p>
      )}
    </>
  );
}
