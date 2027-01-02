/**
 * npm run bg:start | bg:stop | bg:status | bg:restart | bg:logs
 * npm run bg:autostart-on | bg:autostart-off   (Windows: start with Windows)
 *
 * Runs the app in the background with no terminal window. Open it at
 * http://127.0.0.1:<PORT> (or install it as an app from the browser).
 * Don't run this and `npm run dev` at the same time: they use the same port.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { autostartFile, autostartScript } from "../autostart.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const HOME = process.env.CS_HOME?.trim() || ROOT;
process.chdir(HOME);
try {
  process.loadEnvFile();
} catch {
  // no .env
}
const PORT = Number(process.env.PORT) || 3001;
const STATE = "data/background.json";
const STOP = "data/background.stop";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type State = { pid: number; childPid: number | null; started: string; error?: string };
const state = (): State | null => {
  try {
    return JSON.parse(readFileSync(STATE, "utf8"));
  } catch {
    return null;
  }
};
const alive = (pid?: number | null) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const portBusy = () =>
  new Promise<boolean>((ok) => {
    const s = connect(PORT, "127.0.0.1");
    s.once("connect", () => (s.destroy(), ok(true)));
    s.once("error", () => ok(false));
  });

function needsBuild() {
  if (process.env.BG_SKIP_BUILD === "1") return false;
  const index = join(ROOT, "dist/client/index.html");
  if (!existsSync(index)) return true;
  const built = statSync(index).mtimeMs;
  const newest = (dir: string): number => {
    let m = 0;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      m = Math.max(m, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
    }
    return m;
  };
  return newest(join(ROOT, "client/src")) > built || newest(join(ROOT, "client/public")) > built;
}

async function start() {
  const s = state();
  if (s && alive(s.pid))
    return console.log(`Already running in the background (pid ${s.pid}) → http://127.0.0.1:${PORT}`);
  if (await portBusy())
    return console.log(`Port ${PORT} is in use. Is \`npm run dev\` running? Stop it first (Ctrl+C in its terminal).`);
  if (needsBuild()) {
    console.log("Building the app once (npm run build)…");
    execFileSync(
      process.execPath,
      [join(ROOT, "node_modules/vite/bin/vite.js"), "build", "client", "--outDir", "../dist/client", "--emptyOutDir"],
      { stdio: "inherit", cwd: ROOT },
    );
  }
  mkdirSync("data/logs", { recursive: true });
  rmSync(STOP, { force: true });
  const child = spawn(
    process.execPath,
    [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/cli/supervisor.ts")],
    {
      cwd: HOME,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    },
  );
  child.unref();
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (await portBusy()) return console.log(`Running in the background → http://127.0.0.1:${PORT}`);
  }
  console.log("Started, but the app isn't answering yet. Check data/logs/server.log.");
}

async function stop() {
  const s = state();
  if (!s || !alive(s.pid)) {
    rmSync(STATE, { force: true });
    return console.log("Not running in the background.");
  }
  writeFileSync(STOP, "stop");
  for (let i = 0; i < 24; i++) {
    await sleep(500);
    if (!alive(s.pid)) return console.log("Stopped.");
  }
  // Last resort: end exactly this process tree (by its id, nothing else).
  if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(s.pid), "/T", "/F"], { stdio: "ignore" });
  else process.kill(s.pid, "SIGKILL");
  rmSync(STATE, { force: true });
  console.log("Stopped (forced).");
}

async function status() {
  const s = state();
  const on = !!s && alive(s.pid);
  console.log(on ? `Running in the background since ${s!.started} (pid ${s!.pid}).` : "Not running in the background.");
  if (s?.error) console.log(`Last problem: ${s.error}`);
  console.log(`Starts with Windows: ${existsSync(autostartFile()) ? "yes" : "no"}`);
  if (!on && (await portBusy())) console.log(`Port ${PORT} is answering: probably \`npm run dev\`.`);
}

function logs() {
  const f = "data/logs/server.log";
  if (!existsSync(f)) return console.log("No log yet.");
  console.log(readFileSync(f, "utf8").split(/\r?\n/).slice(-60).join("\n"));
}

function autostart(on: boolean) {
  if (process.platform !== "win32") return console.log("Start-with-Windows is for Windows only.");
  const f = autostartFile();
  if (on) {
    mkdirSync(resolve(f, ".."), { recursive: true });
    writeFileSync(f, autostartScript(), "utf8");
    console.log(`On: Content Studio starts in the background when you sign in to Windows.\n(${f})`);
  } else {
    rmSync(f, { force: true });
    console.log("Off: it won't start with Windows.");
  }
}

const cmd = process.argv[2];
const run: Record<string, () => unknown> = {
  start,
  stop,
  status,
  logs,
  restart: async () => {
    await stop();
    await start();
  },
  "autostart-on": () => autostart(true),
  "autostart-off": () => autostart(false),
};
if (!run[cmd]) {
  console.log("Use: start | stop | restart | status | logs | autostart-on | autostart-off");
  process.exit(1);
}
Promise.resolve(run[cmd]()).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
