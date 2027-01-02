import { Inbox as InboxIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { AiTask, Comment, DraftListItem } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { api, copyText, useList } from "../lib/api.ts";

type Data = { comments: Comment[]; counts: { new: number; brand: number; toSend: number }; sending: boolean };
const PLATFORMS = ["youtube", "instagram", "facebook", "linkedin", "other"];
const LABEL: Record<string, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  other: "Other",
};
const FLAG_ICON: Record<string, string> = { brand: "💼", question: "❓", praise: "💛", negative: "⚠️", spam: "🚫" };
const API_PLATFORMS = ["youtube", "instagram", "facebook"];

/**
 * Phase 8: every comment in one inbox. Paste comments from any app (works
 * offline), or fetch them for connected accounts. The AI suggests replies in
 * the channel's voice; you edit, approve, then copy or send.
 */
export default function Inbox({ go }: { go: (page: string) => void }) {
  const [status, setStatus] = useState("new");
  const [flag, setFlag] = useState("all");
  const [platform, setPlatform] = useState("all");
  const [data, setData] = useState<Data | null>(null);
  const [task, setTask] = useState<AiTask | null>(null);
  const [paste, setPaste] = useState({ platform: "instagram", draftId: "", text: "" });
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState("");
  const drafts = useList<DraftListItem>("/drafts");
  const posted = drafts.rows.filter((d) => d.status === "posted");

  const load = async () => {
    try {
      setData(await api<Data>(`/inbox?status=${status}&flag=${flag}&platform=${platform}`));
      if (task) setTask(await api<AiTask>(`/tasks/${task.id}`));
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  useEffect(() => {
    load();
  }, [status, flag, platform]);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
    await load();
  };

  const add = () =>
    run(async () => {
      const r = await api<{ added: number; total: number }>("/inbox/import", "POST", {
        ...paste,
        draftId: paste.draftId ? Number(paste.draftId) : null,
      });
      setPaste({ ...paste, text: "" });
      setMsg(`Added ${r.added} of ${r.total} (the rest were already here).`);
    });
  const suggest = () =>
    run(async () => {
      const r = await api<{ taskId: number; count: number }>("/inbox/suggest", "POST", {});
      setTask(await api<AiTask>(`/tasks/${r.taskId}`));
      setMsg(`Asking for replies to ${r.count} comment(s).`);
    });
  const sync = () =>
    run(async () => {
      const r = await api<{ added: number; checked: number; errors: string[] }>("/inbox/sync", "POST");
      setMsg(
        `Checked ${r.checked} post(s), ${r.added} new comment(s).${r.errors.length ? ` Problems: ${r.errors[0]}` : ""}`,
      );
    });

  const patch = (c: Comment, body: object, done?: string) => run(() => api(`/inbox/${c.id}`, "PATCH", body), done);
  const textOf = (c: Comment) => edits[c.id] ?? c.reply ?? "";
  const send = (c: Comment) =>
    confirm(`Post this reply on ${LABEL[c.platform]} as you?\n\n“${textOf(c)}”`) &&
    run(async () => {
      if (edits[c.id] !== undefined && edits[c.id] !== c.reply)
        await api(`/inbox/${c.id}`, "PATCH", { reply: edits[c.id] });
      await api(`/inbox/${c.id}/send`, "POST", { confirm: true });
    }, "Reply posted.");

  const counts = data?.counts;
  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="stats">
        <section>
          <span className="mut">New comments</span>
          <b>{counts?.new ?? 0}</b>
        </section>
        <section>
          <span className="mut">Possible brand deals</span>
          <b>{counts?.brand ?? 0}</b>
        </section>
        <section>
          <span className="mut">Replies to send</span>
          <b>{counts?.toSend ?? 0}</b>
        </section>
      </div>

      <div className="grid inbox-grid">
        <section className="card">
          <div className="section-head">
            <h2>Comments</h2>
            <div className="row wrap">
              <button className="main sm" onClick={suggest} disabled={!counts?.new}>
                ✨ Suggest replies
              </button>
              <button className="sm" onClick={sync} title="Read-only, for accounts connected in Publish">
                Fetch comments
              </button>
            </div>
          </div>
          <TaskBox task={task} label="reply suggestions" onChange={load} onMessage={setMsg} />
          <div className="tabs" role="tablist">
            {[
              ["new", "New"],
              ["replied", "Replied"],
              ["ignored", "Ignored"],
              ["all", "All"],
            ].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={status === k} onClick={() => setStatus(k)}>
                {l}
              </button>
            ))}
          </div>
          <div className="row wrap filters">
            <select value={flag} onChange={(e) => setFlag(e.target.value)} aria-label="Type">
              <option value="all">Any type</option>
              {Object.keys(FLAG_ICON).map((f) => (
                <option key={f} value={f}>
                  {FLAG_ICON[f]} {f}
                </option>
              ))}
            </select>
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform">
              <option value="all">All platforms</option>
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {LABEL[p]}
                </option>
              ))}
            </select>
          </div>

          {data && !data.comments.length && (
            <div className="empty">
              <InboxIcon size={28} aria-hidden="true" />
              <p>No comments here. Paste some on the right, or fetch them for connected accounts.</p>
            </div>
          )}
          <ul className="comment-list">
            {data?.comments.map((c) => (
              <li key={c.id} className={`comment${c.flag === "brand" ? " brand" : ""}`}>
                <div className="comment-head">
                  <b>{c.author || "Someone"}</b>
                  <span className="chip plain">{LABEL[c.platform] ?? c.platform}</span>
                  {c.flag && (
                    <span className={`chip flag-${c.flag}`}>
                      {FLAG_ICON[c.flag]} {c.flag}
                    </span>
                  )}
                  {c.post && <span className="mut one-line">on “{c.post}”</span>}
                </div>
                <p className="comment-text">{c.text}</p>
                {c.replyState === "sent" ? (
                  <p className="sent-reply">
                    ↳ {c.reply} <span className="chip done">sent</span>
                  </p>
                ) : (
                  c.flag !== "spam" && (
                    <div className="reply-box">
                      <textarea
                        rows={2}
                        placeholder="Write a reply, or use Suggest replies"
                        value={textOf(c)}
                        onChange={(e) => setEdits({ ...edits, [c.id]: e.target.value })}
                      />
                      {c.replyState === "failed" && <span className="err">{c.replyError}</span>}
                      <div className="row wrap">
                        {c.replyState === "suggested" && edits[c.id] === undefined && (
                          <button className="sm main" onClick={() => patch(c, { approve: true }, "Approved.")}>
                            Approve
                          </button>
                        )}
                        {edits[c.id] !== undefined && edits[c.id] !== (c.reply ?? "") && (
                          <button
                            className="sm main"
                            onClick={() => {
                              patch(c, { reply: edits[c.id] }, "Saved and approved.");
                              setEdits(({ [c.id]: _, ...rest }) => rest);
                            }}
                          >
                            Save & approve
                          </button>
                        )}
                        {textOf(c) && (
                          <button className="sm" onClick={() => run(() => copyText(textOf(c)), "Reply copied.")}>
                            Copy
                          </button>
                        )}
                        {c.replyState === "approved" && (
                          <>
                            <button className="sm" onClick={() => patch(c, { markSent: true }, "Marked as sent.")}>
                              Mark sent
                            </button>
                            {API_PLATFORMS.includes(c.platform) &&
                              c.externalId &&
                              !c.externalId.startsWith("manual:") && (
                                <button
                                  className="sm"
                                  disabled={!data.sending}
                                  title={
                                    data.sending
                                      ? "Posts from your account"
                                      : "Set ALLOW_PUBLISHING=yes in .env to send from the app"
                                  }
                                  onClick={() => send(c)}
                                >
                                  Send on {LABEL[c.platform]}
                                </button>
                              )}
                          </>
                        )}
                      </div>
                    </div>
                  )
                )}
                <div className="row wrap comment-actions">
                  {c.flag === "brand" &&
                    (c.brandId ? (
                      <button className="sm link" onClick={() => go("Brands")}>
                        In Brands ↗
                      </button>
                    ) : (
                      <button
                        className="sm"
                        onClick={() => run(() => api(`/inbox/${c.id}/brand`, "POST", {}), "Added to Brands as a lead.")}
                      >
                        💼 Add to Brands
                      </button>
                    ))}
                  {c.status === "new" ? (
                    <button className="sm ghost" onClick={() => patch(c, { status: "ignored" })}>
                      Ignore
                    </button>
                  ) : (
                    <button className="sm ghost" onClick={() => patch(c, { status: "new" })}>
                      Move to new
                    </button>
                  )}
                  <select
                    className="sm"
                    value={c.flag ?? ""}
                    aria-label="Change type"
                    onChange={(e) => patch(c, { flag: e.target.value || null })}
                  >
                    <option value="">No type</option>
                    {Object.keys(FLAG_ICON).map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                  <button
                    className="sm ghost danger"
                    onClick={() =>
                      confirm("Delete this comment from the inbox?") && run(() => api(`/inbox/${c.id}`, "DELETE"))
                    }
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Paste comments</h2>
          <p className="mut">
            Copy comments from any app and paste them here, one per line as <code>Name: comment</code>. Works without
            connecting anything.
          </p>
          <div className="form-grid">
            <label>
              Platform
              <select value={paste.platform} onChange={(e) => setPaste({ ...paste, platform: e.target.value })}>
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {LABEL[p]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Post (optional)
              <select value={paste.draftId} onChange={(e) => setPaste({ ...paste, draftId: e.target.value })}>
                <option value="">—</option>
                {posted.map((d) => (
                  <option key={d.id} value={d.id}>
                    {(d.title || d.idea).slice(0, 50)}
                  </option>
                ))}
              </select>
            </label>
            <label className="span2">
              Comments
              <textarea
                rows={7}
                value={paste.text}
                onChange={(e) => setPaste({ ...paste, text: e.target.value })}
                placeholder={"Priya: Part 2 kab aayega?\nRahul: This gave me chills 😱"}
              />
            </label>
          </div>
          <button className="main" disabled={!paste.text.trim()} onClick={add}>
            Add to inbox
          </button>
          <h3>How it stays safe</h3>
          <ul className="tips">
            <li>Nothing is posted until you approve a reply.</li>
            <li>
              Sending from the app needs <code>ALLOW_PUBLISHING=yes</code> and a confirm each time. Otherwise copy the
              reply and mark it sent.
            </li>
            <li>“Fetch comments” only reads, only for accounts you connected, only when you click.</li>
            <li>LinkedIn comments: paste them (its comments API needs special approval).</li>
          </ul>
        </section>
      </div>
    </>
  );
}
