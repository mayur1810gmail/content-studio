import { BRAND_STAGES, GOAL_METRICS } from "../../shared/types.ts";
import { recordFollowers } from "../analytics.ts";
import { HttpError } from "../lib/http.ts";
import { crud } from "../lib/crud.ts";

export const channels = crud({
  table: "channels",
  fields: {
    name: "text",
    platform: "text",
    handle: "text",
    niche: "text",
    link: "text",
    followers: "number",
    status: "text",
  },
  required: ["name"],
  orderBy: "id DESC",
  // Every follower change is also kept as history (follower growth in Analytics).
  after: (id, row) => {
    if (typeof row.followers === "number") recordFollowers(id, row.followers);
  },
});

export const brands = crud({
  table: "brands",
  fields: {
    name: "text",
    contact: "text",
    email: "text",
    website: "text",
    category: "text",
    stage: "text",
    value: "number",
    followUp: "date",
    lastContact: "date",
    notes: "text",
  },
  required: ["name"],
  orderBy: "COALESCE(followUp, '9999') ASC, id DESC",
  check: (row) => {
    if (row.stage != null && !(BRAND_STAGES as readonly unknown[]).includes(row.stage))
      throw new HttpError(400, `stage must be one of: ${BRAND_STAGES.join(", ")}.`);
    if (row.value != null && Number(row.value) < 0) throw new HttpError(400, "value must be positive.");
  },
});

export const transactions = crud({
  table: "transactions",
  fields: { date: "date", item: "text", kind: "text", amount: "number", category: "text", brandId: "number" },
  required: ["date", "item", "kind", "amount"],
  orderBy: "date DESC, id DESC",
  check: (row) => {
    if ("kind" in row && row.kind !== "income" && row.kind !== "expense")
      throw new HttpError(400, "kind must be income or expense.");
    if ("amount" in row && Number(row.amount) < 0) throw new HttpError(400, "amount must be positive.");
  },
});

export const goals = crud({
  table: "goals",
  fields: { goal: "text", due: "date", status: "text", metric: "text", target: "number" },
  required: ["goal"],
  check: (row) => {
    if (row.metric != null && !(String(row.metric) in GOAL_METRICS))
      throw new HttpError(400, `metric must be one of: ${Object.keys(GOAL_METRICS).join(", ")}.`);
    if (row.target != null && Number(row.target) <= 0) throw new HttpError(400, "target must be more than 0.");
  },
  orderBy: "COALESCE(due, '9999') ASC, id DESC",
});

export const scripts = crud({
  table: "scripts",
  fields: { title: "text", script: "text", look: "text", ideaId: "number" }, // scenes, voice, music: PUT /api/scripts/:id
  required: ["title", "script"],
  orderBy: "id DESC",
});
