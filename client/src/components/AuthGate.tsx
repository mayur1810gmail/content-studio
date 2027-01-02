import { useEffect, useRef, useState, type ReactNode } from "react";
import { Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import type { AuthStatus } from "../../../shared/types.ts";
import { emitAuth, setPasswordAsker } from "../lib/auth.ts";

/**
 * Shows the app only to the signed-in owner. First run: create the account
 * (laptop only). Then: sign in (with a 2-step code if turned on). A locked
 * screen needs the password. Also hosts the "confirm your password" dialog
 * and the idle auto-lock.
 */

async function post(path: string, body: object) {
  const r = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const j = await r?.json().catch(() => null);
  if (!r) throw Object.assign(new Error("The app's server isn't answering. Is it running?"), { code: "" });
  if (!r.ok) throw Object.assign(new Error(j?.error ?? `Failed (${r.status}).`), { code: j?.code ?? "" });
  return j;
}

export function strength(pw: string): { score: number; label: string } {
  let s = 0;
  if (pw.length >= 10) s++;
  if (pw.length >= 14) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^\w\s]/.test(pw) || /\s/.test(pw.trim())) s++;
  const score = pw.length < 10 ? Math.min(s, 1) : Math.min(s, 4);
  return { score, label: ["Too short", "Weak", "Okay", "Good", "Strong"][score] };
}

export function PasswordField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  autoFocus?: boolean;
  meter?: boolean;
  hint?: string;
}) {
  const [show, setShow] = useState(false);
  const st = strength(props.value);
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      <span className="pw-wrap">
        <input
          type={show ? "text" : "password"}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          autoComplete={props.autoComplete}
          autoFocus={props.autoFocus}
          spellCheck={false}
          autoCapitalize="off"
          maxLength={200}
        />
        <button
          type="button"
          className="pw-eye"
          onClick={() => setShow(!show)}
          aria-label={show ? "Hide password" : "Show password"}
          title={show ? "Hide" : "Show"}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
      {props.meter && props.value && (
        <span className={`pw-meter s${st.score}`} aria-live="polite">
          <i />
          <i />
          <i />
          <i />
          <em>{st.label}</em>
        </span>
      )}
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </label>
  );
}

function AuthCard({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-card card">
        <div className="auth-head">
          <img src="/icons/icon-192.png" alt="" width={52} height={52} />
          <h1>{title}</h1>
          <p className="mut">{sub}</p>
        </div>
        {children}
      </div>
      <p className="auth-foot mut">
        <ShieldCheck size={14} aria-hidden="true" /> Private to this computer. Nothing is sent anywhere.
      </p>
    </main>
  );
}

function Signup({ done }: { done: () => void }) {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setErr("");
    if (pw !== pw2) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      await post("signup", { username, password: pw });
      done();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <AuthCard
      title="Create your account"
      sub="One account protects everything in Content Studio. Only you will have it."
    >
      <form
        className="auth-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="field">
          <span className="field-label">Username</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
            autoCapitalize="off"
            spellCheck={false}
            maxLength={40}
          />
        </label>
        <PasswordField
          label="Password"
          value={pw}
          onChange={setPw}
          autoComplete="new-password"
          meter
          hint="At least 10 characters. A short sentence is easy to remember and hard to guess."
        />
        <PasswordField label="Password again" value={pw2} onChange={setPw2} autoComplete="new-password" />
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <button className="main block" disabled={busy || !username || pw.length < 10 || !pw2}>
          {busy ? "Creating…" : "Create account"}
        </button>
        <p className="mut small">
          Forgot it later? Run <code>npm run reset-login</code> on this laptop. Your content stays.
        </p>
      </form>
    </AuthCard>
  );
}

function Login({ done }: { done: () => void }) {
  const [username, setUsername] = useState(() => localStorage.getItem("lastUser") ?? "");
  const [pw, setPw] = useState("");
  const [code, setCode] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [remember, setRemember] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setErr("");
    setBusy(true);
    try {
      await post("login", { username, password: pw, code: needCode ? code : undefined, remember });
      localStorage.setItem("lastUser", username);
      done();
    } catch (e) {
      const c = (e as { code?: string }).code;
      if (c === "totp") {
        if (needCode) setErr((e as Error).message);
        setNeedCode(true);
      } else setErr((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <AuthCard title="Welcome back" sub="Sign in to Content Studio.">
      <form
        className="auth-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {!needCode ? (
          <>
            <label className="field">
              <span className="field-label">Username</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus={!username}
                autoCapitalize="off"
                spellCheck={false}
              />
            </label>
            <PasswordField
              label="Password"
              value={pw}
              onChange={setPw}
              autoComplete="current-password"
              autoFocus={!!username}
            />
            <label className="check">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              Keep me signed in for 30 days
            </label>
          </>
        ) : (
          <label className="field">
            <span className="field-label">6-digit code from your authenticator app</span>
            <input
              className="code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\dA-Za-z-]/g, "").slice(0, 11))}
              autoFocus
            />
            <span className="field-hint">Lost your phone? Type one of your recovery codes instead.</span>
          </label>
        )}
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <button className="main block" disabled={busy || !username || !pw || (needCode && code.length < 6)}>
          {busy ? "Signing in…" : needCode ? "Verify" : "Sign in"}
        </button>
        {needCode && (
          <button type="button" className="ghost block" onClick={() => (setNeedCode(false), setCode(""))}>
            Back
          </button>
        )}
      </form>
    </AuthCard>
  );
}

function Locked({ done, username }: { done: () => void; username: string | null }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <AuthCard title="Locked" sub={`${username ? `Signed in as ${username}. ` : ""}Enter your password to carry on.`}>
      <form
        className="auth-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await post("unlock", { password: pw });
            done();
          } catch (e) {
            setErr((e as Error).message);
          }
          setBusy(false);
        }}
      >
        <PasswordField label="Password" value={pw} onChange={setPw} autoComplete="current-password" autoFocus />
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <button className="main block" disabled={busy || !pw}>
          <Lock size={15} aria-hidden="true" /> {busy ? "Unlocking…" : "Unlock"}
        </button>
        <button
          type="button"
          className="ghost block"
          onClick={async () => {
            await post("logout", {}).catch(() => {});
            location.reload();
          }}
        >
          Sign out instead
        </button>
      </form>
    </AuthCard>
  );
}

/** "Confirm your password" before sensitive actions. */
function Reauth() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  useEffect(() => {
    setPasswordAsker((resolve) => {
      resolver.current = resolve;
      setPw("");
      setErr("");
      setOpen(true);
    });
    return () => setPasswordAsker(null);
  }, []);
  const close = (ok: boolean) => {
    setOpen(false);
    resolver.current?.(ok);
    resolver.current = null;
  };
  if (!open) return null;
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-labelledby="reauth-title">
      <form
        className="modal card"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await post("reauth", { password: pw });
            close(true);
          } catch (e) {
            setErr((e as Error).message);
          }
          setBusy(false);
        }}
        onKeyDown={(e) => e.key === "Escape" && close(false)}
      >
        <h2 id="reauth-title">
          <ShieldCheck size={18} aria-hidden="true" /> Confirm it's you
        </h2>
        <p className="mut">
          This changes accounts, keys or backups. Enter your password. You won't be asked again for 10 minutes.
        </p>
        <PasswordField label="Password" value={pw} onChange={setPw} autoComplete="current-password" autoFocus />
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <div className="row end">
          <button type="button" className="ghost" onClick={() => close(false)}>
            Cancel
          </button>
          <button className="main" disabled={busy || !pw}>
            {busy ? "Checking…" : "Confirm"}
          </button>
        </div>
      </form>
    </div>
  );
}

export const LOCK_KEY = "lockAfterMin";
export const lockAfter = () => Number(localStorage.getItem(LOCK_KEY) ?? 30);

export function lockNow() {
  fetch("/api/auth/lock", { method: "POST" }).finally(() => emitAuth("locked"));
}

export function signOut() {
  fetch("/api/auth/logout", { method: "POST" }).finally(() => location.reload());
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [st, setSt] = useState<AuthStatus | null>(null);
  const [down, setDown] = useState(false);
  const load = () =>
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((j: AuthStatus) => {
        setSt(j);
        setDown(false);
      })
      .catch(() => setDown(true));
  useEffect(() => {
    load();
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail;
      setSt((s) => (s ? { ...s, signedIn: false, locked: d === "locked" } : s));
      if (d === "auth") load();
    };
    addEventListener("cs-auth", on);
    return () => removeEventListener("cs-auth", on);
  }, []);

  // Idle auto-lock (mouse, keys, touch reset the timer).
  useEffect(() => {
    if (!st?.signedIn) return;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const evs = ["mousemove", "keydown", "pointerdown", "scroll", "touchstart"];
    evs.forEach((e) => addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      const min = lockAfter();
      if (min > 0 && Date.now() - last > min * 60_000) lockNow();
    }, 20_000);
    return () => {
      evs.forEach((e) => removeEventListener(e, bump));
      clearInterval(t);
    };
  }, [st?.signedIn]);

  if (down)
    return (
      <AuthCard
        title="Can't reach the app"
        sub="The server isn't answering. Start it with npm run dev or npm run bg:start."
      >
        <button className="main block" onClick={load}>
          Try again
        </button>
      </AuthCard>
    );
  if (!st) return <div className="auth-page" aria-busy="true" />;
  if (st.setup) return <Signup done={load} />;
  if (st.locked) return <Locked done={load} username={st.username} />;
  if (!st.signedIn) return <Login done={load} />;
  return (
    <>
      {children}
      <Reauth />
    </>
  );
}
