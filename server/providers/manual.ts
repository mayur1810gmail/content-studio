import { HttpError } from "../lib/http.ts";
import type { AiProvider } from "./types.ts";

/** Works on any free plan: copy the request into a chat, paste the reply back. */
export const manual: AiProvider = {
  name: "manual",
  label: "Copy and paste",
  automatic: false,
  canSearch: false,
  async complete() {
    throw new HttpError(
      400,
      "The manual provider can't generate by itself. Use copy and paste, or set AI_PROVIDER in .env.",
    );
  },
};
