import { LayoutGrid } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Character, PaidMediaStatus, PostBrief, PostKind, PostProject, PostSlide } from "../../../shared/types.ts";
import { DEFAULT_TOOLS, getTool, type ToolChoice } from "../../../shared/tools.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { ToolPicker } from "../components/ToolPicker.tsx";
import { api, copyText, fileUrl, uploadAsset, useList } from "../lib/api.ts";
import type { LibraryAsset } from "./Library.tsx";

type PostListItem = {
  id: number;
  title: string;
  kind: PostKind;
  slides: number;
  rendered: number;
  waiting: boolean;
  updated: string;
};

const KINDS: { id: PostKind; label: string }[] = [
  { id: "carousel", label: "Carousel (swipe slides)" },
  { id: "single", label: "Single picture post" },
  { id: "story", label: "Story (vertical frames)" },
  { id: "thread", label: "Text thread (X, LinkedIn)" },
];
const PLATFORMS: Record<PostKind, string[]> = {
  carousel: ["Instagram Carousel", "LinkedIn", "Facebook"],
  single: ["Instagram Post", "Facebook", "LinkedIn"],
  story: ["Instagram Story", "Facebook"],
  thread: ["X Thread", "LinkedIn"],
};
const ALL = [
  "Instagram Post",
  "Instagram Carousel",
  "Instagram Story",
  "Facebook",
  "LinkedIn",
  "X Thread",
  "YouTube Short",
  "Newsletter",
];
const EMPTY: PostBrief = {
  topic: "",
  kind: "carousel",
  slides: 6,
  platforms: PLATFORMS.carousel,
  language: "English",
  tone: "",
  audience: "",
  cta: "",
  format: "4:5",
};

/** Opens a post picked elsewhere (assistant, flow): #/post-maker with sessionStorage openPost. */
const takeOpen = () => {
  const id = Number(sessionStorage.getItem("openPost"));
  sessionStorage.removeItem("openPost");
  return id > 0 ? id : null;
};

/**
 * Phase 7: social post maker. Topic → AI plan (hook, slides, captions per
 * platform, hashtags, thread) → a picture per slide (prompt for your app,
 * upload, or paid in-app) → finished slides with the text drawn on them
 * (free, on this computer) → drafts for every platform.
 */
export default function PostMaker() {
  const list = useList<PostListItem>("/posts");
  const library = useList<LibraryAsset>("/assets");
  const cast = useList<Character>("/cast");
  const [post, setPost] = useState<PostProject | null>(null);
  const [brief, setBrief] = useState<PostBrief>(EMPTY);
  const [tools, setTools] = useState<ToolChoice>(DEFAULT_TOOLS);
  const [characterId, setCharacterId] = useState<number | null>(null);
  const [paid, setPaid] = useState<PaidMediaStatus | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const reload = useCallback(
    async (id?: number) => {
      const target = id ?? post?.id;
      if (target) setPost(await api<PostProject>(`/posts/${target}`));
    },
    [post?.id],
  );

  useEffect(() => {
    api<{ defaults: ToolChoice }>("/tools").then(
      (t) => setTools(t.defaults),
      () => {},
    );
    api<PaidMediaStatus>("/media/paid").then(setPaid, () => {});
    const id = takeOpen();
    if (id) run(() => reload(id));
  }, []);

  const working = post?.task && (post.task.status === "queued" || post.task.status === "running");
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => reload().catch(() => {}), 2000);
    return () => clearInterval(t);
  }, [working, reload]);

  const set = <K extends keyof PostBrief>(k: K, v: PostBrief[K]) => setBrief({ ...brief, [k]: v });
  const create = () =>
    run(async () => {
      setPost(await api<PostProject>("/posts", "POST", { brief, tools, characterId }));
      setBrief(EMPTY);
      await list.reload();
    }, "Post started. The plan is next.");

  if (!post)
    return (
      <>
        <Toast msg={msg} onDone={() => setMsg("")} />
        <div className="grid">
          <section className="card">
            <h2>New social post</h2>
            <p className="mut">
              Say what it's about. The AI plans the slides and the captions for each platform; you check each step.
            </p>
            <div className="form-grid">
              <label className="span2">
                Topic *
                <textarea
                  rows={3}
                  value={brief.topic}
                  onChange={(e) => set("topic", e.target.value)}
                  placeholder="5 signs your cat secretly loves you"
                />
              </label>
              <label>
                Type
                <select
                  value={brief.kind}
                  onChange={(e) => {
                    const kind = e.target.value as PostKind;
                    setBrief({
                      ...brief,
                      kind,
                      platforms: PLATFORMS[kind],
                      format: kind === "story" ? "9:16" : "4:5",
                      slides: kind === "single" ? 1 : kind === "story" ? 3 : 6,
                    });
                  }}
                >
                  {KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </label>
              {brief.kind !== "single" && brief.kind !== "thread" && (
                <label>
                  Slides
                  <input
                    type="number"
                    min={2}
                    max={10}
                    value={brief.slides}
                    onChange={(e) => set("slides", Number(e.target.value))}
                  />
                </label>
              )}
              <label>
                Language
                <select
                  value={brief.language}
                  onChange={(e) => set("language", e.target.value as PostBrief["language"])}
                >
                  <option>English</option>
                  <option>Hindi</option>
                  <option>Hinglish</option>
                </select>
              </label>
              <label>
                Size
                <select value={brief.format} onChange={(e) => set("format", e.target.value as PostBrief["format"])}>
                  <option value="4:5">4:5 portrait (feed)</option>
                  <option value="1:1">1:1 square</option>
                  <option value="9:16">9:16 story</option>
                </select>
              </label>
              <label>
                Tone
                <input value={brief.tone} onChange={(e) => set("tone", e.target.value)} placeholder="cosy, funny" />
              </label>
              <label>
                Call to action
                <input
                  value={brief.cta}
                  onChange={(e) => set("cta", e.target.value)}
                  placeholder="Follow for daily cat facts"
                />
              </label>
              <label className="span2">
                Character (Cast)
                <select
                  value={characterId ?? ""}
                  onChange={(e) => setCharacterId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">None</option>
                  {cast.rows.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="span2 checks">
                <legend>Platforms</legend>
                {ALL.map((p) => (
                  <label key={p} className="check">
                    <input
                      type="checkbox"
                      checked={brief.platforms.includes(p)}
                      onChange={(e) =>
                        set(
                          "platforms",
                          e.target.checked ? [...brief.platforms, p] : brief.platforms.filter((x) => x !== p),
                        )
                      }
                    />
                    {p}
                  </label>
                ))}
              </fieldset>
            </div>
            <details className="tools-box">
              <summary>Tools for this post</summary>
              <ToolPicker value={tools} onChange={setTools} kinds={["text", "image"]} />
            </details>
            <div className="row">
              <button className="main" disabled={!brief.topic.trim() || !brief.platforms.length} onClick={create}>
                Plan the post
              </button>
            </div>
          </section>
          <section className="card">
            <h2>Your posts</h2>
            {list.rows.length === 0 ? (
              <div className="empty">
                <LayoutGrid size={28} aria-hidden="true" />
                <p>No posts yet. Start one on the left.</p>
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Post</th>
                    <th>Slides</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {list.rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <b>{r.title}</b>
                        <div className="mut">
                          {r.kind}
                          {r.waiting && <span className="chip warn">your turn</span>}
                        </div>
                      </td>
                      <td>
                        {r.rendered}/{r.slides}
                      </td>
                      <td className="right">
                        <button className="sm" onClick={() => run(() => reload(r.id))}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </>
    );

  // ---- One post ----
  const textTool = getTool(post.tools.text, "text");
  const imageTool = getTool(post.tools.image, "image");
  const fileOf = (id: number | null) => (id ? library.rows.find((a) => a.id === id)?.file : undefined);
  const character = cast.rows.find((c) => c.id === post.characterId);
  const patch = (body: object, done?: string) =>
    run(async () => setPost(await api<PostProject>(`/posts/${post.id}`, "PATCH", body)), done);
  const patchSlide = (n: number, body: Partial<PostSlide>, done?: string) =>
    run(async () => setPost(await api<PostProject>(`/posts/${post.id}/slides/${n}`, "PATCH", body)), done);
  const copyPrompt = (n: number) =>
    run(
      async () => copyText((await api<{ prompt: string }>(`/posts/${post.id}/slides/${n}/prompt`)).prompt),
      `Prompt for ${imageTool.label} copied.`,
    );
  const upload = (n: number, f?: File) =>
    f &&
    run(async () => {
      const id = await uploadAsset(f, {
        name: `${post.title.slice(0, 50)} slide ${n + 1}`,
        ideaId: post.ideaId,
        source: `made with ${imageTool.label}`,
        licence: "check the tool's terms",
      });
      await library.reload();
      await patchSlide(n, { image: id });
    }, "Picture added.");
  const paidImage = (n: number) => {
    const s = imageTool.inApp === "openai-image" ? paid?.openaiImage : paid?.image;
    if (!s?.ready) return;
    if (
      !confirm(
        `This makes 1 image with a PAID service (${imageTool.label}).\nUsed this month: ${s.monthImages}${s.monthLimit ? ` of ${s.monthLimit}` : ""}.\n\nContinue?`,
      )
    )
      return;
    setBusy(`img${n}`);
    run(async () => {
      setPost(await api<PostProject>(`/posts/${post.id}/slides/${n}/image`, "POST", { confirmPaid: true }));
      await library.reload();
      setPaid(await api("/media/paid"));
    }, "Picture made (paid).").finally(() => setBusy(""));
  };
  const inAppReady =
    imageTool.inApp === "openai-image"
      ? paid?.openaiImage?.ready
      : imageTool.inApp === "gemini-image"
        ? paid?.image?.ready
        : false;

  const render = () => {
    setBusy("render");
    run(async () => {
      setPost(await api<PostProject>(`/posts/${post.id}/render`, "POST"));
      await library.reload();
    }, "Slides ready (made on this computer, free).").finally(() => setBusy(""));
  };
  const drafts = () =>
    run(async () => {
      const r = await api<{ created: number; updated: number; skipped: string[] }>(`/posts/${post.id}/drafts`, "POST");
      setMsg(
        `Drafts: ${r.created} new, ${r.updated} updated${r.skipped.length ? `, kept approved: ${r.skipped.join(", ")}` : ""}. Review them in Studio.`,
      );
    });
  const del = () =>
    confirm(`Delete “${post.title}”? Pictures stay in the Library, drafts stay in Studio.`) &&
    run(async () => {
      await api(`/posts/${post.id}`, "DELETE");
      setPost(null);
      await list.reload();
    }, "Post deleted.");

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <section className="card ad-head">
        <div className="row wrap">
          <button className="sm" onClick={() => (setPost(null), list.reload())}>
            ← All posts
          </button>
          <h2 className="grow">{post.title}</h2>
          <span className="mut hide-xs">
            {post.brief.kind} · {post.brief.format} · {post.brief.language}
          </span>
          <button className="sm danger" onClick={del}>
            Delete
          </button>
        </div>
        <div className="row wrap">
          <label className="inline">
            Character
            <select
              value={post.characterId ?? ""}
              onChange={(e) => patch({ characterId: e.target.value ? Number(e.target.value) : null }, "Saved.")}
            >
              <option value="">None</option>
              {cast.rows.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <details className="tools-box grow">
            <summary>
              Tools: text by {textTool.label} · pictures by {imageTool.label}
            </summary>
            <ToolPicker value={post.tools} onChange={(t) => patch({ tools: t })} kinds={["text", "image"]} />
          </details>
        </div>
        {character && imageTool.refTip && (
          <p className="notice">
            Same {character.kind} every slide: {imageTool.refTip}
          </p>
        )}
      </section>

      <TaskBox
        task={post.task}
        label="post plan"
        via={textTool.link ? { label: textTool.label, link: textTool.link } : undefined}
        onChange={() => reload()}
        onMessage={setMsg}
      />

      {post.plan && (
        <>
          <section className="card">
            <div className="row wrap">
              <h2 className="grow">Slides</h2>
              <button disabled={busy === "render"} onClick={render}>
                {busy === "render" ? "Making slides…" : "Make finished slides (free)"}
              </button>
              <button className="main" onClick={drafts}>
                Send to drafts
              </button>
            </div>
            <div className="row wrap">
              <input
                className="grow"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What should change? e.g. funnier, shorter, more Hindi"
              />
              <button
                disabled={!note.trim()}
                onClick={() =>
                  run(async () => {
                    setPost(await api<PostProject>(`/posts/${post.id}/rework`, "POST", { note }));
                    setNote("");
                  }, "Reworking the plan.")
                }
              >
                Rework with AI
              </button>
            </div>
            <div className={`slides fmt-${post.brief.format.replace(":", "x")}`}>
              {post.slides.map((s, i) => (
                <article key={i} className="slide-card">
                  <div className="slide-pic">
                    {fileOf(s.rendered) ? (
                      <img src={fileUrl(fileOf(s.rendered)!)} alt={i === 0 ? post.plan!.altText : ""} />
                    ) : fileOf(s.image) ? (
                      <img src={fileUrl(fileOf(s.image)!)} alt="" />
                    ) : (
                      <div className="slide-empty">
                        <b>{s.heading}</b>
                        <span>{s.text}</span>
                      </div>
                    )}
                    <span className="pip">{i + 1}</span>
                  </div>
                  <input
                    aria-label={`Slide ${i + 1} heading`}
                    defaultValue={s.heading}
                    onBlur={(e) => e.target.value !== s.heading && patchSlide(i, { heading: e.target.value })}
                  />
                  <textarea
                    aria-label={`Slide ${i + 1} text`}
                    rows={3}
                    defaultValue={s.text}
                    onBlur={(e) => e.target.value !== s.text && patchSlide(i, { text: e.target.value })}
                  />
                  <div className="row wrap">
                    <button className="sm" onClick={() => copyPrompt(i)}>
                      Copy picture prompt
                    </button>
                    <label className="btn sm file">
                      Upload
                      <input type="file" accept="image/*" onChange={(e) => upload(i, e.target.files?.[0])} />
                    </label>
                    {imageTool.inApp && (
                      <button
                        className="sm"
                        disabled={!inAppReady || busy === `img${i}`}
                        title={inAppReady ? "" : "Locked: paid images are off"}
                        onClick={() => paidImage(i)}
                      >
                        {busy === `img${i}` ? "Making…" : "Make in app (paid)"}
                      </button>
                    )}
                    {s.image && (
                      <button className="sm" onClick={() => patchSlide(i, { image: null })}>
                        No picture
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Captions</h2>
            {post.brief.platforms.map((pl) => (
              <label key={pl}>
                {pl}
                <textarea
                  rows={4}
                  defaultValue={post.plan!.captions[pl] ?? ""}
                  onBlur={(e) =>
                    e.target.value !== post.plan!.captions[pl] &&
                    patch({ plan: { captions: { [pl]: e.target.value } } }, "Caption saved.")
                  }
                />
              </label>
            ))}
            <div className="row wrap">
              <span className="mut grow">{post.plan.hashtags.map((h) => `#${h}`).join(" ")}</span>
              <button
                className="sm"
                onClick={() =>
                  run(() => copyText(post.plan!.hashtags.map((h) => `#${h}`).join(" ")), "Hashtags copied.")
                }
              >
                Copy hashtags
              </button>
            </div>
            {post.plan.thread.length > 0 && (
              <details>
                <summary>Thread version ({post.plan.thread.length} posts)</summary>
                <ol className="thread">
                  {post.plan.thread.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ol>
                <button
                  className="sm"
                  onClick={() => run(() => copyText(post.plan!.thread.join("\n\n")), "Thread copied.")}
                >
                  Copy thread
                </button>
              </details>
            )}
          </section>
        </>
      )}
    </>
  );
}
