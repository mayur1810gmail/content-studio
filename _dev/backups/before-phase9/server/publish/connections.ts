import { createHash, randomBytes } from "node:crypto";
import {
  CONNECTION_PLATFORMS,
  type Connection,
  type ConnectionPlatform,
  type ConnectionSettings,
} from "../../shared/types.ts";
import { db, now } from "../db/index.ts";
import { HttpError } from "../lib/http.ts";
import { open, seal } from "../lib/secret.ts";

/**
 * Connected accounts. YouTube and LinkedIn use the official sign-in flow
 * (OAuth) with a redirect back to this computer; Meta (Facebook Page and
 * Instagram) uses a Page access token pasted once. Tokens are encrypted in
 * the database and never sent to the browser.
 */

export const env = (k: string) => process.env[k]?.trim() || "";
/** API base URLs can be pointed at a local fake server for testing. */
export const base = (k: string, fallback: string) => env(k) || fallback;
export const graphVersion = () => env("META_GRAPH_VERSION") || "v25.0";
export const redirectUri = (p: ConnectionPlatform) =>
  `http://127.0.0.1:${env("PORT") || 3001}/api/connect/${p}/callback`;

const DEFAULT_SETTINGS: ConnectionSettings = { autoPublish: false, privacy: "private" };

type Row = {
  id: number;
  platform: ConnectionPlatform;
  name: string | null;
  secret: string;
  settings: string;
  status: "ok" | "error";
  error: string | null;
};
export type Secrets = Record<string, any>;

const row = (p: ConnectionPlatform) =>
  db.prepare("SELECT * FROM connections WHERE platform = ?").get(p) as Row | undefined;

export function settingsOf(p: ConnectionPlatform): ConnectionSettings {
  const r = row(p);
  return { ...DEFAULT_SETTINGS, ...(r ? JSON.parse(r.settings) : {}) };
}

function save(p: ConnectionPlatform, name: string, secrets: Secrets) {
  db.prepare(
    `INSERT INTO connections (platform, name, secret) VALUES (?, ?, ?)
     ON CONFLICT(platform) DO UPDATE SET name = excluded.name, secret = excluded.secret,
       status = 'ok', error = NULL, updated = datetime('now')`,
  ).run(p, name.slice(0, 200), seal(secrets));
}

export function markError(p: ConnectionPlatform, message: string) {
  db.prepare("UPDATE connections SET status = 'error', error = ?, updated = ? WHERE platform = ?").run(
    message.slice(0, 500),
    now(),
    p,
  );
}

export function secretsOf(p: ConnectionPlatform): Secrets {
  const r = row(p);
  if (!r) throw new HttpError(400, `${LABEL[p]} is not connected. Connect it on the Publish page.`);
  return open<Secrets>(r.secret);
}

const LABEL: Record<ConnectionPlatform, string> = {
  youtube: "YouTube",
  meta: "Facebook / Instagram",
  linkedin: "LinkedIn",
};

function readiness(p: ConnectionPlatform): { ready: boolean; hint: string } {
  if (p === "youtube")
    return env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET")
      ? { ready: true, hint: "Sign in with Google to allow uploads to your channel." }
      : { ready: false, hint: "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env (see .env.example)." };
  if (p === "linkedin")
    return env("LINKEDIN_CLIENT_ID") && env("LINKEDIN_CLIENT_SECRET")
      ? { ready: true, hint: "Sign in with LinkedIn to allow posts on your profile." }
      : { ready: false, hint: "Add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET to .env (see .env.example)." };
  return { ready: true, hint: "Paste your Facebook Page ID, Instagram account ID and a Page access token." };
}

export function listConnections(): Connection[] {
  return CONNECTION_PLATFORMS.map((p) => {
    const r = row(p);
    return {
      platform: p,
      connected: !!r,
      name: r?.name ?? null,
      status: r?.status ?? null,
      error: r?.error ?? null,
      settings: settingsOf(p),
      ...readiness(p),
    };
  });
}

export function updateSettings(p: ConnectionPlatform, change: Partial<ConnectionSettings>) {
  if (!row(p)) throw new HttpError(400, `${LABEL[p]} is not connected.`);
  const next = { ...settingsOf(p) };
  if (change.autoPublish !== undefined) next.autoPublish = Boolean(change.autoPublish);
  if (change.privacy !== undefined) {
    if (!["private", "unlisted", "public"].includes(change.privacy))
      throw new HttpError(400, "privacy must be private, unlisted or public.");
    next.privacy = change.privacy;
  }
  db.prepare("UPDATE connections SET settings = ?, updated = ? WHERE platform = ?").run(JSON.stringify(next), now(), p);
  return next;
}

export function disconnect(p: ConnectionPlatform) {
  db.prepare("DELETE FROM connections WHERE platform = ?").run(p);
}

/** JSON request with a readable error. */
export async function call(label: string, url: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(60_000) }).catch((e) => {
    throw new HttpError(502, `${label}: could not reach the service (${e.message}).`);
  });
  const text = await r.text();
  let j: any = null;
  try {
    j = text ? JSON.parse(text) : {};
  } catch {
    j = { raw: text };
  }
  if (!r.ok) {
    const msg =
      j?.error?.message ?? j?.error_description ?? j?.message ?? (typeof j?.error === "string" ? j.error : null);
    throw new HttpError(502, `${label}: ${msg ?? `${r.status} ${r.statusText}`}`);
  }
  return Object.assign(j ?? {}, { _headers: r.headers });
}

// ---- OAuth (YouTube, LinkedIn) ----

const pending = new Map<string, { platform: ConnectionPlatform; verifier: string; at: number }>();
const b64url = (b: Buffer) => b.toString("base64url");

export function startOAuth(p: "youtube" | "linkedin"): string {
  const r = readiness(p);
  if (!r.ready) throw new HttpError(400, r.hint);
  for (const [k, v] of pending) if (Date.now() - v.at > 10 * 60_000) pending.delete(k);
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(32));
  pending.set(state, { platform: p, verifier, at: Date.now() });
  if (p === "youtube") {
    const q = new URLSearchParams({
      client_id: env("GOOGLE_CLIENT_ID"),
      redirect_uri: redirectUri(p),
      response_type: "code",
      scope:
        "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl",
      access_type: "offline",
      prompt: "consent",
      state,
      code_challenge: b64url(createHash("sha256").update(verifier).digest()),
      code_challenge_method: "S256",
    });
    return `${base("GOOGLE_AUTH_BASE", "https://accounts.google.com")}/o/oauth2/v2/auth?${q}`;
  }
  const q = new URLSearchParams({
    response_type: "code",
    client_id: env("LINKEDIN_CLIENT_ID"),
    redirect_uri: redirectUri(p),
    scope: "openid profile w_member_social",
    state,
  });
  return `${base("LINKEDIN_OAUTH_BASE", "https://www.linkedin.com")}/oauth/v2/authorization?${q}`;
}

const form = (data: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(data).toString(),
});

/** Finishes the sign-in: swaps the code for tokens and saves the account. Returns its name. */
export async function finishOAuth(p: "youtube" | "linkedin", code: string, state: string): Promise<string> {
  const s = pending.get(state);
  pending.delete(state);
  if (!s || s.platform !== p) throw new HttpError(400, "This sign-in link expired. Start again from the Publish page.");
  if (!code) throw new HttpError(400, "The sign-in was cancelled.");

  if (p === "youtube") {
    const t = await call(
      "Google sign-in",
      base("GOOGLE_TOKEN_URL", "https://oauth2.googleapis.com/token"),
      form({
        code,
        client_id: env("GOOGLE_CLIENT_ID"),
        client_secret: env("GOOGLE_CLIENT_SECRET"),
        redirect_uri: redirectUri(p),
        grant_type: "authorization_code",
        code_verifier: s.verifier,
      }),
    );
    if (!t.refresh_token)
      throw new HttpError(
        502,
        "Google did not return a refresh token. Remove the app's access in your Google account and try again.",
      );
    const ch = await call(
      "YouTube",
      `${base("YOUTUBE_API_BASE", "https://www.googleapis.com")}/youtube/v3/channels?part=snippet&mine=true`,
      { headers: { Authorization: `Bearer ${t.access_token}` } },
    );
    const channel = ch.items?.[0];
    if (!channel) throw new HttpError(400, "This Google account has no YouTube channel.");
    save(p, channel.snippet?.title ?? "YouTube channel", {
      refresh_token: t.refresh_token,
      access_token: t.access_token,
      expires_at: Date.now() + Number(t.expires_in ?? 3600) * 1000,
      channelId: channel.id,
    });
    return channel.snippet?.title ?? "YouTube channel";
  }

  const t = await call(
    "LinkedIn sign-in",
    `${base("LINKEDIN_OAUTH_BASE", "https://www.linkedin.com")}/oauth/v2/accessToken`,
    form({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(p),
      client_id: env("LINKEDIN_CLIENT_ID"),
      client_secret: env("LINKEDIN_CLIENT_SECRET"),
    }),
  );
  const me = await call("LinkedIn", `${base("LINKEDIN_API_BASE", "https://api.linkedin.com")}/v2/userinfo`, {
    headers: { Authorization: `Bearer ${t.access_token}` },
  });
  if (!me.sub) throw new HttpError(502, "LinkedIn did not say who you are.");
  save(p, me.name ?? "LinkedIn profile", {
    access_token: t.access_token,
    expires_at: Date.now() + Number(t.expires_in ?? 5184000) * 1000,
    sub: me.sub,
  });
  return me.name ?? "LinkedIn profile";
}

/** A valid access token; refreshes YouTube's automatically. */
export async function accessToken(p: "youtube" | "linkedin"): Promise<{ token: string; secrets: Secrets }> {
  const s = secretsOf(p);
  if (s.expires_at > Date.now() + 60_000) return { token: s.access_token, secrets: s };
  if (p === "linkedin") {
    markError(p, "Sign-in expired (LinkedIn asks every 60 days). Reconnect.");
    throw new HttpError(400, "LinkedIn sign-in expired (every 60 days). Reconnect it on the Publish page.");
  }
  const t = await call(
    "Google sign-in",
    base("GOOGLE_TOKEN_URL", "https://oauth2.googleapis.com/token"),
    form({
      client_id: env("GOOGLE_CLIENT_ID"),
      client_secret: env("GOOGLE_CLIENT_SECRET"),
      refresh_token: s.refresh_token,
      grant_type: "refresh_token",
    }),
  ).catch((e) => {
    markError(p, `Sign-in no longer works: ${e.message}. Reconnect.`);
    throw e;
  });
  const next = { ...s, access_token: t.access_token, expires_at: Date.now() + Number(t.expires_in ?? 3600) * 1000 };
  db.prepare("UPDATE connections SET secret = ?, updated = ? WHERE platform = ?").run(seal(next), now(), p);
  return { token: next.access_token, secrets: next };
}

// ---- Meta (pasted Page token) ----

export async function connectMeta(body: { pageId?: unknown; igUserId?: unknown; token?: unknown }): Promise<string> {
  const pageId = String(body.pageId ?? "").trim();
  const igUserId = String(body.igUserId ?? "").trim();
  const token = String(body.token ?? "").trim();
  if (!/^\d+$/.test(pageId)) throw new HttpError(400, "Facebook Page ID must be a number.");
  if (igUserId && !/^\d+$/.test(igUserId)) throw new HttpError(400, "Instagram account ID must be a number.");
  if (token.length < 20) throw new HttpError(400, "Paste the Page access token.");
  const g = `${base("GRAPH_API_BASE", "https://graph.facebook.com")}/${graphVersion()}`;
  const page = await call("Facebook", `${g}/${pageId}?fields=name&access_token=${encodeURIComponent(token)}`);
  let ig = "";
  if (igUserId) {
    const u = await call("Instagram", `${g}/${igUserId}?fields=username&access_token=${encodeURIComponent(token)}`);
    ig = u.username ?? igUserId;
  }
  const name = `${page.name ?? "Facebook Page"}${ig ? ` + @${ig}` : ""}`;
  save("meta", name, { token, pageId, igUserId: igUserId || null });
  return name;
}
