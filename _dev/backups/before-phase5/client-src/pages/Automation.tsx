import { useEffect, useState } from "react";
import type { DailySettings, Job, PaidMediaStatus, ProviderInfo, RunWithSteps } from "../../../shared/types.ts";
import { api, useList } from "../lib/api.ts";

type Daily = { settings: DailySettings; next: { id: number; text: string }[] };

/** Daily drafts settings, AI provider status, recent agent runs and jobs. */
export function Automation() {
  const [provider, setProvider] = useState<ProviderInfo | null>(null);
  const [daily, setDaily] = useState<Daily | null>(null);
  const runs = useList<RunWithSteps>("/runs");
  const jobs = useList<Job>("/jobs");
  const [msg, setMsg] = useState("");
  const [paid, setPaid] = useState<PaidMediaStatus | null>(null);
  useEffect(() => {
    api<PaidMediaStatus>("/media/paid").then(setPaid, () => {});
  }, []);

  const load = async () => {
    setProvider(await api("/provider"));
    setDaily(await api("/daily"));
    await Promise.all([runs.reload(), jobs.reload()]);
  };
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
    const t = setInterval(() => load().catch(() => {}), 5000);
    return () => clearInterval(t);
  }, []);

  const act = async (f: () => Promise<unknown>, done: string) => {
    try {
      await f();
      await load();
      setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const save = (change: Partial<DailySettings>) => act(() => api("/daily", "PUT", change), "Saved.");
  const s = daily?.settings;

  return (
    <>
      {msg && (
        <p className="mut" role="status">
          {msg}
        </p>
      )}
      <div className="grid">
        <section>
          <h2>AI provider</h2>
          <p>
            <b>{provider?.label}</b>{" "}
            {provider?.automatic ? "· runs by itself" : "· you copy requests and paste replies"}
            {provider?.canSearch ? " · can search the web" : ""}
          </p>
          {provider?.blocked && <p className="err">{provider.blocked}</p>}
          <p className="mut">
            Change it with AI_PROVIDER in the .env file, then restart npm run dev. Paid providers (claude-code, api)
            stay locked unless ALLOW_PAID_AI=yes.
          </p>
        </section>

        <section>
          <h2>Daily drafts</h2>
          {s && (
            <>
              <label className="check">
                <input type="checkbox" checked={s.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> Run
                every day automatically
              </label>
              <div className="row">
                <label className="cap">
                  At (while the app is running)
                  <input
                    type="time"
                    value={s.time}
                    onChange={(e) => e.target.value && save({ time: e.target.value })}
                  />
                </label>
                <label className="cap">
                  Ideas per day
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={s.count}
                    onChange={(e) => save({ count: Number(e.target.value) })}
                  />
                </label>
              </div>
              <p className="mut">
                Last run: {s.lastRun ?? "never"}. If the laptop is off at that time, it runs the next time you start the
                app that day. From a terminal: <code>npm run daily</code>.
              </p>
              <p>
                Next up: {daily!.next.length ? daily!.next.map((i) => `“${i.text}”`).join(", ") : "no unused ideas"}
              </p>
              <button className="main" onClick={() => act(() => api("/daily/run", "POST"), "Daily drafts started.")}>
                Run daily drafts now
              </button>
            </>
          )}
        </section>
      </div>

      <section>
        <h2>Recent agent runs</h2>
        {!runs.rows.length && <p className="mut">No runs yet.</p>}
        {runs.rows.map((r) => (
          <div className="item" key={r.id}>
            <b>
              {r.idea}{" "}
              <span className="mut">
                · {r.source} · {r.status}
              </span>
            </b>
            <div className="steps">
              {r.steps.map((st) => (
                <span key={st.id} className={"chip " + st.status} title={st.error ?? st.summary ?? ""}>
                  {st.role}: {st.status}
                </span>
              ))}
            </div>
            {r.error && <span className="err">{r.error}</span>}
            {(r.status === "failed" || (r.status === "waiting" && provider?.automatic)) && (
              <button onClick={() => act(() => api(`/runs/${r.id}/resume`, "POST"), "Resumed.")}>Resume</button>
            )}
          </div>
        ))}
      </section>

      <section>
        <h2>Background jobs</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Type</th>
                <th>Status</th>
                <th>Tries</th>
                <th>When (UTC)</th>
                <th>Error</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {jobs.rows.slice(0, 30).map((j) => (
                <tr key={j.id}>
                  <td>{j.id}</td>
                  <td>{j.type}</td>
                  <td>{j.status}</td>
                  <td>
                    {j.attempts}/{j.maxAttempts}
                  </td>
                  <td>{j.finished ?? j.runAt}</td>
                  <td className="wide">{j.error}</td>
                  <td>
                    {j.status === "failed" && (
                      <button onClick={() => act(() => api(`/jobs/${j.id}/retry`, "POST"), "Retrying.")}>Retry</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {paid && (
        <section>
          <h2>Paid voice and images</h2>
          {paid.allowed ? (
            <>
              <p>
                {paid.voice.service}: {paid.voice.ready ? "ready" : paid.voice.reason} · {paid.voice.monthChars}{" "}
                characters this month{paid.voice.monthLimit ? ` (limit ${paid.voice.monthLimit})` : " (no limit set)"}
              </p>
              <p>
                {paid.image.service}: {paid.image.ready ? "ready" : paid.image.reason} · {paid.image.monthImages} images
                this month{paid.image.monthLimit ? ` (limit ${paid.image.monthLimit})` : " (no limit set)"}
              </p>
              <p className="mut">
                Every paid call asks you first and is logged. Set ELEVENLABS_MONTHLY_CHARS and IMAGE_MONTHLY_LIMIT in
                .env to cap spending.
              </p>
            </>
          ) : (
            <p className="mut">
              Off. Nothing here can spend money. To use ElevenLabs voices or AI images, set ALLOW_PAID_MEDIA=yes and the
              keys in .env (see .env.example).
            </p>
          )}
        </section>
      )}
    </>
  );
}
