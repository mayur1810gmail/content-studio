import { HttpError } from "./http.ts";

/**
 * Pulls a JSON array or object out of a model reply, tolerating text or
 * code fences around it and raw newlines inside strings. Throws HttpError
 * (shown to the user, never retried) when it can't be read.
 */
export function extractJson(reply: string, kind: "array" | "object"): any {
  const [open, close] = kind === "array" ? ["[", "]"] : ["{", "}"];
  const start = reply.indexOf(open);
  const end = reply.lastIndexOf(close);
  if (start < 0 || end < start) throw new HttpError(400, `Could not find the JSON ${kind} in the reply.`);
  const json = reply.slice(start, end + 1).replace(/"(?:\\.|[^"\\])*"/g, (m) => m.replace(/\r?\n/g, "\\n"));
  try {
    return JSON.parse(json);
  } catch {
    throw new HttpError(400, "Could not read the JSON in the reply. Paste the whole answer.");
  }
}
