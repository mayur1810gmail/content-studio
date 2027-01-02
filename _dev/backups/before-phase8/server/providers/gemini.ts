import type { AiProvider } from "./types.ts";

export const gemini: AiProvider = {
  name: "gemini",
  label: "Gemini",
  automatic: true,
  // Search grounding can be billed on projects with billing on, so it is opt-in.
  get canSearch() {
    return process.env.GEMINI_WEB_SEARCH?.trim().toLowerCase() === "yes";
  },
  async complete(prompt, opts = {}) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("Add GEMINI_API_KEY to the .env file, or use copy and paste.");
    const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
    const body: Record<string, unknown> = { contents: [{ parts: [{ text: prompt }] }] };
    // Google Search grounding and JSON mode can't be combined, so web wins.
    if (opts.web && this.canSearch) body.tools = [{ google_search: {} }];
    else if (opts.json) body.generationConfig = { responseMimeType: "application/json" };

    const r = await fetch(
      `${process.env.GEMINI_BASE_URL?.trim() || "https://generativelanguage.googleapis.com"}/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
      },
    );
    const j: any = await r.json();
    if (!r.ok) throw new Error(j.error?.message ?? "Gemini request failed.");
    const text = (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
    if (!text.trim()) throw new Error("Gemini returned an empty reply.");
    return text;
  },
};
