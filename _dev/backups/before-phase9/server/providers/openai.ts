import type { AiProvider } from "./types.ts";

/**
 * OpenAI Chat Completions. Paid: only runs with OPENAI_API_KEY and
 * ALLOW_PAID_AI=yes (see index.ts). OPENAI_BASE_URL exists so tests can
 * point it at a fake server.
 */
export const openai: AiProvider = {
  name: "openai",
  label: "OpenAI",
  automatic: true,
  canSearch: false,
  async complete(prompt, opts = {}) {
    const key = process.env.OPENAI_API_KEY?.trim();
    if (!key) throw new Error("Add OPENAI_API_KEY to the .env file, or use copy and paste.");
    const base = process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com";
    const body: Record<string, unknown> = {
      model: process.env.OPENAI_MODEL?.trim() || "gpt-5-mini",
      messages: [{ role: "user", content: prompt }],
    };
    if (opts.json) body.response_format = { type: "json_object" };
    const r = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5 * 60_000),
    });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`OpenAI: ${j?.error?.message ?? `${r.status} ${r.statusText}`}`);
    const text = j?.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) throw new Error("OpenAI returned an empty reply.");
    return text;
  },
};
