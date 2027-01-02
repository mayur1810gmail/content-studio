import { ArrowDown, Play, Workflow as WfIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { Workflow, WorkflowRun, WorkflowStep, WorkflowStepType, WorkflowTrigger } from "../../../shared/types.ts";
import { Toast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";

type StepInfo = {
  label: string;
  help: string;
  options: { key: string; label: string; kind: "text" | "number" | "select" | "bool"; choices?: string[] }[];
};
type Info = {
  workflows: Workflow[];
  steps: Record<WorkflowStepType, StepInfo>;
  templates: { name: string; trigger: WorkflowTrigger; steps: WorkflowStep[] }[];
  runs: WorkflowRun[];
};
type Draft = { id?: number; name: string; enabled: boolean; trigger: WorkflowTrigger; steps: WorkflowStep[] };

/** Server times are UTC ("YYYY-MM-DD HH:MM:SS"): show them in local time. */
const local = (utc: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(utc.replace(" ", "T") + "Z").toLocaleString(undefined, opts);

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EMPTY: Draft = {
  name: "",
  enabled: false,
  trigger: { type: "manual" },
  steps: [{ type: "pick-idea", options: {} }],
};
const triggerText = (t: WorkflowTrigger) =>
  t.type === "daily"
    ? `every day at ${t.time}`
    : t.type === "weekly"
      ? `every ${DAYS[t.day]} at ${t.time}`
      : t.type === "idea-added"
        ? "when an idea is added"
        : "when you click Run";

/**
 * Phase 7: custom automations. Pick a trigger and chain steps (pick an idea
 * → agent team → post → repurpose → schedule). Runs wait for you where a
 * paste or review is needed and never post, approve or spend money.
 */
export default function Workflows() {
  const [info, setInfo] = useState<Info | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [msg, setMsg] = useState("");
  const load = () => api<Info>("/workflows").then(setInfo);
  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, []);
  const active = info?.runs.some((r) => r.status === "queued" || r.status === "running" || r.status === "waiting");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => load().catch(() => {}), 3000);
    return () => clearInterval(t);
  }, [active]);

  if (!info) return <p className="mut">Loading…</p>;
  const stepTypes = (Object.keys(info.steps) as WorkflowStepType[]).filter((t) => t !== "approve");

  const save = () =>
    draft &&
    run(async () => {
      if (draft.id) await api(`/workflows/${draft.id}`, "PUT", draft);
      else await api("/workflows", "POST", draft);
      setDraft(null);
      await load();
    }, "Workflow saved.");
  const start = (id: number) =>
    run(async () => {
      await api(`/workflows/${id}/run`, "POST");
      await load();
    }, "Workflow started. Progress shows below.");
  const toggle = (w: Workflow) =>
    run(
      async () => {
        await api(`/workflows/${w.id}`, "PUT", { ...w, enabled: !w.enabled });
        await load();
      },
      w.enabled ? "Turned off." : "Turned on: it runs by itself while the app is open.",
    );
  const del = (w: Workflow) =>
    confirm(`Delete “${w.name}”?`) &&
    run(async () => {
      await api(`/workflows/${w.id}`, "DELETE");
      await load();
    }, "Deleted.");

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="grid">
        <section className="card">
          {draft ? (
            <Builder
              draft={draft}
              setDraft={setDraft}
              steps={info.steps}
              stepTypes={stepTypes}
              onSave={save}
              onCancel={() => setDraft(null)}
            />
          ) : (
            <>
              <div className="row">
                <h2 className="grow">Your workflows</h2>
                <button className="main sm" onClick={() => setDraft(EMPTY)}>
                  + New workflow
                </button>
              </div>
              {info.workflows.length === 0 ? (
                <div className="empty">
                  <WfIcon size={28} aria-hidden="true" />
                  <p>No workflows yet. Start from a template below or build your own.</p>
                </div>
              ) : (
                <ul className="wf-list">
                  {info.workflows.map((w) => (
                    <li key={w.id} className="wf-item">
                      <div className="grow">
                        <b>{w.name}</b>
                        <div className="mut">
                          {triggerText(w.trigger)} · {w.steps.length} step(s)
                          {w.lastRun && ` · last run ${local(w.lastRun, { dateStyle: "medium", timeStyle: "short" })}`}
                        </div>
                        <div className="wf-chain">
                          {w.steps.map((s, i) => (
                            <span key={i} className="chip plain">
                              {info.steps[s.type]?.label ?? s.type}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="stack">
                        <button className="sm main" onClick={() => start(w.id)}>
                          <Play size={14} aria-hidden="true" /> Run
                        </button>
                        {w.trigger.type !== "manual" && (
                          <label className="switch" title="Run by itself">
                            <input type="checkbox" checked={w.enabled} onChange={() => toggle(w)} />
                            <span>{w.enabled ? "On" : "Off"}</span>
                          </label>
                        )}
                        <button className="sm" onClick={() => setDraft({ ...w })}>
                          Edit
                        </button>
                        <button className="sm danger" onClick={() => del(w)}>
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <h2>Templates</h2>
              <ul className="plain-list">
                {info.templates.map((t) => (
                  <li key={t.name} className="row">
                    <span className="grow">
                      <b>{t.name}</b>
                      <small className="mut"> · {triggerText(t.trigger)}</small>
                    </span>
                    <button
                      className="sm"
                      onClick={() => setDraft({ name: t.name, enabled: false, trigger: t.trigger, steps: t.steps })}
                    >
                      Use
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mut">
                Safety: workflows never post, approve or spend money. They stop and wait where the AI needs a pasted
                reply (copy-paste mode) and carry on by themselves afterwards. Timed workflows run while the app is
                running.
              </p>
            </>
          )}
        </section>

        <section className="card">
          <h2>Runs</h2>
          {info.runs.length === 0 ? (
            <p className="mut">No runs yet.</p>
          ) : (
            <ul className="run-list">
              {info.runs.map((r) => {
                const w = info.workflows.find((x) => x.id === r.workflowId);
                return (
                  <li key={r.id}>
                    <details open={r.status !== "done" && r.status !== "failed"}>
                      <summary>
                        <span
                          className={`chip ${r.status === "failed" ? "bad" : r.status === "done" ? "ok" : r.status === "waiting" ? "warn" : ""}`}
                        >
                          {r.status === "waiting" ? "waiting" : r.status}
                        </span>{" "}
                        <b>{w?.name ?? `Workflow #${r.workflowId}`}</b>{" "}
                        <small className="mut">
                          step {Math.min(r.step + 1, w?.steps.length ?? r.step + 1)}/{w?.steps.length ?? "?"} ·{" "}
                          {r.source}
                        </small>
                      </summary>
                      {r.status === "waiting" && (
                        <p className="notice">
                          Waiting for the AI
                          {r.waitKind === "task"
                            ? ": if you use copy and paste, paste the reply on Today or the page it belongs to"
                            : " team: check Studio"}
                          .
                        </p>
                      )}
                      {r.error && <p className="err">{r.error}</p>}
                      <ol className="log">
                        {r.log.map((l, i) => (
                          <li key={i}>
                            <small className="mut">{local(l.at, { timeStyle: "short" })}</small> {l.text}
                          </li>
                        ))}
                      </ol>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Builder({
  draft,
  setDraft,
  steps,
  stepTypes,
  onSave,
  onCancel,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  steps: Record<WorkflowStepType, StepInfo>;
  stepTypes: WorkflowStepType[];
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = draft.trigger;
  const setStep = (i: number, s: WorkflowStep) =>
    setDraft({ ...draft, steps: draft.steps.map((x, j) => (j === i ? s : x)) });
  const move = (i: number, d: number) => {
    const next = [...draft.steps];
    const [s] = next.splice(i, 1);
    next.splice(i + d, 0, s);
    setDraft({ ...draft, steps: next });
  };
  return (
    <>
      <h2>{draft.id ? "Edit workflow" : "New workflow"}</h2>
      <div className="form-grid">
        <label className="span2">
          Name
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Daily horror carousel"
          />
        </label>
        <label>
          Starts
          <select
            value={t.type}
            onChange={(e) => {
              const type = e.target.value;
              setDraft({
                ...draft,
                trigger:
                  type === "daily"
                    ? { type, time: "09:00" }
                    : type === "weekly"
                      ? { type, day: 1, time: "09:00" }
                      : ({ type } as WorkflowTrigger),
              });
            }}
          >
            <option value="manual">When I click Run</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
            <option value="idea-added">When I add an idea</option>
          </select>
        </label>
        {t.type === "weekly" && (
          <label>
            Day
            <select
              value={t.day}
              onChange={(e) => setDraft({ ...draft, trigger: { ...t, day: Number(e.target.value) } })}
            >
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        )}
        {(t.type === "daily" || t.type === "weekly") && (
          <label>
            Time
            <input
              type="time"
              value={t.time}
              onChange={(e) => setDraft({ ...draft, trigger: { ...t, time: e.target.value } })}
            />
          </label>
        )}
        {t.type !== "manual" && (
          <label className="check span2">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            />
            Turned on (runs by itself)
          </label>
        )}
      </div>

      <h3>Steps</h3>
      <ol className="wf-steps">
        {draft.steps.map((s, i) => {
          const info = steps[s.type];
          return (
            <li key={i} className="wf-step">
              {i > 0 && <ArrowDown size={16} className="wf-arrow" aria-hidden="true" />}
              <div className="row">
                <span className="pip">{i + 1}</span>
                <select
                  className="grow"
                  aria-label={`Step ${i + 1}`}
                  value={s.type}
                  onChange={(e) => setStep(i, { type: e.target.value as WorkflowStepType, options: {} })}
                >
                  {stepTypes.map((k) => (
                    <option key={k} value={k}>
                      {steps[k].label}
                    </option>
                  ))}
                </select>
                <button className="sm" disabled={i === 0} aria-label="Move up" onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button
                  className="sm"
                  disabled={i === draft.steps.length - 1}
                  aria-label="Move down"
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
                <button
                  className="sm"
                  disabled={draft.steps.length === 1}
                  aria-label="Remove step"
                  onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, j) => j !== i) })}
                >
                  ✕
                </button>
              </div>
              <small className="mut">{info?.help}</small>
              {info?.options.length > 0 && (
                <div className="form-grid">
                  {info.options.map((o) => {
                    const v = s.options[o.key];
                    const setOpt = (val: string | number | boolean) =>
                      setStep(i, { ...s, options: { ...s.options, [o.key]: val } });
                    return o.kind === "bool" ? (
                      <label key={o.key} className="check span2">
                        <input type="checkbox" checked={!!v} onChange={(e) => setOpt(e.target.checked)} />
                        {o.label}
                      </label>
                    ) : o.kind === "select" ? (
                      <label key={o.key}>
                        {o.label}
                        <select value={String(v ?? "")} onChange={(e) => setOpt(e.target.value)}>
                          <option value="">default</option>
                          {o.choices!.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <label key={o.key} className={o.kind === "text" ? "span2" : ""}>
                        {o.label}
                        <input
                          type={o.kind === "number" ? "number" : "text"}
                          value={String(v ?? "")}
                          onChange={(e) => setOpt(o.kind === "number" ? Number(e.target.value) : e.target.value)}
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="row wrap">
        <button
          disabled={draft.steps.length >= 12}
          onClick={() => setDraft({ ...draft, steps: [...draft.steps, { type: "note", options: {} }] })}
        >
          + Add step
        </button>
        <span className="grow" />
        <button onClick={onCancel}>Cancel</button>
        <button className="main" disabled={!draft.name.trim()} onClick={onSave}>
          Save workflow
        </button>
      </div>
    </>
  );
}
