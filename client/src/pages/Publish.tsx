import { useEffect, useMemo, useState } from "react";
import { PasswordField } from "../components/AuthGate.tsx";
import { CheckCircle2, ExternalLink, Lock, RefreshCw, Send, Unplug } from "lucide-react";
import type { Asset, Connection, ConnectionPlatform, PublishStatus, QueueItem } from "../../../shared/types.ts";
import { CharCount } from "../components/CharCount.tsx";
import { Icon } from "../components/Icon.tsx";
import { Toast } from "../components/Toast.tsx";
import { api, todayIso, useList } from "../lib/api.ts";

const PLATFORM_LABEL: Record<ConnectionPlatform, string> = {
  youtube: "YouTube",
  meta: "Facebook + Instagram",
  linkedin: "LinkedIn",
};
const PLATFORM_ICON: Record<ConnectionPlatform, string> = {
  youtube: "YouTube Short",
  meta: "Instagram Post",
  linkedin: "LinkedIn",
};
const TARGET_LABEL: Record<string, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  facebook: "Facebook Page",
  linkedin: "LinkedIn",
  "x-intent": "X (you press Post)",
};

type Tab = "approve" | "ready" | "published";
const TABS: [Tab, string][] = [
  ["approve", "To approve"],
  ["ready", "Ready to post"],
  ["published", "Published"],
];

const tabOf = (q: QueueItem): Tab =>
  q.status === "posted" || q.publication?.status === "published"
    ? "published"
    : q.status === "draft"
      ? "approve"
      : "ready";

const when = (q: QueueItem) =>
  q.date
    ? new Date(`${q.date}T${q.time ?? "09:00"}`).toLocaleString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Not scheduled";

/** Phase 5: connected accounts and the publishing queue. */
/** Opens the platform's sign-in in a new tab (after a password check). */
async function signIn(platform: string) {
  const tab = window.open("", "_blank");
  try {
    const r = await api<{ url: string }>(`/connect/${platform}/url`);
    if (tab) {
      tab.opener = null;
      tab.location.href = r.url;
    } else location.href = r.url;
  } catch (e) {
    tab?.close();
    alert((e as Error).message);
  }
}

export function Publish({ onChange }: { onChange?: () => void }) {
  const [status, setStatus] = useState<PublishStatus | null>(null);
  const [items, setItems] = useState<QueueItem[]>([]);
  const assets = useList<Asset>("/assets");
  const [tab, setTab] = useState<Tab>("ready");
  const [msg, setMsg] = useState("");
  const [confirming, setConfirming] = useState<QueueItem | null>(null);
  const [privacy, setPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [syncing, setSyncing] = useState(false);

  const load = async () => {
    try {
      const [s, q] = await Promise.all([api<PublishStatus>("/publish/status"), api<QueueItem[]>("/publish/queue")]);
      setStatus(s);
      setItems(q);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  useEffect(() => {
    load();
    // Coming back from a sign-in tab: show the new connection straight away.
    const onFocus = () => load();
    addEventListener("focus", onFocus);
    return () => removeEventListener("focus", onFocus);
  }, []);

  // While something is uploading, check on it every two seconds.
  const busy = items.some((q) => q.publication && ["queued", "publishing"].includes(q.publication.status));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [busy]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) setMsg(done);
      await load();
      onChange?.();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { approve: 0, ready: 0, published: 0 };
    for (const q of items) c[tabOf(q)]++;
    return c;
  }, [items]);
  const shown = items
    .filter((q) => tabOf(q) === tab)
    .sort((a, b) => `${a.date ?? "9"}${a.time ?? ""}`.localeCompare(`${b.date ?? "9"}${b.time ?? ""}`));
  const conn = (p: ConnectionPlatform) => status?.connections.find((c) => c.platform === p);
  const media = assets.rows.filter((a) => a.kind === "video" || a.kind === "image");

  const askPublish = (q: QueueItem) => {
    setPrivacy(conn("youtube")?.settings.privacy ?? "private");
    setConfirming(q);
  };
  const doPublish = (q: QueueItem) => {
    setConfirming(null);
    run(
      () =>
        api(`/drafts/${q.draftId}/publish`, "POST", {
          confirm: true,
          privacy: q.target === "youtube" ? privacy : undefined,
        }),
      `Publishing to ${TARGET_LABEL[q.target ?? ""] ?? q.platform}…`,
    );
  };

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />

      {status && !status.allowed && (
        <div className="notice warn">
          <Lock size={16} aria-hidden="true" />
          <div>
            <b>Publishing is locked.</b> Nothing can be posted to a real account until you add{" "}
            <code>ALLOW_PUBLISHING=yes</code> to <code>.env</code> and restart. You can still connect accounts, approve
            drafts and plan the schedule.
          </div>
        </div>
      )}

      <section className="connections">
        <div className="section-head">
          <h2>Connected accounts</h2>
          <button
            className="sm"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              await run(async () => {
                const r = await api<{ updated: number; errors: string[] }>("/publish/sync", "POST");
                setMsg(r.errors[0] ?? `Updated numbers for ${r.updated} post(s). See Analytics.`);
              });
              setSyncing(false);
            }}
            title="Reads views, likes and comments for posts published from here. Free and read-only."
          >
            <RefreshCw size={14} aria-hidden="true" className={syncing ? "spin" : ""} /> Sync numbers
          </button>
        </div>
        <div className="conn-grid">
          {(["youtube", "meta", "linkedin"] as const).map((p) => (
            <ConnectionCard key={p} c={conn(p)} platform={p} run={run} />
          ))}
          <article className="conn muted-card">
            <div className="conn-head">
              <i className="badge">
                <Icon name="X Thread" />
              </i>
              <div>
                <b>X and Spotify</b>
                <small className="mut">No free posting API</small>
              </div>
            </div>
            <p className="mut small">
              X drafts get an <b>Open in X</b> button with the text filled in; you press Post. Spotify episodes are
              uploaded in Spotify for Creators.
            </p>
          </article>
        </div>
      </section>

      <div className="tabs" role="tablist">
        {TABS.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {label}
            <em className="count">{counts[t]}</em>
          </button>
        ))}
      </div>

      {!shown.length && (
        <div className="empty">
          <Send size={28} aria-hidden="true" />
          <p>
            {tab === "approve"
              ? "No drafts waiting. Write some in Studio."
              : tab === "ready"
                ? "Nothing approved yet. Approve drafts in the first tab."
                : "Nothing published from here in the last 60 days."}
          </p>
        </div>
      )}

      <div className="queue">
        {shown.map((q) => (
          <QueueCard
            key={q.draftId}
            q={q}
            media={media}
            allowed={!!status?.allowed}
            run={run}
            onPublish={() => askPublish(q)}
          />
        ))}
      </div>

      {confirming && (
        <div className="overlay" onMouseDown={() => setConfirming(null)}>
          <div
            className="dialog"
            role="alertdialog"
            aria-labelledby="pub-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <h2 id="pub-title">Post this to {TARGET_LABEL[confirming.target ?? ""]} now?</h2>
            <p className="mut">
              “{confirming.title || confirming.idea}” goes to your real account
              {confirming.media ? ` with ${confirming.media.name ?? "the chosen file"}` : ""}. This can't be undone from
              here.
            </p>
            {confirming.target === "youtube" && (
              <label className="cap">
                Who can see it
                <select value={privacy} onChange={(e) => setPrivacy(e.target.value as typeof privacy)}>
                  <option value="private">Private (only you)</option>
                  <option value="unlisted">Unlisted (anyone with the link)</option>
                  <option value="public">Public</option>
                </select>
                <small className="mut">Until Google audits your API project, YouTube keeps every upload private.</small>
              </label>
            )}
            <div className="row end">
              <button onClick={() => setConfirming(null)}>Cancel</button>
              <button className="main" autoFocus onClick={() => doPublish(confirming)}>
                <Send size={15} aria-hidden="true" /> Post now
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<void>;

function ConnectionCard({ c, platform, run }: { c?: Connection; platform: ConnectionPlatform; run: Run }) {
  const [form, setForm] = useState({ pageId: "", igUserId: "", token: "" });
  const [open, setOpen] = useState(false);
  const label = PLATFORM_LABEL[platform];
  return (
    <article className={`conn${c?.connected ? " on" : ""}`}>
      <div className="conn-head">
        <i className="badge">
          <Icon name={PLATFORM_ICON[platform]} />
        </i>
        <div>
          <b>{label}</b>
          <small className={c?.status === "error" ? "err" : "mut"}>
            {c?.connected ? (c.status === "error" ? "Needs attention" : (c.name ?? "Connected")) : "Not connected"}
          </small>
        </div>
        {c?.connected && c.status !== "error" && <CheckCircle2 size={18} className="ok-icon" aria-label="Connected" />}
      </div>
      {c?.error && <p className="err small">{c.error}</p>}

      {c?.connected ? (
        <>
          <label className="switch">
            <input
              type="checkbox"
              checked={c.settings.autoPublish}
              onChange={(e) =>
                run(
                  () => api(`/connections/${platform}`, "PATCH", { autoPublish: e.target.checked }),
                  e.target.checked
                    ? `${label}: approved posts will go out by themselves at their scheduled time.`
                    : `${label}: auto-posting off. You press Post each time.`,
                )
              }
            />
            <span>Post approved drafts at their scheduled time</span>
          </label>
          {platform === "youtube" && (
            <label className="cap inline">
              New uploads
              <select
                value={c.settings.privacy}
                onChange={(e) => run(() => api(`/connections/youtube`, "PATCH", { privacy: e.target.value }), "Saved.")}
              >
                <option value="private">Private</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
            </label>
          )}
          <div className="row">
            {platform !== "meta" && (
              <button className="sm" onClick={() => signIn(platform)}>
                Reconnect
              </button>
            )}
            <button
              className="sm ghost"
              onClick={() =>
                confirm(`Disconnect ${label}? The saved sign-in is deleted from this computer.`) &&
                run(() => api(`/connections/${platform}`, "DELETE"), `${label} disconnected.`)
              }
            >
              <Unplug size={14} aria-hidden="true" /> Disconnect
            </button>
          </div>
        </>
      ) : platform === "meta" ? (
        <>
          {!open ? (
            <button className="sm" onClick={() => setOpen(true)}>
              Connect
            </button>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await api("/connect/meta", "POST", form);
                  setForm({ pageId: "", igUserId: "", token: "" });
                  setOpen(false);
                }, "Facebook and Instagram connected.");
              }}
            >
              <label className="field">
                <span className="field-label">Facebook Page ID</span>
                <input
                  inputMode="numeric"
                  value={form.pageId}
                  onChange={(e) => setForm({ ...form, pageId: e.target.value.trim() })}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Instagram account ID (optional)</span>
                <input
                  inputMode="numeric"
                  value={form.igUserId}
                  onChange={(e) => setForm({ ...form, igUserId: e.target.value.trim() })}
                />
              </label>
              <PasswordField
                label="Page access token"
                value={form.token}
                onChange={(v) => setForm({ ...form, token: v.trim() })}
                autoComplete="off"
                hint="Saved encrypted on this laptop and never shown again. Asks for your password first."
              />
              <div className="row">
                <button className="main sm">Check and save</button>
                <button type="button" className="sm ghost" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          <p className="mut small">{c?.hint}</p>
        </>
      ) : (
        <>
          {c?.ready ? (
            <button className="sm main" onClick={() => signIn(platform)}>
              Connect {label}
            </button>
          ) : (
            <button className="sm" disabled>
              Connect {label}
            </button>
          )}
          <p className="mut small">{c?.hint}</p>
        </>
      )}
    </article>
  );
}

function QueueCard(props: { q: QueueItem; media: Asset[]; allowed: boolean; run: Run; onPublish: () => void }) {
  const { q, media, allowed, run, onPublish } = props;
  const pub = q.publication;
  const moving = pub && ["queued", "publishing"].includes(pub.status);
  const xText = q.body.split(/\n\s*---\s*\n/)[0];
  const overdue = q.status === "approved" && q.date && q.date < todayIso() && !pub;

  return (
    <article className="qcard">
      <div className="qcard-head">
        <i className="badge">
          <Icon name={q.platform} />
        </i>
        <div className="grow-min">
          <b className="one-line">{q.title || q.idea}</b>
          <small className="mut">
            {q.platform} · {q.target ? TARGET_LABEL[q.target] : "copy and post by hand"}
          </small>
        </div>
        {pub ? (
          <span
            className={`chip ${pub.status === "published" ? "done" : pub.status === "failed" ? "failed" : "running"}`}
          >
            {pub.status}
          </span>
        ) : (
          <span className={`chip${overdue ? " failed" : ""}`}>{overdue ? "overdue" : q.status}</span>
        )}
      </div>

      <p className="clamp">{q.platform === "X Thread" ? xText : q.body}</p>
      <CharCount platform={q.platform} text={q.platform === "X Thread" ? xText : q.body} />

      {tabOf(q) !== "published" && (
        <div className="qcard-fields">
          <label className="cap">
            Date
            <input
              type="date"
              value={q.date ?? ""}
              onChange={(e) =>
                run(() =>
                  api(`/drafts/${q.draftId}/plan`, "PATCH", {
                    date: e.target.value,
                    time: e.target.value ? q.time : null,
                  }),
                )
              }
            />
          </label>
          <label className="cap">
            Time
            <input
              type="time"
              value={q.time ?? ""}
              disabled={!q.date}
              title={q.date ? "Empty = 9:00" : "Pick a date first"}
              onChange={(e) =>
                run(() => api(`/drafts/${q.draftId}/plan`, "PATCH", { date: q.date, time: e.target.value || null }))
              }
            />
          </label>
          {q.target && q.target !== "x-intent" && q.target !== "linkedin" && (
            <label className="cap wide-field">
              Video or image
              <select
                value={q.media && !q.media.auto ? q.media.id : ""}
                onChange={(e) =>
                  run(() => api(`/drafts/${q.draftId}/media`, "PUT", { assetId: e.target.value || null }))
                }
              >
                <option value="">
                  {q.needsMedia
                    ? `Auto: ${q.media?.auto ? (q.media.name ?? "latest render") : "latest render (none yet)"}`
                    : "None (text only)"}
                </option>
                {media.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.kind === "video" ? "🎬" : "🖼"} {a.name ?? a.file}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {pub?.status === "failed" && <p className="err small">{pub.error}</p>}
      {!pub && q.problem && tabOf(q) === "ready" && <p className="warn-text small">{q.problem}</p>}

      <div className="row qcard-actions">
        {q.status === "draft" && (
          <>
            <button
              className="main sm"
              onClick={() => run(() => api(`/drafts/${q.draftId}`, "PATCH", { status: "approved" }), "Approved.")}
            >
              Approve
            </button>
            <button
              className="sm ghost"
              onClick={() => run(() => api(`/drafts/${q.draftId}`, "PATCH", { status: "rejected" }), "Rejected.")}
            >
              Reject
            </button>
          </>
        )}
        {q.status === "approved" && q.target === "x-intent" && (
          <>
            <a
              className="button sm main"
              href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(xText)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={14} aria-hidden="true" /> Open in X
            </a>
            <button
              className="sm"
              onClick={() => run(() => api(`/drafts/${q.draftId}`, "PATCH", { status: "posted" }), "Marked as posted.")}
            >
              I posted it
            </button>
          </>
        )}
        {q.status === "approved" && q.target && q.target !== "x-intent" && !moving && pub?.status !== "published" && (
          <button
            className="main sm"
            disabled={!allowed || !!q.problem}
            title={!allowed ? "Publishing is locked in .env" : (q.problem ?? "")}
            onClick={onPublish}
          >
            <Send size={14} aria-hidden="true" /> {pub?.status === "failed" ? "Try again" : "Post now"}
          </button>
        )}
        {q.status === "approved" && !q.target && (
          <button
            className="sm"
            onClick={() => run(() => api(`/drafts/${q.draftId}`, "PATCH", { status: "posted" }), "Marked as posted.")}
          >
            Mark posted
          </button>
        )}
        {moving && (
          <span className="mut small">
            <RefreshCw size={13} className="spin" aria-hidden="true" /> Uploading… you can leave this page.
          </span>
        )}
        {(q.url || pub?.url) && (
          <a className="button sm" href={(pub?.url ?? q.url)!} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} aria-hidden="true" /> View post
          </a>
        )}
        <span className="mut small push">{when(q)}</span>
      </div>
    </article>
  );
}
