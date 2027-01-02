import { Router } from "express";
import { clearChat, doActions, listChat, sendChat, skipAction } from "../assistant.ts";
import { createCharacter, deleteCharacter, getCharacter, listCast, updateCharacter } from "../cast.ts";
import { flowData } from "../flow.ts";
import { HttpError, idParam, route } from "../lib/http.ts";
import {
  createPost,
  deletePost,
  generateSlideImage,
  getPost,
  listPosts,
  makeDrafts,
  renderSlides,
  reworkPost,
  slidePrompt,
  updatePost,
  updateSlide,
} from "../posts.ts";
import { TARGETS, createRepurpose, cutClips, deleteRepurpose, getRepurpose, listRepurposes } from "../repurpose.ts";
import {
  STEP_TYPES,
  TEMPLATES,
  deleteWorkflow,
  getWorkflow,
  getWorkflowRun,
  listRuns,
  listWorkflows,
  saveWorkflow,
  startWorkflow,
} from "../workflows.ts";

/** Phase 7: cast, post maker, repurpose + clip cutter, workflows, assistant, flow. Mounted at /api. */
export const phase7 = Router();

const nParam = (p: string | undefined, what = "Slide") => {
  const n = Number(p);
  if (!Number.isInteger(n) || n < 0) throw new HttpError(404, `${what} not found.`);
  return n;
};

// ---- Cast (consistent characters and products) ----

phase7.get(
  "/cast",
  route((_req, res) => res.json(listCast())),
);
phase7.post(
  "/cast",
  route((req, res) => res.json(createCharacter(req.body))),
);
phase7.get(
  "/cast/:id",
  route((req, res) => res.json(getCharacter(idParam(req)))),
);
phase7.put(
  "/cast/:id",
  route((req, res) => res.json(updateCharacter(idParam(req), req.body))),
);
phase7.delete(
  "/cast/:id",
  route((req, res) => {
    deleteCharacter(idParam(req));
    res.json({ ok: true });
  }),
);

// ---- Social post maker ----

phase7.get(
  "/posts",
  route((_req, res) => res.json(listPosts())),
);
phase7.post(
  "/posts",
  route((req, res) => res.json(createPost(req.body))),
);
phase7.get(
  "/posts/:id",
  route((req, res) => res.json(getPost(idParam(req)))),
);
phase7.patch(
  "/posts/:id",
  route((req, res) => {
    updatePost(idParam(req), req.body);
    res.json(getPost(idParam(req)));
  }),
);
phase7.delete(
  "/posts/:id",
  route((req, res) => {
    deletePost(idParam(req));
    res.json({ ok: true });
  }),
);
phase7.post(
  "/posts/:id/rework",
  route((req, res) => {
    reworkPost(idParam(req), String(req.body?.note ?? ""));
    res.json(getPost(idParam(req)));
  }),
);
phase7.patch(
  "/posts/:id/slides/:n",
  route((req, res) => {
    updateSlide(idParam(req), nParam(req.params.n), req.body);
    res.json(getPost(idParam(req)));
  }),
);
phase7.get(
  "/posts/:id/slides/:n/prompt",
  route((req, res) => {
    const p = getPost(idParam(req));
    const n = nParam(req.params.n);
    if (n >= p.slides.length) throw new HttpError(404, "Slide not found.");
    res.json({ prompt: slidePrompt(p, n, typeof req.query.tool === "string" ? req.query.tool : undefined) });
  }),
);
/** Paid: make the slide's background picture in the app (locked unless ALLOW_PAID_MEDIA=yes; needs confirmPaid). */
phase7.post(
  "/posts/:id/slides/:n/image",
  route(async (req, res) => {
    await generateSlideImage(idParam(req), nParam(req.params.n), req.body);
    res.json(getPost(idParam(req)));
  }),
);
/** Free: draws the text on every slide with ffmpeg. */
phase7.post(
  "/posts/:id/render",
  route(async (req, res) => {
    await renderSlides(idParam(req));
    res.json(getPost(idParam(req)));
  }),
);
phase7.post(
  "/posts/:id/drafts",
  route((req, res) => {
    res.json(makeDrafts(idParam(req)));
  }),
);

// ---- Reuse and repurpose ----

phase7.get(
  "/repurpose",
  route((_req, res) => res.json({ targets: TARGETS, list: listRepurposes() })),
);
phase7.post(
  "/repurpose",
  route((req, res) => res.json(createRepurpose(req.body, req.body?.provider))),
);
phase7.get(
  "/repurpose/:id",
  route((req, res) => res.json(getRepurpose(idParam(req)))),
);
phase7.delete(
  "/repurpose/:id",
  route((req, res) => {
    deleteRepurpose(idParam(req));
    res.json({ ok: true });
  }),
);
/** Free: cut parts of a library video into new clips (ffmpeg). */
phase7.post(
  "/clips/cut",
  route(async (req, res) => res.json(await cutClips(req.body))),
);

// ---- Workflows ----

phase7.get(
  "/workflows",
  route((_req, res) =>
    res.json({ workflows: listWorkflows(), steps: STEP_TYPES, templates: TEMPLATES, runs: listRuns() }),
  ),
);
phase7.post(
  "/workflows",
  route((req, res) => res.json(saveWorkflow(req.body))),
);
phase7.get(
  "/workflows/:id",
  route((req, res) => res.json({ workflow: getWorkflow(idParam(req)), runs: listRuns(idParam(req)) })),
);
phase7.put(
  "/workflows/:id",
  route((req, res) => res.json(saveWorkflow(req.body, idParam(req)))),
);
phase7.delete(
  "/workflows/:id",
  route((req, res) => {
    deleteWorkflow(idParam(req));
    res.json({ ok: true });
  }),
);
phase7.post(
  "/workflows/:id/run",
  route((req, res) => {
    const runId = startWorkflow(idParam(req), "manual");
    res.json(getWorkflowRun(runId));
  }),
);
phase7.get(
  "/workflow-runs/:id",
  route((req, res) => res.json(getWorkflowRun(idParam(req)))),
);

// ---- Assistant ----

phase7.get(
  "/chat",
  route((_req, res) => res.json(listChat())),
);
phase7.post(
  "/chat",
  route((req, res) => res.json(sendChat(req.body?.text, req.body?.provider))),
);
phase7.delete(
  "/chat",
  route((_req, res) => {
    clearChat();
    res.json({ ok: true });
  }),
);
/** Runs the proposed action at ?index, or all of them. */
phase7.post(
  "/chat/:id/actions",
  route(async (req, res) => {
    const index =
      req.body?.index === undefined || req.body.index === null ? undefined : nParam(String(req.body.index), "Action");
    res.json(await doActions(idParam(req), index));
  }),
);
phase7.post(
  "/chat/:id/skip",
  route((req, res) => res.json(skipAction(idParam(req), nParam(String(req.body?.index), "Action")))),
);

// ---- Flow ----

phase7.get(
  "/flow",
  route((_req, res) => res.json(flowData())),
);
