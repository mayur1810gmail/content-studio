import type { FlowData, FlowItem, FlowNode } from "../shared/types.ts";
import { addDays } from "./analytics.ts";
import { todayLocal } from "./context.ts";
import { db } from "./db/index.ts";

/**
 * Phase 7: the Flow page. One picture of everything moving through the app
 * (ideas → team → drafts → approved → scheduled → published, the makers,
 * and automations), with what needs you and what failed.
 */

const n = (sql: string, ...args: (string | number)[]) => (db.prepare(sql).get(...args) as { n: number }).n;
const node = (id: string, label: string, page: string, count: number, needsYou = 0, failed = 0): FlowNode => ({
  id,
  label,
  page,
  count,
  needsYou,
  failed,
});

const TASK_LABEL: Record<string, string> = {
  review: "Weekly review",
  pitch: "Brand pitch",
  "ad-script": "Ad script",
  "ad-plan": "Ad scenes",
  "ad-scene": "Ad scene rework",
  "post-plan": "Post plan",
  repurpose: "Repurpose",
  chat: "Assistant reply",
  drafts: "Drafts",
};
const TASK_PAGE: Record<string, string> = {
  review: "review",
  pitch: "brands",
  "ad-script": "ad-maker",
  "ad-plan": "ad-maker",
  "ad-scene": "ad-maker",
  "post-plan": "post-maker",
  repurpose: "repurpose",
  chat: "assistant",
  drafts: "studio",
};

export function flowData(): FlowData {
  const today = todayLocal();
  const weekAgo = addDays(today, -7);
  const lanes: FlowData["lanes"] = [
    {
      title: "Ideas to posts",
      nodes: [
        node("ideas", "Ideas", "ideas", n("SELECT COUNT(*) AS n FROM ideas WHERE status IN ('new','scored')")),
        node(
          "team",
          "Agent team",
          "studio",
          n("SELECT COUNT(*) AS n FROM runs WHERE status IN ('running','waiting')"),
          n("SELECT COUNT(*) AS n FROM runs WHERE status = 'waiting'"),
          n("SELECT COUNT(*) AS n FROM runs WHERE status = 'failed' AND created >= ?", weekAgo),
        ),
        node(
          "drafts",
          "Drafts to review",
          "studio",
          n("SELECT COUNT(*) AS n FROM drafts WHERE status = 'draft'"),
          n("SELECT COUNT(*) AS n FROM drafts WHERE status = 'draft'"),
        ),
        node("approved", "Approved", "publish", n("SELECT COUNT(*) AS n FROM drafts WHERE status = 'approved'")),
        node(
          "scheduled",
          "Scheduled",
          "calendar",
          n(
            "SELECT COUNT(*) AS n FROM schedule s JOIN drafts d ON d.id = s.draftId WHERE s.date >= ? AND d.status != 'posted'",
            today,
          ),
          n(
            "SELECT COUNT(*) AS n FROM schedule s JOIN drafts d ON d.id = s.draftId WHERE s.date >= ? AND d.status = 'draft'",
            today,
          ),
        ),
        node(
          "published",
          "Posted (30 days)",
          "analytics",
          n(
            "SELECT COUNT(*) AS n FROM drafts WHERE status = 'posted' AND date(COALESCE(posted, updated), 'localtime') >= ?",
            addDays(today, -29),
          ),
        ),
      ],
    },
    {
      title: "Makers",
      nodes: [
        node(
          "ads",
          "Ads",
          "ad-maker",
          n("SELECT COUNT(*) AS n FROM ad_projects"),
          waiting("ad-script", "ad-plan", "ad-scene"),
          failedTasks("ad-script", "ad-plan", "ad-scene"),
        ),
        node(
          "posts",
          "Social posts",
          "post-maker",
          n("SELECT COUNT(*) AS n FROM post_projects"),
          waiting("post-plan"),
          failedTasks("post-plan"),
        ),
        node(
          "repurpose",
          "Repurposed",
          "repurpose",
          n("SELECT COUNT(*) AS n FROM repurposes"),
          waiting("repurpose"),
          failedTasks("repurpose"),
        ),
        node(
          "renders",
          "Video renders",
          "videos",
          n("SELECT COUNT(*) AS n FROM renders WHERE status = 'done'"),
          0,
          n("SELECT COUNT(*) AS n FROM renders WHERE status = 'failed' AND created >= ?", weekAgo),
        ),
        node("cast", "Cast", "cast", n("SELECT COUNT(*) AS n FROM characters")),
      ],
    },
    {
      title: "Automation",
      nodes: [
        node("workflows", "Workflows on", "workflows", n("SELECT COUNT(*) AS n FROM workflows WHERE enabled = 1")),
        node(
          "wf-runs",
          "Workflow runs",
          "workflows",
          n("SELECT COUNT(*) AS n FROM workflow_runs WHERE status IN ('queued','running','waiting')"),
          n(
            "SELECT COUNT(*) AS n FROM workflow_runs r JOIN ai_tasks t ON t.id = r.waitId WHERE r.status = 'waiting' AND r.waitKind = 'task' AND t.status = 'waiting'",
          ),
          n("SELECT COUNT(*) AS n FROM workflow_runs WHERE status = 'failed' AND created >= ?", weekAgo),
        ),
        node(
          "tasks",
          "AI replies to paste",
          "today",
          n("SELECT COUNT(*) AS n FROM ai_tasks WHERE status = 'waiting'"),
          n("SELECT COUNT(*) AS n FROM ai_tasks WHERE status = 'waiting'"),
          n("SELECT COUNT(*) AS n FROM ai_tasks WHERE status = 'failed' AND created >= ?", weekAgo),
        ),
      ],
    },
  ];
  return { lanes, items: attention(weekAgo) };
}

const list = (kinds: string[]) => kinds.map(() => "?").join(",");
function waiting(...kinds: string[]) {
  return n(`SELECT COUNT(*) AS n FROM ai_tasks WHERE status = 'waiting' AND kind IN (${list(kinds)})`, ...kinds);
}
function failedTasks(...kinds: string[]) {
  return n(
    `SELECT COUNT(*) AS n FROM ai_tasks WHERE status = 'failed' AND error != 'Replaced by a newer step.' AND kind IN (${list(kinds)})`,
    ...kinds,
  );
}

/** Things that need you, failed, or are working: newest first. */
function attention(since: string): FlowItem[] {
  const items: FlowItem[] = [];
  const tasks = db
    .prepare(
      "SELECT id, kind, refId, status, error, created FROM ai_tasks WHERE (status IN ('waiting','running','queued') OR (status = 'failed' AND created >= ? AND COALESCE(error,'') != 'Replaced by a newer step.')) ORDER BY id DESC LIMIT 20",
    )
    .all(since) as { id: number; kind: string; refId: number; status: string; error: string | null; created: string }[];
  for (const t of tasks)
    items.push({
      kind: "task",
      id: t.id,
      title: `${TASK_LABEL[t.kind] ?? t.kind} #${t.refId}${t.status === "failed" && t.error ? `: ${t.error.slice(0, 80)}` : t.status === "waiting" ? ": paste the AI reply" : ""}`,
      stage: t.kind,
      state: t.status === "waiting" ? "you" : t.status === "failed" ? "failed" : "working",
      page: t.status === "waiting" && t.kind !== "chat" ? "today" : (TASK_PAGE[t.kind] ?? "today"),
      updated: t.created,
    });
  const runs = db
    .prepare(
      "SELECT r.id, r.status, r.error, r.created, i.text FROM runs r JOIN ideas i ON i.id = r.ideaId WHERE r.status IN ('running','waiting') OR (r.status = 'failed' AND r.created >= ?) ORDER BY r.id DESC LIMIT 10",
    )
    .all(since) as { id: number; status: string; error: string | null; created: string; text: string }[];
  for (const r of runs)
    items.push({
      kind: "agent-run",
      id: r.id,
      title: `Agent team: ${r.text.slice(0, 60)}${r.status === "failed" && r.error ? ` (${r.error.slice(0, 60)})` : ""}`,
      stage: r.status,
      state: r.status === "waiting" ? "you" : r.status === "failed" ? "failed" : "working",
      page: "studio",
      updated: r.created,
    });
  const wf = db
    .prepare(
      "SELECT r.id, r.status, r.error, r.created, w.name FROM workflow_runs r JOIN workflows w ON w.id = r.workflowId WHERE r.status IN ('queued','running','waiting') OR (r.status = 'failed' AND r.created >= ?) ORDER BY r.id DESC LIMIT 10",
    )
    .all(since) as { id: number; status: string; error: string | null; created: string; name: string }[];
  for (const r of wf)
    items.push({
      kind: "workflow-run",
      id: r.id,
      title: `Workflow: ${r.name}${r.error ? ` (${r.error.slice(0, 60)})` : ""}`,
      stage: r.status,
      state: r.status === "failed" ? "failed" : "working",
      page: "workflows",
      updated: r.created,
    });
  const renders = db
    .prepare(
      "SELECT r.id, r.status, r.error, r.created, s.title FROM renders r JOIN scripts s ON s.id = r.scriptId WHERE r.status IN ('queued','running') OR (r.status = 'failed' AND r.created >= ?) ORDER BY r.id DESC LIMIT 5",
    )
    .all(since) as { id: number; status: string; error: string | null; created: string; title: string }[];
  for (const r of renders)
    items.push({
      kind: "render",
      id: r.id,
      title: `Video: ${r.title}${r.error ? ` (${r.error.slice(0, 60)})` : ""}`,
      stage: r.status,
      state: r.status === "failed" ? "failed" : "working",
      page: "videos",
      updated: r.created,
    });
  const drafts = n("SELECT COUNT(*) AS n FROM drafts WHERE status = 'draft'");
  if (drafts)
    items.push({
      kind: "drafts",
      id: 0,
      title: `${drafts} draft(s) to review and approve`,
      stage: "draft",
      state: "you",
      page: "studio",
      updated: null,
    });
  const order = { failed: 0, you: 1, working: 2, ok: 3 };
  return items
    .sort((a, b) => order[a.state] - order[b.state] || (b.updated ?? "").localeCompare(a.updated ?? ""))
    .slice(0, 40);
}
