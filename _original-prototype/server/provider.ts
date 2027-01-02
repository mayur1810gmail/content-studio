import type { Idea } from "../shared/types.ts";
export const buildPrompt = (i: Idea) =>
  `You are a content team with a manager and specialists. Idea: ${i.text}. Brief: ${i.format}. Language: ${i.language}. Write original content; do not invent facts or statistics. Return these 11 items with these exact platform names: "Instagram Post" (caption and hashtags), "Instagram Carousel" (5 slides), "Instagram Story" (3 frames), "YouTube Short" (45 second script with image prompts), "X Thread" (6 posts under 280 characters), "LinkedIn", "Facebook", "Posters" (quote, fact, offer), "Newsletter", "Podcast" (Spotify script), "Calendar" (7 days). In Instagram Carousel, Instagram Story, X Thread and Posters separate each part with a line containing only ---. Reply with only JSON: [{"platform":"","title":"","body":""}]`;
export function parseReply(reply: string) {
  const json = reply.slice(reply.indexOf("["), reply.lastIndexOf("]") + 1).replace(/"(?:\\.|[^"\\])*"/g, (m) => m.replace(/\r?\n/g, "\\n"));
  const list = JSON.parse(json);
  if (!Array.isArray(list) || !list.length || !list.every((d) => d?.platform && d?.body)) throw new Error("bad reply");
  return list.map((d) => ({ platform: String(d.platform), title: String(d.title ?? ""), body: String(d.body) }));
}
export async function gemini(prompt: string) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Add GEMINI_API_KEY to the .env file, or use copy and paste.");
  const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
  });
  const j: any = await r.json();
  if (!r.ok) throw new Error(j.error?.message ?? "Gemini request failed.");
  return (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
}
