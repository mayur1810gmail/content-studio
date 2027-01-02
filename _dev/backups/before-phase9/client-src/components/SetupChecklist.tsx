import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import type { Asset, DraftListItem, Idea, ProviderInfo, PublishStatus } from "../../../shared/types.ts";
import { api } from "../lib/api.ts";

type Step = { done: boolean; label: string; page: string; why: string };

/** First-run guide on Today: hides itself once everything is done (or when dismissed). */
export function SetupChecklist({ drafts, go }: { drafts: DraftListItem[]; go: (page: string) => void }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem("setupHidden") === "1");
  const [data, setData] = useState<{
    channels: number;
    ideas: number;
    videos: number;
    provider: ProviderInfo | null;
    status: PublishStatus | null;
  } | null>(null);

  useEffect(() => {
    if (hidden) return;
    const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
    Promise.all([
      safe(api<unknown[]>("/channels"), []),
      safe(api<Idea[]>("/ideas"), []),
      safe(api<Asset[]>("/assets"), []),
      safe(api<ProviderInfo | null>("/provider"), null),
      safe(api<PublishStatus | null>("/publish/status"), null),
    ]).then(([c, i, a, provider, status]) =>
      setData({
        channels: c.length,
        ideas: i.length,
        videos: a.filter((x) => x.kind === "video").length,
        provider,
        status,
      }),
    );
  }, [hidden]);

  if (hidden || !data) return null;
  const steps: Step[] = [
    { done: data.channels > 0, label: "Add your channels", page: "Accounts", why: "so numbers and goals have a home" },
    { done: data.ideas > 0, label: "Capture a first idea", page: "Ideas", why: "the team scores it for you" },
    { done: drafts.length > 0, label: "Write drafts in Studio", page: "Studio", why: "one idea → every platform" },
    { done: data.videos > 0, label: "Render a video", page: "Videos", why: "needed for Shorts and Reels" },
    {
      done: !!data.status?.connections.some((c) => c.connected),
      label: "Connect a posting account",
      page: "Publish",
      why: "post with one click (stays locked until you allow it)",
    },
    {
      done: drafts.some((d) => d.status === "posted"),
      label: "Publish your first post",
      page: "Publish",
      why: "then the numbers start",
    },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;

  return (
    <section className="setup">
      <div className="section-head">
        <div>
          <h2>Get set up</h2>
          <span className="mut small">
            {done} of {steps.length} done
          </span>
        </div>
        <button
          className="icon-btn"
          aria-label="Hide setup guide"
          onClick={() => {
            localStorage.setItem("setupHidden", "1");
            setHidden(true);
          }}
        >
          <X size={16} />
        </button>
      </div>
      <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="steps-list">
        {steps.map((s) => (
          <li key={s.label} className={s.done ? "done" : ""}>
            <button onClick={() => go(s.page)} disabled={s.done}>
              <span className="tick" aria-hidden="true">
                {s.done && <Check size={12} />}
              </span>
              <span>
                <b>{s.label}</b>
                <small className="mut">{s.why}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
