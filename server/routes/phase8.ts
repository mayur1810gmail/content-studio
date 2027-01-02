import { Router, type Request } from "express";
import { logEvent, requireRecent } from "../auth.ts";
import { idParam, route } from "../lib/http.ts";
import {
  canSendVia,
  commentToBrand,
  deleteComment,
  importComments,
  inboxCounts,
  listComments,
  sendReply,
  suggestReplies,
  syncComments,
  updateComment,
} from "../inbox.ts";
import { claimPairing, laptopOnly, phoneStatus, removeDevice, startPairing } from "../lan.ts";
import { clearRead, listNotifications, markRead, notify, unreadCount } from "../notifications.ts";
import {
  completeTask,
  deleteBill,
  deleteExpense,
  deleteHabit,
  deleteNote,
  deleteTask,
  listBills,
  listExpenses,
  listHabits,
  listNotes,
  listTasks,
  logHabit,
  myDay,
  payBill,
  saveBill,
  saveExpense,
  saveHabit,
  saveNote,
  saveTask,
} from "../personal.ts";
import { pushAllowed, removeSubscription, saveSubscription } from "../push.ts";
import { publishingAllowed } from "../publish/index.ts";
import {
  NICHES,
  addStarterSources,
  competitors,
  createTrendBrief,
  deleteSource,
  fetchAll,
  fetchSource,
  listBriefs,
  listSources,
  listTrends,
  saveSource,
  saveTrendSettings,
  trendSettings,
  updateTrend,
} from "../trends.ts";
import {
  createHookTest,
  deleteHookTest,
  deleteVoice,
  getHookTest,
  getVoice,
  learnPrompt,
  learnVoice,
  listHookTests,
  listVoices,
  saveVoice,
  suggestWinner,
  updateHookTest,
} from "../voices.ts";

/** Phase 8: inbox, trends, voices + hook lab, personal, notifications, phone. Mounted at /api. */
export const phase8 = Router();
const q = (req: Request, k: string) => (typeof req.query[k] === "string" ? (req.query[k] as string) : undefined);

// ---- Comments inbox ----

phase8.get(
  "/inbox",
  route((req, res) =>
    res.json({
      comments: listComments({ status: q(req, "status"), platform: q(req, "platform"), flag: q(req, "flag") }),
      counts: inboxCounts(),
      sending: publishingAllowed(),
    }),
  ),
);
phase8.post(
  "/inbox/import",
  route((req, res) => res.json(importComments(req.body))),
);
phase8.post(
  "/inbox/sync",
  route(async (_req, res) => res.json(await syncComments())),
);
phase8.post(
  "/inbox/suggest",
  route((req, res) => res.json(suggestReplies(req.body, req.body?.provider))),
);
phase8.patch(
  "/inbox/:id",
  route((req, res) => res.json(updateComment(idParam(req), req.body ?? {}))),
);
phase8.post(
  "/inbox/:id/send",
  route(async (req, res) => res.json(await sendReply(idParam(req), req.body?.confirm === true))),
);
phase8.post(
  "/inbox/:id/brand",
  route((req, res) => res.json(commentToBrand(idParam(req), req.body))),
);
phase8.delete(
  "/inbox/:id",
  route((req, res) => {
    deleteComment(idParam(req));
    res.json({ ok: true });
  }),
);
phase8.get(
  "/inbox/can-send/:platform",
  route((req, res) => res.json({ api: canSendVia(String(req.params.platform)), allowed: publishingAllowed() })),
);

// ---- Trends ----

phase8.get(
  "/trends",
  route((req, res) =>
    res.json({
      trends: listTrends({
        status: q(req, "status"),
        niche: q(req, "niche"),
        sourceId: q(req, "source"),
        mine: q(req, "mine"),
      }),
      sources: listSources(),
      briefs: listBriefs(),
      settings: trendSettings(),
      niches: Object.keys(NICHES),
    }),
  ),
);
phase8.get(
  "/trends/competitors",
  route((_req, res) => res.json(competitors())),
);
phase8.post(
  "/trends/sources",
  route((req, res) => res.json(saveSource(null, req.body ?? {}))),
);
phase8.post(
  "/trends/sources/starter",
  route((_req, res) => res.json(addStarterSources())),
);
phase8.put(
  "/trends/sources/:id",
  route((req, res) => res.json(saveSource(idParam(req), req.body ?? {}))),
);
phase8.delete(
  "/trends/sources/:id",
  route((req, res) => {
    deleteSource(idParam(req));
    res.json({ ok: true });
  }),
);
phase8.post(
  "/trends/sources/:id/fetch",
  route(async (req, res) => res.json(await fetchSource(idParam(req)))),
);
phase8.post(
  "/trends/fetch",
  route(async (_req, res) => res.json(await fetchAll())),
);
phase8.patch(
  "/trends/:id",
  route((req, res) => res.json(updateTrend(idParam(req), req.body ?? {}))),
);
phase8.post(
  "/trends/brief",
  route((req, res) => res.json(createTrendBrief(req.body?.provider))),
);
phase8.put(
  "/trends/settings",
  route((req, res) => res.json(saveTrendSettings({ enabled: req.body?.enabled, time: req.body?.time }))),
);

// ---- Voices + hook lab ----

phase8.get(
  "/voices",
  route((_req, res) => res.json(listVoices())),
);
phase8.post(
  "/voices",
  route((req, res) => res.json(saveVoice(null, req.body ?? {}))),
);
phase8.put(
  "/voices/:id",
  route((req, res) => res.json(saveVoice(idParam(req), req.body ?? {}))),
);
phase8.delete(
  "/voices/:id",
  route((req, res) => {
    deleteVoice(idParam(req));
    res.json({ ok: true });
  }),
);
phase8.get(
  "/voices/:id/learn-prompt",
  route((req, res) => {
    getVoice(idParam(req));
    res.json({ prompt: learnPrompt(idParam(req)) });
  }),
);
phase8.post(
  "/voices/:id/learn",
  route((req, res) => res.json(learnVoice(idParam(req), req.body?.provider))),
);

phase8.get(
  "/hooks",
  route((_req, res) => res.json(listHookTests().map((t) => ({ ...t, suggested: suggestWinner(t) })))),
);
phase8.post(
  "/hooks",
  route((req, res) => res.json(createHookTest(req.body ?? {}, req.body?.provider))),
);
phase8.get(
  "/hooks/:id",
  route((req, res) => {
    const t = getHookTest(idParam(req));
    res.json({ ...t, suggested: suggestWinner(t) });
  }),
);
phase8.put(
  "/hooks/:id",
  route((req, res) => res.json(updateHookTest(idParam(req), req.body ?? {}))),
);
phase8.delete(
  "/hooks/:id",
  route((req, res) => {
    deleteHookTest(idParam(req));
    res.json({ ok: true });
  }),
);

// ---- Personal ----

phase8.get(
  "/personal/day",
  route((_req, res) => res.json(myDay())),
);
phase8.get(
  "/personal/tasks",
  route((req, res) => res.json(listTasks(q(req, "view")))),
);
phase8.post(
  "/personal/tasks",
  route((req, res) => res.json(saveTask(null, req.body ?? {}))),
);
phase8.put(
  "/personal/tasks/:id",
  route((req, res) => res.json(saveTask(idParam(req), req.body ?? {}))),
);
phase8.post(
  "/personal/tasks/:id/done",
  route((req, res) => res.json(completeTask(idParam(req), req.body?.done !== false))),
);
phase8.delete(
  "/personal/tasks/:id",
  route((req, res) => {
    deleteTask(idParam(req));
    res.json({ ok: true });
  }),
);
phase8.get(
  "/personal/habits",
  route((req, res) => res.json(listHabits(q(req, "all") === "1"))),
);
phase8.post(
  "/personal/habits",
  route((req, res) => res.json(saveHabit(null, req.body ?? {}))),
);
phase8.put(
  "/personal/habits/:id",
  route((req, res) => res.json(saveHabit(idParam(req), req.body ?? {}))),
);
phase8.post(
  "/personal/habits/:id/log",
  route((req, res) => res.json(logHabit(idParam(req), req.body ?? {}))),
);
phase8.delete(
  "/personal/habits/:id",
  route((req, res) => {
    deleteHabit(idParam(req));
    res.json({ ok: true });
  }),
);
phase8.get(
  "/personal/notes",
  route((req, res) => res.json(listNotes(q(req, "q") ?? ""))),
);
phase8.post(
  "/personal/notes",
  route((req, res) => res.json(saveNote(null, req.body ?? {}))),
);
phase8.put(
  "/personal/notes/:id",
  route((req, res) => res.json(saveNote(idParam(req), req.body ?? {}))),
);
phase8.delete(
  "/personal/notes/:id",
  route((req, res) => {
    deleteNote(idParam(req));
    res.json({ ok: true });
  }),
);
phase8.get(
  "/personal/bills",
  route((_req, res) => res.json(listBills())),
);
phase8.post(
  "/personal/bills",
  route((req, res) => res.json(saveBill(null, req.body ?? {}))),
);
phase8.put(
  "/personal/bills/:id",
  route((req, res) => res.json(saveBill(idParam(req), req.body ?? {}))),
);
phase8.post(
  "/personal/bills/:id/pay",
  route((req, res) => res.json(payBill(idParam(req), req.body?.paid !== false))),
);
phase8.delete(
  "/personal/bills/:id",
  route((req, res) => {
    deleteBill(idParam(req));
    res.json({ ok: true });
  }),
);
phase8.get(
  "/personal/money",
  route((req, res) => res.json(listExpenses(q(req, "month")))),
);
phase8.post(
  "/personal/money",
  route((req, res) => res.json(saveExpense(null, req.body ?? {}))),
);
phase8.put(
  "/personal/money/:id",
  route((req, res) => res.json(saveExpense(idParam(req), req.body ?? {}))),
);
phase8.delete(
  "/personal/money/:id",
  route((req, res) => {
    deleteExpense(idParam(req));
    res.json({ ok: true });
  }),
);

// ---- Notifications ----

phase8.get(
  "/notifications",
  route((_req, res) => res.json({ items: listNotifications(), unread: unreadCount() })),
);
phase8.post(
  "/notifications/read",
  route((req, res) => {
    markRead(req.body?.id ? Number(req.body.id) : "all");
    res.json({ unread: unreadCount() });
  }),
);
phase8.delete(
  "/notifications/read",
  route((_req, res) => {
    clearRead();
    res.json({ ok: true });
  }),
);

// ---- Phone: pairing, devices, push ----

phase8.get(
  "/phone",
  route((req, res) => res.json(phoneStatus(req.socket.localPort ?? 3001))),
);
phase8.post(
  "/phone/pair",
  route((req, res) => {
    laptopOnly(req);
    requireRecent(req);
    res.json(startPairing());
  }),
);
phase8.post(
  "/phone/claim",
  route((req, res) => res.json(claimPairing(req, res, req.body))),
);
phase8.delete(
  "/phone/devices/:id",
  route((req, res) => {
    laptopOnly(req);
    requireRecent(req);
    removeDevice(idParam(req));
    logEvent("device-removed", `Device ${req.params.id}`, req);
    res.json({ ok: true });
  }),
);
phase8.post(
  "/phone/push/subscribe",
  route((req, res) => {
    saveSubscription(req.body);
    res.json({ ok: true, allowed: pushAllowed() });
  }),
);
phase8.post(
  "/phone/push/unsubscribe",
  route((req, res) => {
    removeSubscription(req.body?.endpoint);
    res.json({ ok: true });
  }),
);
phase8.post(
  "/phone/push/test",
  route((_req, res) => {
    // notify() also pushes to phones when ALLOW_PUSH=yes.
    notify({ kind: "test", title: "Test notification", body: "Notifications work.", link: "#personal" });
    res.json({ ok: true, push: pushAllowed() });
  }),
);
