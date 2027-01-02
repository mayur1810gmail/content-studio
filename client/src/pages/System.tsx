import { useEffect, useRef, useState } from "react";
import { Archive, Download, HardDrive, Power, RotateCcw, Trash2, Upload } from "lucide-react";
import type { BackupInfo, BackupPreview, BackupSettings, SystemStatus } from "../../../shared/types.ts";
import { PasswordField } from "../components/AuthGate.tsx";
import { Toast } from "../components/Toast.tsx";
import { api, copyText } from "../lib/api.ts";

/**
 * Phase 9: run in the background (no terminal), start with Windows,
 * backups (manual, scheduled, encrypted) and restore.
 */

const size = (n: number) =>
  n > 1024 ** 3
    ? `${(n / 1024 ** 3).toFixed(1)} GB`
    : n > 1024 ** 2
      ? `${(n / 1024 ** 2).toFixed(1)} MB`
      : `${Math.max(1, Math.round(n / 1024))} KB`;
const when = (t: string) =>
  new Date(t).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function Cmd({ text, onCopy }: { text: string; onCopy: () => void }) {
  return (
    <div className="cmd">
      <span>{text}</span>
      <button className="sm" onClick={() => copyText(text).then(onCopy)}>
        Copy
      </button>
    </div>
  );
}

export default function System() {
  const [sys, setSys] = useState<SystemStatus | null>(null);
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [form, setForm] = useState<BackupSettings | null>(null);
  const [bpw, setBpw] = useState("");
  const [oneOffPw, setOneOffPw] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [restorePw, setRestorePw] = useState("");
  const [needPw, setNeedPw] = useState<{ name?: string; file?: File } | null>(null);
  const [confirm, setConfirm] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => {
    api<SystemStatus>("/system").then(setSys, (e) => setMsg(e.message));
    api<BackupInfo>("/backups").then(
      (i) => {
        setInfo(i);
        setForm((f) => f ?? i.settings);
      },
      (e) => setMsg(e.message),
    );
  };
  useEffect(load, []);

  const run = async (label: string, f: () => Promise<unknown>, done?: string) => {
    setBusy(label);
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
    setBusy("");
    load();
  };

  const backupNow = () =>
    run("backup", async () => {
      const r = await api<{ name: string; size: number; encrypted: boolean }>(
        "/backups",
        "POST",
        oneOffPw ? { password: oneOffPw } : {},
      );
      setOneOffPw("");
      setMsg(`Backup saved: ${r.name} (${size(r.size)}${r.encrypted ? ", encrypted" : ""}).`);
    });

  const download = (name: string) =>
    run("dl", async () => {
      const r = await api<{ url: string }>(`/backups/${encodeURIComponent(name)}/link`, "POST");
      const a = document.createElement("a");
      a.href = r.url;
      a.download = name;
      a.click();
    });

  const previewStored = (name: string, password = "") =>
    run("preview", async () => {
      try {
        setPreview(await api<BackupPreview>(`/backups/${encodeURIComponent(name)}/preview`, "POST", { password }));
        setNeedPw(null);
        setRestorePw("");
      } catch (e) {
        if (name.endsWith(".csbk")) setNeedPw({ name });
        throw e;
      }
    });

  const previewFile = (file: File, password = "") =>
    run("preview", async () => {
      const r = await fetch("/api/restore/upload", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-Backup-Password": encodeURIComponent(password) },
        body: file,
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) {
        if (j?.code === "password") setNeedPw({ file });
        throw new Error(j?.error ?? "Couldn't read that file.");
      }
      setPreview(j);
      setNeedPw(null);
      setRestorePw("");
    });

  const apply = () =>
    run("restore", async () => {
      const r = await api<{ safety: string; reconnect: number }>(`/restore/${preview!.id}/apply`, "POST", {
        confirm,
      });
      setPreview(null);
      setConfirm("");
      setMsg(
        `Restored. A safety copy of before was saved (${r.safety}).${r.reconnect ? ` Reconnect ${r.reconnect} account(s) on Publish.` : ""} Reloading…`,
      );
      setTimeout(() => location.reload(), 2500);
    });

  const saveSettings = () =>
    run(
      "settings",
      async () => {
        const body: Record<string, unknown> = { ...form };
        delete body.hasPassword;
        if (bpw) body.password = bpw;
        const s = await api<BackupSettings>("/backups/settings", "PUT", body);
        setForm(s);
        setBpw("");
      },
      "Backup settings saved.",
    );

  const bg = sys?.mode === "background";

  return (
    <div className="grid two">
      <section>
        <h2>
          <Power size={18} aria-hidden="true" /> Background running
        </h2>
        <div className="status-line">
          <span className={`status-dot${bg ? " on" : ""}`} aria-hidden="true" />
          <b>{bg ? "Running in the background" : "Running from a terminal (npm run dev)"}</b>
          {sys && <span className="mut small">since {when(sys.started)}</span>}
        </div>
        <p className="mut small">
          In the background the app keeps working with no terminal open: reminders, the daily trend fetch, scheduled
          workflows and backups all run. It restarts itself if it crashes. Open it at{" "}
          <b>http://127.0.0.1:{sys?.port ?? 3001}</b>, or install it as an app from the browser's address bar.
        </p>
        <h3>Commands (run in the project folder)</h3>
        <Cmd text="npm run bg:start" onCopy={() => setMsg("Copied.")} />
        <Cmd text="npm run bg:stop" onCopy={() => setMsg("Copied.")} />
        <Cmd text="npm run bg:status" onCopy={() => setMsg("Copied.")} />
        <p className="mut small">
          Stop <code>npm run dev</code> first: both use the same port. <code>bg:start</code> builds the app the first
          time.
        </p>
        <div className="form-actions">
          <button
            className="sm"
            disabled={!bg || !!busy}
            title={bg ? "" : "Only in background mode"}
            onClick={() =>
              run("restart", async () => {
                await api("/system/restart", "POST");
                setMsg("Restarting… the page reloads in a few seconds.");
                setTimeout(() => location.reload(), 5000);
              })
            }
          >
            <RotateCcw size={14} aria-hidden="true" /> Restart app
          </button>
        </div>
        {bg && sys && sys.log.length > 0 && (
          <details>
            <summary>Recent log</summary>
            <pre className="log-box">{sys.log.join("\n")}</pre>
          </details>
        )}
      </section>

      <section>
        <h2>Start with Windows</h2>
        {sys?.platform !== "win32" ? (
          <p className="mut">Only on Windows.</p>
        ) : (
          <>
            <label className="switch">
              <input
                type="checkbox"
                checked={!!sys?.autostart}
                disabled={!!busy}
                onChange={(e) =>
                  run(
                    "auto",
                    () => api("/system/autostart", "PUT", { on: e.target.checked }),
                    e.target.checked
                      ? "Content Studio now starts when you sign in to Windows."
                      : "Won't start with Windows.",
                  )
                }
              />
              <span>Start Content Studio in the background when I sign in</span>
            </label>
            <p className="mut small">
              Adds a small script to your Windows Startup folder (no admin rights, nothing installed). Turn it off here
              any time.
            </p>
          </>
        )}
        <h3>
          <HardDrive size={16} aria-hidden="true" /> Storage
        </h3>
        <div className="stats">
          <div className="kpi">
            <span>Database</span>
            <b>{sys ? size(sys.dbBytes) : "…"}</b>
          </div>
          <div className="kpi">
            <span>Library files</span>
            <b>{sys ? size(sys.assetBytes) : "…"}</b>
          </div>
        </div>
      </section>

      <section className="span-all">
        <div className="row">
          <h2>
            <Archive size={18} aria-hidden="true" /> Backups
          </h2>
          <span className="mut small">
            Folder: <code>{info?.folder}</code>
          </span>
        </div>
        <p className="mut small">
          A backup is one file with your database and every library file. Encrypted backups (<b>.csbk</b>) also carry
          the key for your saved sign-ins, so they restore fully on another computer. Keep the password somewhere safe:
          without it the backup can't be opened.
        </p>
        <div className="form-actions">
          <PasswordFieldInline value={oneOffPw} onChange={setOneOffPw} />
          <button className="main" disabled={!!busy} onClick={backupNow}>
            <Archive size={15} aria-hidden="true" /> {busy === "backup" ? "Backing up…" : "Back up now"}
          </button>
          <button className="sm" disabled={!!busy} onClick={() => fileRef.current?.click()}>
            <Upload size={14} aria-hidden="true" /> Restore from a file…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".zip,.csbk"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) previewFile(f);
            }}
          />
        </div>

        {needPw && (
          <form
            className="restore-box"
            onSubmit={(e) => {
              e.preventDefault();
              if (needPw.name) previewStored(needPw.name, restorePw);
              else if (needPw.file) previewFile(needPw.file, restorePw);
            }}
          >
            <b>This backup is encrypted</b>
            <PasswordField
              label="Backup password"
              value={restorePw}
              onChange={setRestorePw}
              autoComplete="off"
              autoFocus
            />
            <div className="form-actions">
              <button className="main" disabled={!restorePw || !!busy}>
                Open
              </button>
              <button type="button" className="ghost" onClick={() => setNeedPw(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {preview && (
          <div className="restore-box" role="region" aria-label="Restore preview">
            <b>Restore this backup?</b>
            <dl>
              <dt>Made</dt>
              <dd>{when(preview.manifest.created)}</dd>
              <dt>Contains</dt>
              <dd>
                {Object.entries(preview.manifest.counts)
                  .map(([k, v]) => `${v} ${k}`)
                  .join(", ")}
                , {preview.manifest.files} files
              </dd>
              <dt>Sign-ins</dt>
              <dd>
                {preview.manifest.includesKey
                  ? "Included (encrypted backup)"
                  : "Key not included: accounts may need reconnecting"}
              </dd>
            </dl>
            <p className="small" style={{ margin: 0 }}>
              Everything now in the app is replaced by this backup (your login stays the same). A safety backup of today
              is made first, so you can undo. Type <b>RESTORE</b> to confirm.
            </p>
            <div className="form-actions">
              <input
                className="auto"
                style={{ width: 140 }}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="RESTORE"
                aria-label="Type RESTORE to confirm"
              />
              <button className="main" disabled={confirm !== "RESTORE" || !!busy} onClick={apply}>
                {busy === "restore" ? "Restoring…" : "Restore"}
              </button>
              <button
                className="ghost"
                onClick={() => {
                  api(`/restore/${preview.id}`, "DELETE").catch(() => {});
                  setPreview(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <h3>Saved backups</h3>
        {info && info.files.length === 0 ? (
          <p className="empty">No backups yet. Click Back up now.</p>
        ) : (
          <ul className="backup-list">
            {info?.files.map((f) => (
              <li key={f.name}>
                <span className="name">
                  {f.name}
                  <small>
                    {when(f.created)} · {size(f.size)} · {f.encrypted ? "encrypted" : "not encrypted"}
                    {f.kind !== "manual"
                      ? ` · ${f.kind === "auto" ? "automatic" : "safety copy before a restore"}`
                      : ""}
                  </small>
                </span>
                <button className="sm" disabled={!!busy} onClick={() => download(f.name)}>
                  <Download size={14} aria-hidden="true" /> Download
                </button>
                <button className="sm" disabled={!!busy} onClick={() => previewStored(f.name)}>
                  <RotateCcw size={14} aria-hidden="true" /> Restore
                </button>
                <button
                  className="sm danger"
                  aria-label={`Delete ${f.name}`}
                  disabled={!!busy}
                  onClick={() =>
                    confirmDelete(f.name) &&
                    run("del", () => api(`/backups/${encodeURIComponent(f.name)}`, "DELETE"), "Deleted.")
                  }
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {form && (
        <section className="span-all">
          <h2>Automatic backups</h2>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              saveSettings();
            }}
          >
            <div className="form-2">
              <label className="field">
                <span className="field-label">How often</span>
                <select
                  value={form.schedule}
                  onChange={(e) => setForm({ ...form, schedule: e.target.value as BackupSettings["schedule"] })}
                >
                  <option value="off">Off</option>
                  <option value="daily">Every day</option>
                  <option value="weekly">Every week</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">After this hour</span>
                <select value={form.hour} onChange={(e) => setForm({ ...form, hour: Number(e.target.value) })}>
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, "0")}:00
                    </option>
                  ))}
                </select>
                <span className="field-hint">Runs when the app is on (background mode keeps it on).</span>
              </label>
              <label className="field">
                <span className="field-label">Keep the newest</span>
                <select value={form.keep} onChange={(e) => setForm({ ...form, keep: Number(e.target.value) })}>
                  {[3, 5, 7, 14, 30].map((k) => (
                    <option key={k} value={k}>
                      {k} automatic backups
                    </option>
                  ))}
                </select>
                <span className="field-hint">Backups you make by hand are never deleted.</span>
              </label>
              <label className="field">
                <span className="field-label">Folder (optional)</span>
                <input
                  value={form.folder}
                  onChange={(e) => setForm({ ...form, folder: e.target.value })}
                  placeholder={info?.folder}
                  spellCheck={false}
                />
                <span className="field-hint">
                  A full path, e.g. another drive or a Google Drive / OneDrive synced folder.
                </span>
              </label>
              <PasswordField
                label={form.hasPassword ? "Backup password (saved — type to change)" : "Backup password"}
                value={bpw}
                onChange={setBpw}
                autoComplete="new-password"
                hint="At least 8 characters. Stored encrypted; used for automatic backups."
              />
              <label className="switch" style={{ alignSelf: "center" }}>
                <input
                  type="checkbox"
                  checked={form.encrypt}
                  onChange={(e) => setForm({ ...form, encrypt: e.target.checked })}
                  disabled={!form.hasPassword && !bpw}
                />
                <span>Encrypt backups with this password</span>
              </label>
            </div>
            <div className="form-actions">
              <button className="main" disabled={!!busy}>
                Save
              </button>
              {info?.lastAuto && <span className="mut small">Last automatic backup: {when(info.lastAuto)}</span>}
            </div>
          </form>
        </section>
      )}
      <Toast msg={msg} onDone={() => setMsg("")} />
    </div>
  );
}

const confirmDelete = (name: string) => window.confirm(`Delete ${name}? This can't be undone.`);

function PasswordFieldInline({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="password"
      className="auto"
      style={{ width: 230 }}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Password to encrypt (optional)"
      autoComplete="new-password"
      aria-label="Password to encrypt this backup (optional)"
    />
  );
}
