import { useEffect, useState } from "react";
import type { Action, AiTask, Brand, DraftListItem, MyDay, RunWithSteps } from "../../../shared/types.ts";
import { Icon } from "../components/Icon.tsx";
import { SetupChecklist } from "../components/SetupChecklist.tsx";
import { api, copyText, todayIso, useList } from "../lib/api.ts";

type Props = {
  drafts: DraftListItem[];
  act: (path: string, method: string, data?: object) => void;
  go: (page: string) => void;
};

/** Consecutive days, ending today or yesterday, with at least one post. */
function streak(drafts: DraftListItem[]): number {
  // posted is stored in UTC ("YYYY-MM-DD HH:MM:SS"); convert to local dates.
  const days = new Set(
    drafts.filter((d) => d.posted).map((d) => new Date(d.posted!.replace(" ", "T") + "Z").toLocaleDateString("en-CA")),
  );
  const day = new Date();
  if (!days.has(day.toLocaleDateString("en-CA"))) day.setDate(day.getDate() - 1);
  let n = 0;
  while (days.has(day.toLocaleDateString("en-CA"))) {
    n++;
    day.setDate(day.getDate() - 1);
  }
  return n;
}

/** "Today's 30 minutes": what to post, what to review, what the team needs. */
export function Today({ drafts, act, go }: Props) {
  const runs = useList<RunWithSteps>("/runs");
  const actions = useList<Action>("/actions");
  const tasks = useList<AiTask>("/tasks/open");
  const brands = useList<Brand>("/brands");
  const [copied, setCopied] = useState(0);
  const [day, setDay] = useState<MyDay | null>(null);
  const loadDay = () => api<MyDay>("/personal/day").then(setDay, () => {});
  useEffect(() => {
    loadDay();
  }, []);
  const personal = day ? [...day.overdue, ...day.tasks] : [];
  const habitsLeft = day?.habits.filter((h) => !h.doneToday) ?? [];
  const today = todayIso();
  const due = drafts
    .filter((d) => d.date && d.date <= today && (d.status === "draft" || d.status === "approved"))
    .sort((a, b) => (a.date! < b.date! ? -1 : 1));
  const review = drafts.filter((d) => d.status === "draft");
  const postedToday = drafts.filter(
    (d) => d.posted && new Date(d.posted.replace(" ", "T") + "Z").toLocaleDateString("en-CA") === today,
  ).length;
  const waiting = runs.rows.filter((r) => r.status === "waiting");
  const failed = runs.rows.filter((r) => r.status === "failed");
  const working = runs.rows.filter((r) => r.status === "running");
  const followUps = brands.rows.filter(
    (b) => b.followUp && b.followUp <= today && b.stage !== "won" && b.stage !== "lost",
  );
  const openActions = actions.rows.filter((a) => !a.done);

  return (
    <>
      <SetupChecklist drafts={drafts} go={go} />
      {day && (personal.length > 0 || habitsLeft.length > 0 || day.bills.length > 0) && (
        <section className="my-day-card">
          <div className="section-head">
            <h2>My day</h2>
            <button className="sm" onClick={() => go("Personal")}>
              Open
            </button>
          </div>
          <ul className="plain-list">
            {personal.slice(0, 5).map((t) => (
              <li key={t.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    onChange={() => api(`/personal/tasks/${t.id}/done`, "POST", {}).then(loadDay, () => {})}
                  />{" "}
                  {t.title}
                  <span className={t.due! < today ? "err" : "mut"}>
                    {" "}
                    · {t.due! < today ? "overdue" : (t.time ?? "today")}
                  </span>
                </label>
              </li>
            ))}
            {day.bills.map((b) => (
              <li key={`b${b.id}`}>
                🧾 {b.name}{" "}
                <span className="mut">
                  · ₹{b.amount.toLocaleString("en-IN")} due {b.nextDue.slice(5)}
                </span>
              </li>
            ))}
            {habitsLeft.length > 0 && (
              <li className="mut">Habits left today: {habitsLeft.map((h) => h.name).join(", ")}</li>
            )}
          </ul>
        </section>
      )}
      <div className="stats">
        <section>
          <span className="mut">Streak</span>
          <b>🔥 {streak(drafts)} day(s)</b>
        </section>
        <section>
          <span className="mut">Posted today</span>
          <b>{postedToday}</b>
        </section>
        <section>
          <span className="mut">Due now</span>
          <b>{due.length}</b>
        </section>
        <section>
          <span className="mut">Drafts to review</span>
          <b>{review.length}</b>
        </section>
      </div>

      {(waiting.length > 0 || failed.length > 0 || working.length > 0) && (
        <section>
          <h2>Agent team</h2>
          {working.map((r) => (
            <p key={r.id}>● Working on “{r.idea}”</p>
          ))}
          {waiting.map((r) => (
            <p key={r.id}>
              ⏸ “{r.idea}” needs your paste. <button onClick={() => go("Studio")}>Open Studio</button>
            </p>
          ))}
          {failed.map((r) => (
            <p key={r.id} className="err">
              ✕ “{r.idea}”: {r.error} <button onClick={() => go("Automation")}>See details</button>
            </p>
          ))}
        </section>
      )}

      {(openActions.length > 0 || followUps.length > 0 || tasks.rows.length > 0) && (
        <section>
          <h2>This week</h2>
          {openActions.map((a) => (
            <label className="check" key={a.id}>
              <input
                type="checkbox"
                onChange={() => api(`/actions/${a.id}`, "PATCH", { done: true }).then(actions.reload, () => {})}
              />{" "}
              {a.text}
              {a.why && <span className="mut"> · {a.why}</span>}
            </label>
          ))}
          {followUps.map((b) => (
            <p key={b.id}>
              ☐ Follow up with <b>{b.name}</b> (due {b.followUp}){" "}
              <button onClick={() => go("Brands")}>Open Brands</button>
            </p>
          ))}
          {tasks.rows.map((t) => (
            <p key={t.id} className={t.status === "failed" ? "err" : ""}>
              {t.status === "failed" ? "✕" : "⏸"}{" "}
              {t.kind === "review" ? "Weekly review" : t.kind === "pitch" ? "Brand pitch" : "Ad video step"}{" "}
              {t.status === "failed" ? `failed: ${t.error}` : "needs your paste."}{" "}
              <button onClick={() => go(t.kind === "review" ? "Review" : t.kind === "pitch" ? "Brands" : "Ad maker")}>
                Open
              </button>
            </p>
          ))}
        </section>
      )}

      <section>
        <h2>1. Post what's due · {due.length}</h2>
        {!due.length && <p className="mut">Nothing due. Schedule drafts in Calendar, or run the agent team.</p>}
        {due.map((d) => (
          <div className="item" key={d.id}>
            <b className="label">
              <Icon name={d.platform} />
              {d.platform} <span className="mut">· {d.date === today ? "today" : `overdue since ${d.date}`}</span>
            </b>
            <span className="mut">{d.idea}</span>
            <details>
              <summary>Show text</summary>
              <pre>{d.body}</pre>
            </details>
            <div className="row">
              <button
                onClick={() =>
                  copyText(d.body).then(() => {
                    setCopied(d.id);
                  })
                }
              >
                {copied === d.id ? "Copied" : "Copy text"}
              </button>
              <button className="main" onClick={() => act(`/drafts/${d.id}`, "PATCH", { status: "posted" })}>
                Mark posted
              </button>
              <button onClick={() => act(`/drafts/${d.id}/plan`, "PATCH", { date: "" })}>Unschedule</button>
            </div>
          </div>
        ))}
      </section>

      <div className="grid equal">
        <section>
          <h2>2. Review drafts · {review.length}</h2>
          <p className="mut">Approve or reject new drafts in Studio. Approved drafts are never overwritten.</p>
          <button onClick={() => go("Studio")}>Open Studio</button>
        </section>

        <section>
          <h2>3. Add ideas</h2>
          <p className="mut">Anything you noticed today. The analyst scores them and the daily run picks the best.</p>
          <button onClick={() => go("Ideas")}>Open Ideas</button>
        </section>

        <section>
          <h2>Once a week</h2>
          <p className="mut">
            Enter the week's numbers, then run the weekly review. Its lessons steer the next ideas and scripts.
          </p>
          <button onClick={() => go("Analytics")}>Enter numbers</button>{" "}
          <button onClick={() => go("Review")}>Weekly review</button>
        </section>
      </div>
    </>
  );
}
