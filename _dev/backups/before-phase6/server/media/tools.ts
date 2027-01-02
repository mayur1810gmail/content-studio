import { spawn } from "node:child_process";

/**
 * Runs local, free command-line tools (ffmpeg, ffprobe, PowerShell).
 * Always without a shell and with an argument list, so no text from the
 * user or an AI can be interpreted as a command.
 */
export function run(bin: string, args: string[], opts: { cwd?: string; timeoutMs?: number } = {}) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(bin, args, { cwd: opts.cwd, windowsHide: true, shell: false });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(
      () => {
        child.kill();
        reject(new Error(`${bin} took too long and was stopped.`));
      },
      opts.timeoutMs ?? 10 * 60_000,
    );
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => {
      stderr += d;
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000); // ffmpeg is chatty
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start ${bin}: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${bin} failed (code ${code}): ${stderr.trim().split(/\r?\n/).slice(-3).join(" ")}`));
    });
  });
}

export const ffmpegBin = () => process.env.FFMPEG_BIN || "ffmpeg";
export const ffprobeBin = () => process.env.FFPROBE_BIN || "ffprobe";

export const ffmpeg = (args: string[], cwd?: string) =>
  run(ffmpegBin(), ["-hide_banner", "-loglevel", "error", "-y", ...args], { cwd });

/** Duration of an audio or video file in seconds. */
export async function probeDuration(file: string): Promise<number> {
  const { stdout } = await run(ffprobeBin(), [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    file,
  ]);
  const d = Number(stdout.trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error("Could not read the length of that file.");
  return d;
}

let version: string | null | undefined;
/** ffmpeg version string, or null when it isn't installed. Cached. */
export async function ffmpegVersion(): Promise<string | null> {
  if (version !== undefined) return version;
  try {
    const { stdout } = await run(ffmpegBin(), ["-hide_banner", "-version"], { timeoutMs: 10_000 });
    version = stdout
      .split(/\r?\n/)[0]
      .replace(/^ffmpeg version\s*/, "")
      .split(" ")[0];
  } catch {
    version = null;
  }
  return version;
}
