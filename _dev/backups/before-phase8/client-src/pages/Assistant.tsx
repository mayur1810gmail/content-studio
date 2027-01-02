import { Bot, Send, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AiTask, ChatAction, ChatMessage } from "../../../shared/types.ts";
import { TaskBox } from "../components/TaskBox.tsx";
import { Toast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";

const OPEN_KEYS: Record<string, string> = {
  "ad-maker": "openAd",
  "post-maker": "openPost",
  repurpose: "openRepurpose",
};

/** Opens an app page from an action link such as "post-maker#4". */
export function openLink(link: string) {
  const [page, id] = link.split("#");
  if (id && OPEN_KEYS[page]) sessionStorage.setItem(OPEN_KEYS[page], id);
  location.hash = `/${page}`;
}

const EXAMPLES = [
  "Give me 5 horror story ideas for this week in Hinglish",
  "Make a carousel about my cat's morning routine",
  "What should I post tomorrow?",
  "Turn my latest ad into a LinkedIn post and an X thread",
];

/**
 * Phase 7: the assistant. Ask in your own words; it answers and proposes
 * actions as buttons. Nothing runs until you click, and no action posts,
 * approves or spends money.
 */
export default function Assistant() {
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [tasks, setTasks] = useState<Record<number, AiTask>>({});
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const load = async () => {
    const list = await api<ChatMessage[]>("/chat");
    setMsgs(list);
    const pending = list.filter((m) => m.role === "assistant" && m.taskId && m.text === "…");
    const next: Record<number, AiTask> = {};
    for (const m of pending) {
      const t = await api<AiTask>(`/tasks/${m.taskId}`).catch(() => null);
      if (t) next[m.id] = t;
    }
    setTasks(next);
  };
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, []);
  useEffect(() => {
    // Braces: newer browsers return a Promise from scrollIntoView, which React must not get as a cleanup.
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs.length]);

  const thinking = Object.values(tasks).some((t) => t.status === "queued" || t.status === "running");
  useEffect(() => {
    if (!thinking) return;
    const t = setInterval(() => load().catch(() => {}), 1500);
    return () => clearInterval(t);
  }, [thinking]);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const send = (t = text) =>
    t.trim() &&
    run(async () => {
      setBusy(true);
      try {
        await api("/chat", "POST", { text: t });
        setText("");
        await load();
      } finally {
        setBusy(false);
      }
    });
  const act = (m: ChatMessage, index?: number) =>
    run(async () => {
      const next = await api<ChatMessage>(`/chat/${m.id}/actions`, "POST", { index });
      setMsgs((cur) => cur.map((x) => (x.id === m.id ? next : x)));
    });
  const skip = (m: ChatMessage, index: number) =>
    run(async () => {
      const next = await api<ChatMessage>(`/chat/${m.id}/skip`, "POST", { index });
      setMsgs((cur) => cur.map((x) => (x.id === m.id ? next : x)));
    });

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <section className="card chat">
        <div className="row">
          <h2 className="grow">Assistant</h2>
          {msgs.length > 0 && (
            <button
              className="sm"
              onClick={() =>
                confirm("Clear the whole chat?") &&
                run(async () => {
                  await api("/chat", "DELETE");
                  await load();
                })
              }
            >
              <Trash2 size={14} aria-hidden="true" /> Clear
            </button>
          )}
        </div>
        <div className="chat-log" aria-live="polite">
          {msgs.length === 0 && (
            <div className="empty">
              <Bot size={30} aria-hidden="true" />
              <p>
                Ask for anything: ideas, posts, ads, repurposing, what to post next. I'll suggest actions you can run
                with one click.
              </p>
              <div className="chips">
                {EXAMPLES.map((e) => (
                  <button key={e} className="sm" onClick={() => send(e)}>
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m) => (
            <div key={m.id} className={`bubble ${m.role}`}>
              {m.role === "assistant" && m.text === "…" && tasks[m.id] ? (
                <TaskBox task={tasks[m.id]} label="assistant reply" onChange={() => load()} onMessage={setMsg} />
              ) : (
                <p>{m.text}</p>
              )}
              {m.actions.length > 0 && (
                <div className="actions">
                  {m.actions.map((a, i) => (
                    <ActionRow key={i} a={a} onRun={() => act(m, i)} onSkip={() => skip(m, i)} />
                  ))}
                  {m.actions.filter((a) => a.state === "proposed").length > 1 && (
                    <button className="main sm" onClick={() => act(m)}>
                      Do all
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            rows={2}
            value={text}
            placeholder="Type in English, Hindi or Hinglish… (Enter to send, Shift+Enter for a new line)"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button className="main" disabled={busy || !text.trim()} aria-label="Send">
            <Send size={16} aria-hidden="true" />
          </button>
        </form>
        <p className="mut small">
          The assistant only suggests. You click to run, and it can't post, approve or spend money.
        </p>
      </section>
    </>
  );
}

function ActionRow({ a, onRun, onSkip }: { a: ChatAction; onRun: () => void; onSkip: () => void }) {
  return (
    <div className={`action ${a.state}`}>
      <span className="grow">
        <b>{a.label}</b>
        {a.result && <small className={a.state === "failed" ? "err" : "mut"}> · {a.result}</small>}
      </span>
      {a.state === "proposed" ? (
        <>
          <button className="sm main" onClick={onRun}>
            Do it
          </button>
          <button className="sm" onClick={onSkip}>
            Skip
          </button>
        </>
      ) : a.link ? (
        <button className="sm" onClick={() => openLink(a.link!)}>
          Open
        </button>
      ) : (
        <span className="chip plain">{a.state}</span>
      )}
    </div>
  );
}
