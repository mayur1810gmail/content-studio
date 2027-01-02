import { useState } from "react";

/** Shown to a phone that isn't paired yet: type the 6-digit code from the laptop. */
export default function Pair() {
  const [code, setCode] = useState("");
  const [name, setName] = useState(() =>
    /iPhone/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android phone" : "Phone",
  );
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr("");
    const r = await fetch("/api/phone/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, name }),
    }).catch(() => null);
    const j = await r?.json().catch(() => null);
    setBusy(false);
    if (r?.ok) location.replace("/");
    else setErr(j?.error ?? "Could not reach the laptop.");
  };
  return (
    <main className="pair-page">
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <img src="/icons/icon-192.png" alt="" width={64} height={64} />
        <h1>Pair this phone</h1>
        <p className="mut">On the laptop open Phone → Pair a phone, then type the code.</p>
        <label>
          Code
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="code-input"
            autoFocus
          />
        </label>
        <label>
          Name this device
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <button className="main" disabled={code.length !== 6 || busy}>
          {busy ? "Pairing…" : "Pair"}
        </button>
      </form>
    </main>
  );
}
