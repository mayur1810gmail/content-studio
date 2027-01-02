/**
 * Keeps the server running in the background (started by `npm run bg:start`).
 * Restarts it after a crash (with growing waits), restarts at once when the
 * app asks (exit code 75), and stops cleanly when data/background.stop
 * appears. Output goes to data/logs/server.log (rotated at 5 MB).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, openSync, renameSync, rmSync, statSync, writeFileSync, closeSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
// CS_HOME: where data/ lives (the project folder; tests use a scratch folder).
const HOME = process.env.CS_HOME?.trim() || ROOT;
process.chdir(HOME);
const STATE = "data/background.json";
const STOP = "data/background.stop";
const LOG = "data/logs/server.log";
const RESTART_CODE = 75;

mkdirSync("data/logs", { recursive: true });
rmSync(STOP, { force: true });

let child: ChildProcess | null = null;
let stopping = false;
const crashes: number[] = [];
const started = new Date().toISOString();

function save(extra: Record<string, unknown> = {}) {
  writeFileSync(
    STATE,
    JSON.stringify(
      { pid: process.pid, childPid: child?.pid ?? null, started, crashes: crashes.length, ...extra },
      null,
      2,
    ),
  );
}

function logFd() {
  try {
    if (existsSync(LOG) && statSync(LOG).size > 5 * 1024 * 1024) renameSync(LOG, LOG + ".1");
  } catch {
    // rotation is best effort
  }
  return openSync(LOG, "a");
}

function run() {
  if (stopping) return;
  const fd = logFd();
  child = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], {
    cwd: HOME,
    env: { ...process.env, BACKGROUND: "1" },
    stdio: ["ignore", fd, fd],
    windowsHide: true,
  });
  closeSync(fd);
  save();
  child.on("exit", (code) => {
    child = null;
    if (stopping) return;
    if (code === RESTART_CODE) return run();
    const t = Date.now();
    crashes.push(t);
    while (crashes.length && t - crashes[0] > 10 * 60_000) crashes.shift();
    if (crashes.length >= 6) {
      save({ error: "The server crashed 6 times in 10 minutes. See data/logs/server.log.", childPid: null });
      process.exit(1);
    }
    const wait = [2, 5, 15, 30, 60][Math.min(crashes.length - 1, 4)] * 1000;
    save({ lastCrash: new Date().toISOString(), childPid: null });
    setTimeout(run, wait);
  });
}

function stop() {
  if (stopping) return;
  stopping = true;
  const done = () => {
    rmSync(STATE, { force: true });
    rmSync(STOP, { force: true });
    process.exit(0);
  };
  if (!child) return done();
  child.once("exit", done);
  child.kill();
  setTimeout(done, 8000).unref();
}

setInterval(() => existsSync(STOP) && stop(), 1000);
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
run();
