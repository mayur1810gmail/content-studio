import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Start with Windows: a tiny script in the user's Startup folder that runs
 * `background.ts start` with no window. Removing the file turns it off.
 * STARTUP_DIR can point elsewhere (tests).
 */
const ROOT = resolve(import.meta.dirname, "..");

export function autostartFile() {
  const dir =
    process.env.STARTUP_DIR?.trim() ||
    join(process.env.APPDATA ?? "", "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
  return join(dir, "Content Studio.vbs");
}

export const autostartOn = () => existsSync(autostartFile());

const q = (s: string) => `""${s.replace(/"/g, "")}""`;

export function autostartScript() {
  const cmd = `${q(process.execPath)} ${q(join(ROOT, "node_modules", "tsx", "dist", "cli.mjs"))} ${q(join(ROOT, "server", "cli", "background.ts"))} start`;
  return [
    "' Content Studio: start in the background when you sign in to Windows.",
    "' Turn off: delete this file, or use the System page / npm run bg:autostart-off.",
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = "${ROOT.replace(/"/g, "")}"`,
    `sh.Run "${cmd}", 0, False`,
    "",
  ].join("\r\n");
}
