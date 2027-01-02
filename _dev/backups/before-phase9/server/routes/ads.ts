import { Router } from "express";
import { DEFAULT_TOOLS, TOOLS, cleanTools, type ToolChoice } from "../../shared/tools.ts";
import { adClips, generateSceneImage, startSceneClip } from "../adMedia.ts";
import {
  approveScript,
  createAd,
  deleteAd,
  getAd,
  listAds,
  promptPack,
  reworkScene,
  reworkScript,
  syncVideo,
  updateAd,
  updateScene,
} from "../ads.ts";
import { HttpError, idParam, route } from "../lib/http.ts";
import { providerList } from "../providers/index.ts";
import { getSetting, setSetting } from "../settings.ts";

/** Phase 6: the ad video maker and the tool picker. Mounted at /api. */
export const ads = Router();

const sceneParam = (p: string | undefined) => {
  const n = Number(p);
  if (!Number.isInteger(n) || n < 0) throw new HttpError(404, "Scene not found.");
  return n;
};

// ---- Tools ("My tools") ----

ads.get(
  "/tools",
  route((_req, res) => {
    res.json({
      tools: TOOLS,
      defaults: cleanTools(getSetting<Partial<ToolChoice>>("tools", DEFAULT_TOOLS)),
      aiProvider: getSetting<string>("aiProvider", ""),
      providers: providerList(),
    });
  }),
);

/** Save default tools and/or the app-wide AI engine ("" = follow .env). */
ads.put(
  "/tools",
  route((req, res) => {
    const b = req.body ?? {};
    if (b.defaults) setSetting("tools", cleanTools(b.defaults));
    if (typeof b.aiProvider === "string") {
      const ok = b.aiProvider === "" || providerList().some((p) => p.name === b.aiProvider);
      if (!ok) throw new HttpError(400, "Unknown AI engine.");
      setSetting("aiProvider", b.aiProvider);
    }
    res.json({ ok: true });
  }),
);

// ---- Ads ----

ads.get(
  "/ads",
  route((_req, res) => res.json(listAds())),
);

ads.post(
  "/ads",
  route((req, res) => {
    const body = { ...req.body, tools: req.body?.tools ?? getSetting("tools", DEFAULT_TOOLS) };
    res.json(createAd(body));
  }),
);

ads.get(
  "/ads/:id",
  route((req, res) => res.json(getAd(idParam(req)))),
);

ads.patch(
  "/ads/:id",
  route((req, res) => {
    updateAd(idParam(req), req.body);
    res.json(getAd(idParam(req)));
  }),
);

ads.delete(
  "/ads/:id",
  route((req, res) => {
    deleteAd(idParam(req));
    res.json({ ok: true });
  }),
);

ads.post(
  "/ads/:id/script/approve",
  route((req, res) => {
    approveScript(idParam(req), req.body);
    res.json(getAd(idParam(req)));
  }),
);

ads.post(
  "/ads/:id/script/rework",
  route((req, res) => {
    reworkScript(idParam(req), String(req.body?.note ?? ""));
    res.json(getAd(idParam(req)));
  }),
);

ads.patch(
  "/ads/:id/scenes/:n",
  route((req, res) => {
    updateScene(idParam(req), sceneParam(req.params.n), req.body);
    res.json(getAd(idParam(req)));
  }),
);

ads.post(
  "/ads/:id/scenes/:n/rework",
  route((req, res) => {
    reworkScene(idParam(req), sceneParam(req.params.n), String(req.body?.note ?? ""));
    res.json(getAd(idParam(req)));
  }),
);

/** Paid: generate the scene image in the app (locked unless ALLOW_PAID_MEDIA=yes; needs confirmPaid). */
ads.post(
  "/ads/:id/scenes/:n/image",
  route(async (req, res) => {
    res.json(await generateSceneImage(idParam(req), sceneParam(req.params.n), req.body));
  }),
);

/** Paid: animate the scene image with Kling (locked; needs confirmPaid). */
ads.post(
  "/ads/:id/scenes/:n/clip",
  route(async (req, res) => {
    res.json(await startSceneClip(idParam(req), sceneParam(req.params.n), req.body));
  }),
);

ads.get(
  "/ads/:id/clips",
  route((req, res) => res.json(adClips(idParam(req)))),
);

/** Builds or refreshes the video script behind the ad (then voice-over and render use /scripts/:id/...). */
ads.post(
  "/ads/:id/video",
  route((req, res) => {
    res.json({ scriptId: syncVideo(idParam(req), req.body ?? {}) });
  }),
);

ads.get(
  "/ads/:id/pack.:ext",
  route((req, res) => {
    const ext = req.params.ext === "json" ? "json" : req.params.ext === "md" ? "md" : null;
    if (!ext) throw new HttpError(404, "Use pack.md or pack.json.");
    const ad = getAd(idParam(req));
    res.setHeader("Content-Type", ext === "json" ? "application/json; charset=utf-8" : "text/markdown; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="ad-${ad.id}-prompts.${ext}"`);
    res.send(promptPack(ad, ext));
  }),
);
