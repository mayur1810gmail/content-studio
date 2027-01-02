import { logEvent, requireRecent } from "../auth.ts";
import { Router } from "express";
import { CONNECTION_PLATFORMS, type ConnectionPlatform, type PublishStatus } from "../../shared/types.ts";
import { HttpError, idParam, route } from "../lib/http.ts";
import {
  connectMeta,
  disconnect,
  finishOAuth,
  listConnections,
  startOAuth,
  updateSettings,
} from "../publish/connections.ts";
import { publicationsFor, publish, publishingAllowed, queue, setMedia, syncStats } from "../publish/index.ts";

/** Phase 5: connected accounts and publishing. Mounted at /api. */
export const publishing = Router();

const platformParam = (v: unknown): ConnectionPlatform => {
  if (!(CONNECTION_PLATFORMS as readonly unknown[]).includes(v)) throw new HttpError(404, "Unknown platform.");
  return v as ConnectionPlatform;
};

publishing.get(
  "/publish/status",
  route((_req, res) => {
    res.json({ allowed: publishingAllowed(), connections: listConnections() } satisfies PublishStatus);
  }),
);

publishing.get(
  "/publish/queue",
  route((_req, res) => {
    res.json(queue());
  }),
);

publishing.put(
  "/drafts/:id/media",
  route((req, res) => {
    const raw = req.body?.assetId;
    setMedia(idParam(req), raw === null || raw === undefined || raw === "" ? null : Number(raw));
    res.json({ ok: true });
  }),
);

publishing.post(
  "/drafts/:id/publish",
  route((req, res) => {
    res.json({ publicationId: publish(idParam(req), { confirm: req.body?.confirm, privacy: req.body?.privacy }) });
  }),
);

publishing.get(
  "/drafts/:id/publications",
  route((req, res) => {
    res.json(publicationsFor(idParam(req)));
  }),
);

publishing.post(
  "/publish/sync",
  route(async (_req, res) => {
    res.json(await syncStats());
  }),
);

publishing.patch(
  "/connections/:platform",
  route((req, res) => {
    requireRecent(req);
    res.json(updateSettings(platformParam(req.params.platform), req.body ?? {}));
  }),
);

publishing.delete(
  "/connections/:platform",
  route((req, res) => {
    requireRecent(req);
    const p = platformParam(req.params.platform);
    disconnect(p);
    logEvent("account-disconnected", p, req);
    res.json({ ok: true });
  }),
);

publishing.post(
  "/connect/meta",
  route(async (req, res) => {
    requireRecent(req);
    const name = await connectMeta(req.body ?? {});
    logEvent("account-connected", `Facebook / Instagram (${name})`, req);
    res.json({ name });
  }),
);

/** Opens the platform's own sign-in page (the browser is redirected). */
publishing.get(
  "/connect/:platform/start",
  route((req, res) => {
    const p = platformParam(req.params.platform);
    if (p === "meta") throw new HttpError(400, "Facebook / Instagram connect with a pasted token.");
    requireRecent(req);
    res.redirect(startOAuth(p));
  }),
);

/** Same, but returns the sign-in address (so the app can ask for the password first). */
publishing.get(
  "/connect/:platform/url",
  route((req, res) => {
    const p = platformParam(req.params.platform);
    if (p === "meta") throw new HttpError(400, "Facebook / Instagram connect with a pasted token.");
    requireRecent(req);
    logEvent("account-connect-started", p, req);
    res.json({ url: startOAuth(p) });
  }),
);

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title: string, text: string) =>
  `<!doctype html><meta charset="utf-8"><title>${escape(title)}</title>
<body style="font-family:system-ui;background:#0b0c0e;color:#e6e7ea;display:grid;place-items:center;height:100vh;margin:0">
<div style="max-width:420px;text-align:center"><h2>${escape(title)}</h2><p>${escape(text)}</p></div></body>`;

/** The platform sends the browser back here after sign-in. */
publishing.get("/connect/:platform/callback", async (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  try {
    const p = platformParam(req.params.platform);
    if (p === "meta") throw new HttpError(400, "Unknown sign-in.");
    if (req.query.error)
      throw new HttpError(400, `Sign-in cancelled: ${String(req.query.error_description ?? req.query.error)}`);
    const name = await finishOAuth(p, String(req.query.code ?? ""), String(req.query.state ?? ""));
    res.send(page("Connected ✓", `${name} is connected. Close this tab and go back to Content Studio.`));
  } catch (e) {
    res.status(400).send(page("Not connected", (e as Error).message));
  }
});
