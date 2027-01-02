import type { AiProvider } from "./types.ts";

export const gemini: AiProvider = {
  name: "gemini",
  label: "Gemini",
  automatic: true,
  async complete(prompt) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("Add GEMINI_API_KEY to the .env file, or use copy and paste.");
    const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    });
    const j: any = await r.json();
    if (!r.ok) throw new Error(j.error?.message ?? "Gemini request failed.");
    return (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
  },
};
