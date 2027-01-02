import { useEffect, useState } from "react";
import type { PhoneStatus } from "../../../shared/types.ts";
import { Toast } from "../components/Toast.tsx";
import { api } from "../lib/api.ts";

const fromB64u = (s: string) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

/**
 * Phase 8: phone & alerts. Install the app, open it from your phone on home
 * Wi-Fi (paired devices only), and choose notifications.
 */
export default function Phone() {
  const [s, setS] = useState<PhoneStatus | null>(null);
  const [perm, setPerm] = useState<string>("Notification" in window ? Notification.permission : "unsupported");
  const [pushed, setPushed] = useState<boolean | null>(null);
  const [msg, setMsg] = useState("");
  const load = () => api<PhoneStatus>("/phone").then(setS, (e) => setMsg(e.message));
  useEffect(() => {
    load();
    navigator.serviceWorker
      ?.getRegistration()
      .then((r) => r?.pushManager.getSubscription())
      .then(
        (sub) => setPushed(!!sub),
        () => setPushed(false),
      );
  }, []);
  // The code expires in 5 minutes; keep the status fresh while it shows.
  useEffect(() => {
    if (!s?.pairing) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [s?.pairing?.code]);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
    load();
  };

  const allowDesktop = () =>
    run(async () => {
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== "granted") throw new Error("Notifications are blocked in this browser's site settings.");
    }, "Desktop notifications on.");

  const enablePush = () =>
    run(async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window))
        throw new Error("This browser can't receive push here. Phones need the app opened over https (see below).");
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== "granted") throw new Error("Notifications are blocked in this browser's site settings.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: fromB64u(s!.push.publicKey),
      });
      await api("/phone/push/subscribe", "POST", {
        ...sub.toJSON(),
        label: navigator.userAgent.includes("Mobile") ? "Phone" : "Computer",
      });
      setPushed(true);
    }, "Push notifications on for this device.");

  const disablePush = () =>
    run(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await api("/phone/push/unsubscribe", "POST", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setPushed(false);
    }, "Push turned off for this device.");

  const onLaptop = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="grid">
        <section className="card">
          <h2>Use it on your phone</h2>
          {s && !s.lan.enabled && (
            <>
              <p className="notice">Phone access is off, so the app only answers this laptop.</p>
              <ol className="tips">
                <li>
                  In <code>.env</code> add <code>LAN_ACCESS=yes</code>.
                </li>
                <li>
                  Build the app once: <code>npm run build</code>.
                </li>
                <li>
                  Restart <code>npm run dev</code> (or <code>npm start</code>). Windows may ask to allow Node on{" "}
                  <b>private networks</b> only. Allow private, never public.
                </li>
                <li>Come back here to pair your phone.</li>
              </ol>
            </>
          )}
          {s?.lan.enabled && (
            <>
              {s.lan.reason && <p className="notice bad">{s.lan.reason}</p>}
              {s.lan.url && (
                <p>
                  On your phone (same Wi-Fi), open <b className="mono">{s.lan.url}</b>
                </p>
              )}
              {onLaptop ? (
                s.pairing ? (
                  <div className="pair-code">
                    <span className="mut">Type this code on the phone</span>
                    <b>{s.pairing.code}</b>
                    <small className="mut">expires {new Date(s.pairing.expires).toLocaleTimeString()}</small>
                  </div>
                ) : (
                  <button className="main" onClick={() => run(() => api("/phone/pair", "POST"))}>
                    Pair a phone
                  </button>
                )
              ) : (
                <p className="mut">Pairing and removing devices is done on the laptop.</p>
              )}
              <h3>Paired devices</h3>
              {!s.devices.length && <p className="mut">None yet.</p>}
              <ul className="plain-list">
                {s.devices.map((d) => (
                  <li key={d.id} className="row">
                    <span className="grow">
                      📱 <b>{d.name}</b> <small className="mut">last seen {d.lastSeen?.slice(0, 16) ?? "never"}</small>
                    </span>
                    {onLaptop && (
                      <button
                        className="sm ghost danger"
                        onClick={() =>
                          confirm(`Remove ${d.name}? It will need a new code.`) &&
                          run(() => api(`/phone/devices/${d.id}`, "DELETE"), "Removed.")
                        }
                      >
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>Safety</h3>
          <ul className="tips">
            <li>
              Only this laptop and paired devices on your home Wi-Fi get in. Nothing is reachable from the internet.
            </li>
            <li>Pairing codes work once and expire in 5 minutes. Remove a lost phone here.</li>
            <li>Don't turn this on at a café or office Wi-Fi.</li>
          </ul>
        </section>

        <section className="card">
          <h2>Notifications</h2>
          <p className="mut">
            The bell shows what needs you: a reply to paste, an approval, a failed job, reminders, bills, brand
            comments.
          </p>
          <div className="alert-row">
            <div className="grow">
              <b>Desktop pop-ups</b>
              <small className="mut">While the app is open in this browser.</small>
            </div>
            {perm === "granted" ? (
              <span className="chip done">on</span>
            ) : perm === "unsupported" ? (
              <span className="chip plain">not supported</span>
            ) : (
              <button className="sm main alt" onClick={allowDesktop}>
                Allow
              </button>
            )}
          </div>
          <div className="alert-row">
            <div className="grow">
              <b>Push to this device</b>
              <small className="mut">
                Even when the app is closed. Needs https off the laptop, and ALLOW_PUSH=yes in .env.
              </small>
            </div>
            {pushed ? (
              <button className="sm" onClick={disablePush}>
                Turn off
              </button>
            ) : (
              <button className="sm main alt" onClick={enablePush} disabled={!s}>
                Turn on
              </button>
            )}
          </div>
          <p className="mut">
            {s?.push.subscriptions ?? 0} device(s) set up for push. Pushes carry only a short title, encrypted, through
            your browser's own push service.
          </p>
          <button
            className="sm"
            onClick={() => run(() => api("/phone/push/test", "POST"), "Test sent. Check the bell.")}
          >
            Send a test
          </button>

          <h2>Install as an app</h2>
          <ul className="tips">
            <li>
              <b>Laptop (Chrome / Edge):</b> the install icon in the address bar, or menu → “Install Content Studio”.
            </li>
            <li>
              <b>Android:</b> Chrome menu → “Add to Home screen”.
            </li>
            <li>
              <b>iPhone:</b> Safari → Share → “Add to Home Screen”. Push on iPhone works only after adding it to the
              Home Screen.
            </li>
            <li>
              Phones need https to install and get push. Make a certificate for your laptop with <code>mkcert</code>,
              then set <code>LAN_TLS_CERT</code> and <code>LAN_TLS_KEY</code> in .env (see .env.example).
            </li>
          </ul>
        </section>
      </div>
    </>
  );
}
