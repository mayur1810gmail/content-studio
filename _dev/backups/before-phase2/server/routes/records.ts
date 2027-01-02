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
});

export const brands = crud({
  table: "brands",
  fields: { name: "text", contact: "text", stage: "text", value: "number", followUp: "date", notes: "text" },
  required: ["name"],
  orderBy: "COALESCE(followUp, '9999') ASC, id DESC",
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
  fields: { goal: "text", due: "date", status: "text" },
  required: ["goal"],
  orderBy: "COALESCE(due, '9999') ASC, id DESC",
});

export const scripts = crud({
  table: "scripts",
  fields: { title: "text", script: "text", look: "text" },
  required: ["title", "script"],
  orderBy: "id DESC",
});
