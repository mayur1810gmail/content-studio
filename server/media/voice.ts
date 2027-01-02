import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError } from "../lib/http.ts";
import { run } from "./tools.ts";

/**
 * Voice-over with Windows' built-in offline voices: free, nothing leaves the
 * laptop. Hindi needs a Hindi voice installed in Windows (Settings → Time &
 * language → Speech); otherwise record your own voice or upload audio.
 */
const SCRIPT = fileURLToPath(new URL("./sapi.ps1", import.meta.url));
const psArgs = (...rest: string[]) => [
  "-NoProfile",
  "-NonInteractive",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
  SCRIPT,
  ...rest,
];

let cached: { name: string; culture: string }[] | undefined;

export async function listVoices(): Promise<{ name: string; culture: string }[]> {
  if (process.platform !== "win32") return [];
  if (cached) return cached;
  try {
    const { stdout } = await run("powershell.exe", psArgs("-List"), { timeoutMs: 30_000 });
    cached = stdout
      .split(/\r?\n/)
      .filter((l) => l.includes("|"))
      .map((l) => {
        const [name, culture] = l.trim().split("|");
        return { name, culture };
      });
  } catch {
    cached = [];
  }
  return cached;
}

const hasDevanagari = (t: string) => /[\u0900-\u097F]/.test(t);

/** Speaks `text` into a WAV file at `outFile` using an installed Windows voice. */
export async function synthesize(text: string, outFile: string, voice: string, rate = 0) {
  const voices = await listVoices();
  const v = voices.find((x) => x.name === voice);
  if (!v) throw new HttpError(400, "That voice is not installed on this computer.");
  if (hasDevanagari(text) && !v.culture.toLowerCase().startsWith("hi")) {
    throw new HttpError(
      400,
      "This script is in Hindi but the voice is not. Record your own voice, upload audio, or add a Hindi voice in Windows Settings → Time & language → Speech.",
    );
  }
  const dir = mkdtempSync(join(tmpdir(), "cs-voice-"));
  try {
    const textFile = join(dir, "text.txt");
    writeFileSync(textFile, text, "utf8");
    await run(
      "powershell.exe",
      psArgs("-TextFile", textFile, "-OutFile", outFile, "-Voice", voice, "-Rate", String(Math.round(rate))),
      {
        timeoutMs: 5 * 60_000,
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
