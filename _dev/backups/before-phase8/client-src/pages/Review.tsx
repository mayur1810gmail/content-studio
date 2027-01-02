import { useEffect, useState } from "react";
import type { Insight, Review as ReviewT, WeeklySettings } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { api } from "../lib/api.ts";
import { Toast } from "../components/Toast.tsx";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TONE: Record<Insight["tone"], string> = { good: "✓", bad: "!", info: "•", todo: "☐" };

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3>{title}</h3>
      <ul>
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Weekly review: the week's numbers go to the analyst, who writes wins,
 * lessons and next week's actions. Lessons feed idea scoring and scripts.
 */
export function Review({ go }: { go: (page: string) => void }) {
  const [list, setList] = useState<ReviewT[]>([]);
  const [open, setOpen] = useState<ReviewT | null>(null);
  const [weekly, setWeekly] = useState<WeeklySettings | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [msg, setMsg] = useState("");

  const load = async (id?: number) => {
    try {
      const l = await api<ReviewT[]>("/reviews");
      setList(l);
      const pick = id ?? open?.id ?? l[0]?.id;
      setOpen(pick && l.some((x) => x.id === pick) ? await api<ReviewT>(`/reviews/${pick}`) : null);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  useEffect(() => {
    load();
    api<WeeklySettings>("/weekly").then(setWeekly, () => {});
  }, []);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const saveWeekly = (change: Partial<WeeklySettings>) =>
    run(async () => setWeekly(await api("/weekly", "PUT", change)), "Schedule saved.");

  const r = open?.result;
  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="grid">
        <section>
          <h2>This week</h2>
          <p className="mut">Uses the last 7 days of numbers from Analytics. Enter views first for the best review.</p>
          <button
            className="main"
            onClick={() =>
              run(async () => {
                const { reviewId } = await api("/reviews", "POST");
                await load(reviewId);
              }, "Review started.")
            }
          >
            Start weekly review
          </button>
          <button onClick={() => go("Analytics")}>Enter numbers first</button>
        </section>
        {weekly && (
          <section>
            <h2>Every week, automatically</h2>
            <label className="check">
              <input
                type="checkbox"
                checked={weekly.enabled}
                onChange={(e) => saveWeekly({ enabled: e.target.checked })}
              />{" "}
              Start a review every week
            </label>
            <div className="row">
              <select aria-label="Day" value={weekly.day} onChange={(e) => saveWeekly({ day: Number(e.target.value) })}>
                {DAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                type="time"
                aria-label="Time"
                value={weekly.time}
                onChange={(e) => saveWeekly({ time: e.target.value })}
              />
            </div>
            <p className="mut">
              Runs while the app is open (or at the next start that day). In copy-paste mode it waits for your paste, so
              it never costs anything by itself.
            </p>
          </section>
        )}
      </div>

      {open && (
        <section>
          <div className="row">
            <h2>
              Review {open.start} to {open.end}
            </h2>
            <button
              className="del"
              onClick={() =>
                confirm("Delete this review and its actions?") &&
                run(async () => {
                  await api(`/reviews/${open.id}`, "DELETE");
                  setOpen(null);
                  await load();
                })
              }
            >
              Delete
            </button>
          </div>
          <TaskBox task={open.task} label="weekly review" onChange={() => load(open.id)} onMessage={setMsg} />
          <p className="mut">
            {open.stats.posts} posts · {open.stats.views.toLocaleString("en-IN")} views · avg{" "}
            {open.stats.avgViews ?? "–"} per post · engagement {open.stats.engagement ?? "–"}%
          </p>
          {r && (
            <>
              <p className="summary">{r.summary}</p>
              {open.actions.length > 0 && (
                <>
                  <h3>Next week's actions</h3>
                  {open.actions.map((a) => (
                    <label className="check" key={a.id}>
                      <input
                        type="checkbox"
                        checked={!!a.done}
                        onChange={(e) =>
                          run(async () => {
                            await api(`/actions/${a.id}`, "PATCH", { done: e.target.checked });
                            await load(open.id);
                          })
                        }
                      />{" "}
                      {a.text}
                      {a.why && <span className="mut"> · {a.why}</span>}
                    </label>
                  ))}
                </>
              )}
              <div className="cols">
                <List title="Wins" items={r.wins} />
                <List title="Problems" items={r.problems} />
                <List title="Lessons (used by the team from now on)" items={r.lessons} />
                <List title="Keep" items={r.keep} />
                <List title="Change" items={r.change} />
                <List title="Stop" items={r.stop} />
              </div>
              {r.ideas.length > 0 && (
                <>
                  <h3>Suggested ideas</h3>
                  {r.ideas.map((i) => (
                    <div className="idea" key={i.text}>
                      <span>
                        {i.text}
                        {i.language && <span className="mut"> ({i.language})</span>}
                        {i.why && <span className="mut"> · {i.why}</span>}
                      </span>
                      <button
                        disabled={added.includes(i.text)}
                        onClick={() =>
                          run(async () => {
                            await api("/ideas", "POST", { text: i.text, language: i.language });
                            setAdded([...added, i.text]);
                          }, "Added to Ideas.")
                        }
                      >
                        {added.includes(i.text) ? "Added" : "Add to ideas"}
                      </button>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
          {open.insights.length > 0 && (
            <details open={!r}>
              <summary>Automatic findings ({open.insights.length})</summary>
              <ul className="insights">
                {open.insights.map((i, k) => (
                  <li key={k} className={i.tone}>
                    <b>{TONE[i.tone]}</b> {i.text}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {list.length > 1 && (
        <section>
          <h2>Earlier reviews</h2>
          {list.map((x) => (
            <div className="idea" key={x.id}>
              <button aria-pressed={x.id === open?.id} onClick={() => load(x.id)}>
                {x.start} to {x.end}
              </button>
              <span className="mut">{x.summary?.slice(0, 120) ?? x.task?.status}</span>
            </div>
          ))}
        </section>
      )}
      {!list.length && <p className="mut">No reviews yet.</p>}
    </>
  );
}
