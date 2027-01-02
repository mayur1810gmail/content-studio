/**
 * Wraps window.fetch once so every API call (including the many plain
 * fetch() calls) reacts to the login: 401 → show the sign-in / lock screen,
 * 403 "reauth" → ask for the password, then retry the same request once.
 */

type AuthState = "auth" | "locked";
type Ask = (resolve: (ok: boolean) => void) => void;

let askPassword: Ask | null = null;
export const setPasswordAsker = (fn: Ask | null) => {
  askPassword = fn;
};

const native = window.fetch.bind(window);
let pending: Promise<boolean> | null = null;

function isApi(input: RequestInfo | URL) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return url.startsWith("/api/") || url.startsWith(`${location.origin}/api/`);
}

async function codeOf(r: Response): Promise<string | undefined> {
  if (!(r.headers.get("content-type") ?? "").includes("json")) return undefined;
  const j = await r
    .clone()
    .json()
    .catch(() => null);
  return j?.code;
}

export const emitAuth = (state: AuthState) => dispatchEvent(new CustomEvent("cs-auth", { detail: state }));

export function installAuthFetch() {
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const r = await native(input, init);
    if (!isApi(input) || (r.status !== 401 && r.status !== 403)) return r;
    const url = String(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (/\/api\/auth\/(status|login|signup|reauth|unlock)/.test(url)) return r;
    const code = await codeOf(r);
    if (r.status === 401 && (code === "auth" || code === "locked")) emitAuth(code);
    if (r.status === 403 && code === "reauth" && askPassword) {
      // One password prompt at a time; parallel calls wait for the same answer.
      pending ??= new Promise<boolean>((ok) => askPassword!(ok)).finally(() => (pending = null));
      if (await pending) return native(input, init);
    }
    return r;
  };
}
