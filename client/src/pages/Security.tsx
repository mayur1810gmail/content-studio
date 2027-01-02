import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, KeyRound, Lock, LogOut, ShieldCheck, Smartphone } from "lucide-react";
import type { AuthSession, AuthStatus, SecurityEvent, SecurityOverview } from "../../../shared/types.ts";
import { LOCK_KEY, lockAfter, lockNow, PasswordField } from "../components/AuthGate.tsx";
import { Toast } from "../components/Toast.tsx";
import { api, copyText } from "../lib/api.ts";

/**
 * Phase 9: your login and how your accounts and keys are kept. Secrets are
 * never shown here (not even partly): only whether they are set.
 */

const EVENT: Record<string, string> = {
  signup: "Account created",
  login: "Signed in",
  logout: "Signed out",
  "login-failed": "Sign-in failed",
  "reauth-failed": "Wrong password (confirm)",
  unlock: "Unlocked",
  "password-changed": "Password changed",
  "session-ended": "Session ended",
  "sessions-ended": "Other sessions ended",
  "2step-on": "2-step on",
  "2step-off": "2-step off",
  "account-connected": "Account connected",
  "account-connect-started": "Account sign-in opened",
  "account-disconnected": "Account disconnected",
  "device-removed": "Phone removed",
  backup: "Backup made",
  "backup-downloaded": "Backup downloaded",
  "backup-deleted": "Backup deleted",
  restore: "Backup restored",
  autostart: "Start with Windows",
  restart: "App restarted",
  "login-reset": "Login reset (command line)",
};

const when = (t: string) =>
  new Date(t.replace(" ", "T") + (t.includes("Z") ? "" : "Z")).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const PLATFORM: Record<string, string> = { youtube: "YouTube", meta: "Facebook / Instagram", linkedin: "LinkedIn" };

export default function Security() {
  const [st, setSt] = useState<AuthStatus | null>(null);
  const [ov, setOv] = useState<SecurityOverview | null>(null);
  const [sessions, setSessions] = useState<AuthSession[]>([]);
  const [log, setLog] = useState<SecurityEvent[]>([]);
  const [msg, setMsg] = useState("");
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [lockMin, setLockMin] = useState(lockAfter());

  const load = () => {
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then(setSt, () => {});
    api<SecurityOverview>("/security").then(setOv, (e) => setMsg(e.message));
    api<AuthSession[]>("/auth/sessions").then(setSessions, () => {});
    api<SecurityEvent[]>("/security/log?limit=80").then(setLog, () => {});
  };
  useEffect(load, []);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
    load();
  };

  const changePassword = () =>
    run(async () => {
      if (pw.next !== pw.again) throw new Error("The new passwords don't match.");
      await api("/auth/password", "POST", { current: pw.current, password: pw.next });
      setPw({ current: "", next: "", again: "" });
    }, "Password changed. Other devices were signed out.");

  const okCount = ov?.checks.filter((c) => c.ok).length ?? 0;
  const total = ov?.checks.length ?? 0;

  return (
    <div className="grid two">
      <section className="card">
        <div className="row">
          <h2>
            <ShieldCheck size={18} aria-hidden="true" /> Security check
          </h2>
          <button className="sm" onClick={lockNow}>
            <Lock size={14} aria-hidden="true" /> Lock now
          </button>
        </div>
        {ov && (
          <>
            <div className="score-ring">
              <b>
                {okCount}/{total}
              </b>
              <span className="mut">
                {okCount === total ? "Everything looks good." : "A few things would make it safer:"}
              </span>
            </div>
            <ul className="check-list">
              {ov.checks.map((c) => (
                <li key={c.title}>
                  {c.ok ? (
                    <CheckCircle2 size={18} className="ok" aria-label="Done" />
                  ) : c.level === "warn" ? (
                    <AlertTriangle size={18} className="warn" aria-label="To do" />
                  ) : (
                    <Info size={18} className="info" aria-label="Suggestion" />
                  )}
                  <div>
                    <strong>{c.title}</strong>
                    {c.fix && <p>{c.fix}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card">
        <h2>
          <KeyRound size={18} aria-hidden="true" /> Password
        </h2>
        <p className="mut small">
          Signed in as <b>{st?.username}</b>
          {st?.passwordAgeDays !== null && st?.passwordAgeDays !== undefined
            ? ` · password set ${st.passwordAgeDays === 0 ? "today" : `${st.passwordAgeDays} days ago`}`
            : ""}
          .
        </p>
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            changePassword();
          }}
        >
          <PasswordField
            label="Current password"
            value={pw.current}
            onChange={(v) => setPw({ ...pw, current: v })}
            autoComplete="current-password"
          />
          <div className="form-2">
            <PasswordField
              label="New password"
              value={pw.next}
              onChange={(v) => setPw({ ...pw, next: v })}
              autoComplete="new-password"
              meter
            />
            <PasswordField
              label="New password again"
              value={pw.again}
              onChange={(v) => setPw({ ...pw, again: v })}
              autoComplete="new-password"
            />
          </div>
          <div className="form-actions">
            <button className="main" disabled={!pw.current || pw.next.length < 10 || !pw.again}>
              Change password
            </button>
            <span className="mut small">Signs out your other devices.</span>
          </div>
        </form>
        <h3>Auto-lock</h3>
        <label className="cap inline">
          Lock the app when I'm away for
          <select
            value={lockMin}
            onChange={(e) => {
              const v = Number(e.target.value);
              setLockMin(v);
              localStorage.setItem(LOCK_KEY, String(v));
              setMsg(v ? `Locks after ${v} minutes away.` : "Auto-lock off on this device.");
            }}
          >
            {[5, 15, 30, 60, 120, 0].map((m) => (
              <option key={m} value={m}>
                {m ? `${m} minutes` : "Never"}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="card">
        <h2>
          <Smartphone size={18} aria-hidden="true" /> 2-step sign-in
        </h2>
        {st?.twoStep ? (
          <>
            <p>
              <span className="chip done">On</span> Signing in needs your password and a code from your authenticator
              app. {st.recoveryLeft} recovery code{st.recoveryLeft === 1 ? "" : "s"} left.
            </p>
            {recovery && <RecoveryCodes codes={recovery} onDone={() => setRecovery(null)} />}
            <button
              className="danger sm"
              onClick={() => run(() => api("/auth/2step/disable", "POST"), "2-step sign-in off.")}
            >
              Turn off
            </button>
          </>
        ) : setup ? (
          <div className="form-stack">
            <ol className="steps-list">
              <li>
                Open an authenticator app (Google Authenticator, Microsoft Authenticator, 2FAS…) and add an account by{" "}
                <b>setup key</b>.
              </li>
              <li>
                Name it <b>Content Studio</b> and type this key (time-based):
                <div className="setup-key">{setup.secret}</div>
                <button
                  className="sm"
                  type="button"
                  onClick={() => copyText(setup.secret.replace(/\s/g, "")).then(() => setMsg("Key copied."))}
                >
                  Copy key
                </button>
              </li>
              <li>Type the 6-digit code it shows:</li>
            </ol>
            <form
              className="form-actions"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  const r = await api<{ recovery: string[] }>("/auth/2step/enable", "POST", { code });
                  setRecovery(r.recovery);
                  setSetup(null);
                  setCode("");
                }, "2-step sign-in is on.");
              }}
            >
              <input
                className="auto"
                style={{ width: 140, letterSpacing: "0.2em", textAlign: "center" }}
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                aria-label="6-digit code"
              />
              <button className="main" disabled={code.length !== 6}>
                Turn on
              </button>
              <button type="button" className="ghost" onClick={() => setSetup(null)}>
                Cancel
              </button>
            </form>
          </div>
        ) : (
          <>
            <p className="mut">
              Adds a second lock: even someone with your password can't get in without your phone. Works offline, free.
            </p>
            <button className="main" onClick={() => run(async () => setSetup(await api("/auth/2step/start", "POST")))}>
              Set up 2-step sign-in
            </button>
            {recovery && <RecoveryCodes codes={recovery} onDone={() => setRecovery(null)} />}
          </>
        )}
      </section>

      <section className="card">
        <div className="row">
          <h2>Signed-in devices</h2>
          {sessions.length > 1 && (
            <button
              className="sm"
              onClick={() => run(() => api("/auth/sessions/end-others", "POST"), "Other devices signed out.")}
            >
              <LogOut size={14} aria-hidden="true" /> Sign out others
            </button>
          )}
        </div>
        <ul className="backup-list">
          {sessions.map((s) => (
            <li key={s.id}>
              <span className="name">
                {s.device} {s.current && <span className="chip done">This device</span>}
                <small>
                  {s.ip ?? "?"} · signed in {when(s.created)} · last seen {when(s.lastSeen)}
                  {s.remember ? " · kept signed in" : ""}
                </small>
              </span>
              {!s.current && (
                <button
                  className="sm danger"
                  onClick={() => run(() => api(`/auth/sessions/${s.id}`, "DELETE"), "Signed out.")}
                >
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card span-all">
        <h2>Connected accounts</h2>
        <p className="mut small">
          Sign-ins are stored encrypted (AES-256-GCM) and never sent to the browser, so nothing here can be copied off
          the screen. Connecting, disconnecting and changing them asks for your password.
        </p>
        {ov && ov.connections.length === 0 && (
          <p className="empty">No accounts connected. Connect them on the Publish page.</p>
        )}
        <div className="key-grid">
          {ov?.connections.map((c) => (
            <div className="key-tile" key={c.platform}>
              <Lock size={16} aria-hidden="true" />
              <div className="grow-min">
                <b>{PLATFORM[c.platform] ?? c.platform}</b>
                <small>
                  {c.name ?? "Connected"} · <span className="secret-dots">••••••••</span>
                </small>
              </div>
              <span className={`state ${c.status === "ok" ? "set" : "on"}`}>
                {c.status === "ok" ? "Encrypted" : "Needs attention"}
              </span>
            </div>
          ))}
        </div>
        <h3>API keys (.env)</h3>
        <p className="mut small">
          Keys live only in the <code>.env</code> file on this laptop and are never shown or changed from the app. This
          list only says whether each one is set.
        </p>
        <div className="key-grid">
          {ov?.keys.map((k) => (
            <div className="key-tile" key={k.name}>
              <div className="grow-min">
                <code>{k.name}</code>
                <small>{k.purpose}</small>
              </div>
              <span className={`state ${k.set ? "set" : "unset"}`}>{k.set ? "Set" : "Not set"}</span>
            </div>
          ))}
        </div>
        <h3>Safety switches</h3>
        <div className="key-grid">
          {ov?.flags.map((f) => (
            <div className="key-tile" key={f.name}>
              <div className="grow-min">
                <code>{f.name}</code>
                <small>{f.label}</small>
              </div>
              <span className={`state ${f.on ? "on" : "unset"}`}>{f.on ? "On" : "Off"}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="card span-all">
        <h2>Activity</h2>
        {log.length === 0 ? (
          <p className="empty">Nothing yet.</p>
        ) : (
          <ul className="log-list">
            {log.map((e) => (
              <li key={e.id}>
                <time>{when(e.at)}</time>
                <span className={e.event.includes("failed") ? "bad" : ""}>
                  <b>{EVENT[e.event] ?? e.event}</b>
                  {e.detail ? <span className="mut"> · {e.detail}</span> : null}
                </span>
                <span className="ip">{e.ip ?? ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Toast msg={msg} onDone={() => setMsg("")} />
    </div>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className="restore-box">
      <b>Save these recovery codes now</b>
      <span className="small">Each works once if you lose your phone. They won't be shown again.</span>
      <div className="recovery-codes">
        {codes.map((c) => (
          <code key={c}>{c}</code>
        ))}
      </div>
      <div className="form-actions">
        <button className="sm" onClick={() => copyText(codes.join("\n"))}>
          Copy all
        </button>
        <button className="main sm" onClick={onDone}>
          I saved them
        </button>
      </div>
    </div>
  );
}
