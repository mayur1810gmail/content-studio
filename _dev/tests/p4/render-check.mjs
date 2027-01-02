import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, "../../..");
const e = { ...process.env }; for (const k of Object.keys(e)) if (/^(AI_PROVIDER|ALLOW_PAID|GEMINI|ANTHROPIC|CLAUDE|ELEVENLABS)/i.test(k)) delete e[k];
const c = spawn(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "server/index.ts")], { cwd: join(HERE, "data-paid"), env: { ...e, PORT: "3095" } });
let log = ""; c.stdout.on("data", d => log += d); c.stderr.on("data", d => log += d);
while (!log.includes("API on")) await new Promise(r => setTimeout(r, 100));
const api = (p, m = "GET", b) => fetch("http://127.0.0.1:3095/api" + p, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) }).then(r => r.json());
const r = await api("/scripts/1/render", "POST", { captions: true, musicVolume: 0.15 });
let list; for (let i = 0; i < 120; i++) { list = await api("/scripts/1/renders"); if (!["queued","running"].includes(list[0].status)) break; await new Promise(r => setTimeout(r, 1000)); }
console.log(JSON.stringify({ status: list[0].status, seconds: list[0].seconds, file: list[0].file, error: list[0].error }));
c.kill();
