import Anthropic from "@anthropic-ai/sdk";
import type { AiProvider } from "./types.ts";

let client: Anthropic | undefined;

/**
 * Claude API, billed separately from the Pro plan. Credentials come from
 * ANTHROPIC_API_KEY or an `ant auth login` profile.
 */
export const anthropicApi: AiProvider = {
  name: "api",
  label: "Claude API",
  automatic: true,
  canSearch: true,
  async complete(prompt, opts = {}) {
    client ??= new Anthropic();
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
    const tools: Anthropic.Beta.BetaToolUnion[] = opts.web
      ? [{ type: "web_search_20260318", name: "web_search", max_uses: 5 }]
      : [];
    try {
      let text = "";
      // A web search turn can pause; continue it a few times before giving up.
      for (let turn = 0; turn < 4; turn++) {
        // Streaming avoids HTTP timeouts on long replies.
        const stream = client.beta.messages.stream({
          model: process.env.ANTHROPIC_MODEL || "claude-opus-5-6",
          max_tokens: 64000,
          output_config: { effort: (process.env.ANTHROPIC_EFFORT as "low" | "medium" | "high") || "medium" },
          // If the model declines, the API retries on a fallback model in the same call.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          ...(tools.length ? { tools } : {}),
          messages,
        });
        const msg = await stream.finalMessage();
        text += msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");

        if (msg.stop_reason === "pause_turn") {
          messages.push({ role: "assistant", content: msg.content });
          continue;
        }
        if (msg.stop_reason === "refusal") throw new Error("Claude declined this request. Try rewording the idea.");
        if (msg.stop_reason === "max_tokens") throw new Error("The reply was cut off. Try a shorter brief.");
        return text;
      }
      throw new Error("Claude kept pausing during web search. Try again.");
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) {
        throw new Error(
          "Claude API credentials are missing or invalid. Run `ant auth login` or set ANTHROPIC_API_KEY in .env.",
        );
      }
      if (e instanceof Anthropic.RateLimitError) throw new Error("Claude API rate limit reached. The job will retry.");
      if (e instanceof Anthropic.APIError) throw new Error(`Claude API error ${e.status}: ${e.message}`);
      throw e;
    }
  },
};
