// Test helper (Phase 9+): the app now needs a signed-in session for every API call.
// Imported first by older test files. Wraps global fetch for the local test servers:
// keeps the session cookie per origin, and on "Please sign in" creates the test owner
// account (first run) or signs in, then retries the request once. Local only.
const native = globalThis.fetch;
const jar = new Map(); // origin -> cookie
export const TEST_USER = { username: "tester", password: "correct horse battery staple" };

const originOf = (u) => {
  try {
    return new URL(String(u)).origin;
  } catch {
    return "";
  }
};
const isLocal = (o) => /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o);

function withCookie(init = {}, cookie) {
  const h = new Headers(init.headers ?? {});
  if (cookie && !h.has("cookie")) h.set("cookie", cookie);
  return { ...init, headers: h };
}
function keep(origin, r) {
  const set = r.headers.getSetCookie?.() ?? [];
  for (const c of set) {
    const m = c.match(/^cs_session=([^;]*)/);
    if (m) m[1] ? jar.set(origin, `cs_session=${m[1]}`) : jar.delete(origin);
  }
}
export async function signIn(origin) {
  for (const path of ["signup", "login"]) {
    const r = await native(`${origin}/api/auth/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(TEST_USER),
    });
    keep(origin, r);
    if (r.ok) return true;
  }
  return false;
}
export const cookieFor = (origin) => jar.get(origin);
export const forget = (origin) => jar.delete(origin);

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const origin = originOf(url);
  if (!isLocal(origin) || !new URL(url).pathname.startsWith("/api/")) return native(input, init);
  const body = init?.body;
  let r = await native(input, withCookie(init, jar.get(origin)));
  keep(origin, r);
  if (r.status === 401 && !/\/api\/auth\//.test(url) && !(body && typeof body.getReader === "function")) {
    const j = await r.clone().json().catch(() => null);
    if (j?.code === "auth" && (await signIn(origin))) {
      r = await native(input, withCookie(init, jar.get(origin)));
      keep(origin, r);
    }
  }
  return r;
};
