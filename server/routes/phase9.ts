import { Router } from "express";
import {
  changePassword,
  disableTotp,
  enableTotp,
  endOtherSessions,
  endSession,
  listSessions,
  lock,
  login,
  logout,
  reauth,
  requireRecent,
  securityLog,
  signup,
  startTotp,
  status,
  logEvent,
} from "../auth.ts";
import {
  applyRestore,
  backupFileName,
  createBackup,
  deleteBackup,
  discardStaged,
  downloadLink,
  listBackups,
  previewStored,
  previewUpload,
  saveBackupSettings,
  useDownloadLink,
} from "../backup.ts";
import {
  analyse,
  clearPast,
  deletePast,
  importCsv,
  importInstagram,
  importYoutube,
  listPast,
  suggestNext,
} from "../growth.ts";
import { HttpError, idParam, route } from "../lib/http.ts";
import { inBackground, securityOverview, setAutostart, systemStatus } from "../system.ts";

/** Phase 9: login, security, backups, background running, growth. Mounted at /api. */
export const phase9 = Router();

// ---- login ----

phase9.get(
  "/auth/status",
  route((req, res) => res.json(status(req))),
);
phase9.post(
  "/auth/signup",
  route((req, res) => {
    signup(req, res, req.body ?? {});
    res.json({ ok: true });
  }),
);
phase9.post(
  "/auth/login",
  route((req, res) => {
    login(req, res, req.body ?? {});
    res.json({ ok: true });
  }),
);
phase9.post(
  "/auth/logout",
  route((req, res) => {
    logout(req, res);
    res.json({ ok: true });
  }),
);
phase9.post(
  "/auth/reauth",
  route((req, res) => {
    reauth(req, res, req.body ?? {});
    res.json({ ok: true });
  }),
);
// Unlocking is the same as confirming the password.
phase9.post(
  "/auth/unlock",
  route((req, res) => {
    reauth(req, res, req.body ?? {});
    res.json({ ok: true });
  }),
);
phase9.post(
  "/auth/lock",
  route((_req, res) => {
    lock(res);
    res.json({ ok: true });
  }),
);
phase9.post(
  "/auth/password",
  route((req, res) => {
    changePassword(req, res, req.body ?? {});
    res.json({ ok: true });
  }),
);
phase9.get(
  "/auth/sessions",
  route((_req, res) => res.json(listSessions(res))),
);
phase9.delete(
  "/auth/sessions/:id",
  route((req, res) => {
    requireRecent(req);
    endSession(req, idParam(req));
    res.json({ ok: true });
  }),
);
phase9.post(
  "/auth/sessions/end-others",
  route((req, res) => {
    requireRecent(req);
    res.json({ ended: endOtherSessions(req, res) });
  }),
);
phase9.post(
  "/auth/2step/start",
  route((_req, res) => res.json(startTotp(res))),
);
phase9.post(
  "/auth/2step/enable",
  route((req, res) => res.json({ recovery: enableTotp(req, res, req.body?.code) })),
);
phase9.post(
  "/auth/2step/disable",
  route((req, res) => {
    disableTotp(req);
    res.json({ ok: true });
  }),
);

// ---- security ----

phase9.get(
  "/security",
  route((_req, res) => res.json(securityOverview())),
);
phase9.get(
  "/security/log",
  route((req, res) => res.json(securityLog(Number(req.query.limit) || 100))),
);

// ---- backups ----

phase9.get(
  "/backups",
  route(async (_req, res) => res.json(await listBackups())),
);
phase9.post(
  "/backups",
  route(async (req, res) => {
    const pw = typeof req.body?.password === "string" ? req.body.password : undefined;
    if (pw !== undefined && pw && pw.length < 8) throw new HttpError(400, "Backup password: at least 8 characters.");
    res.json(await createBackup({ password: pw }));
  }),
);
phase9.put(
  "/backups/settings",
  route((req, res) => {
    requireRecent(req);
    res.json(saveBackupSettings(req.body ?? {}));
  }),
);
phase9.post(
  "/backups/:name/link",
  route((req, res) => {
    requireRecent(req);
    const t = downloadLink(req.params.name);
    logEvent("backup-downloaded", req.params.name, req);
    res.json({ url: `/api/backups/download?t=${t}` });
  }),
);
phase9.get(
  "/backups/download",
  route((req, res) => {
    const p = useDownloadLink(String(req.query.t ?? ""));
    res.download(p, backupFileName(p));
  }),
);
phase9.delete(
  "/backups/:name",
  route(async (req, res) => {
    requireRecent(req);
    await deleteBackup(req.params.name, req);
    res.json({ ok: true });
  }),
);
phase9.post(
  "/backups/:name/preview",
  route(async (req, res) => {
    requireRecent(req);
    res.json(await previewStored(req.params.name, String(req.body?.password ?? "")));
  }),
);
/** Upload a backup file (raw body) to restore. Password in the X-Backup-Password header. */
phase9.post(
  "/restore/upload",
  route(async (req, res) => {
    requireRecent(req);
    const pw = decodeURIComponent(String(req.headers["x-backup-password"] ?? ""));
    res.json(await previewUpload(req, pw));
  }),
);
phase9.post(
  "/restore/:id/apply",
  route(async (req, res) => {
    requireRecent(req);
    if (req.body?.confirm !== "RESTORE") throw new HttpError(400, "Type RESTORE to confirm.");
    res.json(await applyRestore(req.params.id, req));
  }),
);
phase9.delete(
  "/restore/:id",
  route(async (req, res) => {
    await discardStaged(req.params.id);
    res.json({ ok: true });
  }),
);

// ---- system ----

phase9.get(
  "/system",
  route((_req, res) => res.json(systemStatus())),
);
phase9.put(
  "/system/autostart",
  route((req, res) => {
    requireRecent(req);
    const on = setAutostart(req.body?.on === true);
    logEvent("autostart", on ? "Starts with Windows" : "Won't start with Windows", req);
    res.json({ autostart: on });
  }),
);
phase9.post(
  "/system/restart",
  route((req, res) => {
    if (!inBackground())
      throw new HttpError(400, "Running with npm run dev: restart it in its terminal (Ctrl+C, then npm run dev).");
    logEvent("restart", "Restarted from the app", req);
    res.json({ ok: true });
    // The background supervisor restarts the server at once on exit code 75.
    setTimeout(() => process.exit(75), 300);
  }),
);

// ---- growth ----

phase9.get(
  "/growth",
  route((req, res) => res.json(analyse(req.query.platform ? String(req.query.platform) : undefined))),
);
phase9.get(
  "/growth/posts",
  route((req, res) =>
    res.json(
      listPast({
        platform: req.query.platform ? String(req.query.platform) : undefined,
        sort: String(req.query.sort ?? ""),
        limit: Number(req.query.limit) || 500,
      }),
    ),
  ),
);
phase9.post(
  "/growth/import/csv",
  route((req, res) => res.json(importCsv(req.body?.platform, req.body?.text))),
);
phase9.post(
  "/growth/import/:platform",
  route(async (req, res) => {
    const limit = Number(req.body?.limit) || 300;
    if (req.params.platform === "youtube") return res.json(await importYoutube(limit));
    if (req.params.platform === "instagram")
      return res.json(await importInstagram(limit, req.body?.insights !== false));
    throw new HttpError(400, "Import from YouTube or Instagram (others: use a CSV).");
  }),
);
phase9.delete(
  "/growth/posts/:id",
  route((req, res) => {
    deletePast(idParam(req));
    res.json({ ok: true });
  }),
);
phase9.delete(
  "/growth/platform/:platform",
  route((req, res) => res.json({ deleted: clearPast(req.params.platform) })),
);
phase9.post(
  "/growth/next",
  route((req, res) =>
    res.json(
      suggestNext(req.body?.platform ? String(req.body.platform) : undefined, req.body?.count, req.body?.provider),
    ),
  ),
);
