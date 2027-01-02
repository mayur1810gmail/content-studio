import { spawn } from "node:child_process";
import type { AiProvider } from "./types.ts";

/**
 * Runs the Claude Code CLI in print mode, so generation uses your Claude Pro
 * plan instead of a separately billed API key. The CLI must be installed and
 * signed in; set CLAUDE_BIN if `claude` is not on PATH.
 */
export const claudeCode: AiProvider = {
  name: "claude-code",
  label: "Claude Code",
  automatic: true,
  canSearch: true,
  complete(prompt, opts = {}) {
    const bin = process.env.CLAUDE_BIN || "claude";
    const model = process.env.CLAUDE_MODEL;
    if (model && !/^[\w.\-\[\]]+$/.test(model))
      return Promise.reject(new Error("CLAUDE_MODEL has unexpected characters."));
    const args = ["-p", "--output-format", "text"];
    if (model) args.push("--model", model);
    // Research may search the web; every other step gets no tools at all.
    if (opts.web) args.push("--allowedTools", "WebSearch,WebFetch");
    const timeoutMs = Number(process.env.CLAUDE_TIMEOUT_MS) || 10 * 60_000;

    return new Promise((resolve, reject) => {
      // On Windows the CLI is a .cmd wrapper, which needs a shell. Build the
      // command line ourselves: args are fixed or validated above, and CLAUDE_BIN
      // is yours (quote it in .env if the path has spaces).
      const child =
        process.platform === "win32"
          ? spawn(`${bin} ${args.join(" ")}`, { shell: true, windowsHide: true })
          : spawn(bin, args);
      let out = "";
      let err = "";
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`Claude Code did not finish within ${Math.round(timeoutMs / 1000)} seconds.`));
      }, timeoutMs);

      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(new Error(`Could not start "${bin}". Install Claude Code or set CLAUDE_BIN in .env. (${e.message})`));
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0 && out.trim()) resolve(out);
        else reject(new Error(`Claude Code exited with code ${code}. ${err.trim().slice(0, 500)}`));
      });

      // Prompt goes through stdin to avoid Windows command-line length limits.
      child.stdin.end(prompt);
    });
  },
};
