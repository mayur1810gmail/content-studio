import "./env.ts"; // must be first: loads .env before anything reads process.env
import { existsSync } from "node:fs";
import { createServer as createHttps } from "node:https";
import { resolve } from "node:path";
import express from "express";
import "./db/index.ts";
import { startScheduler } from "./jobs/scheduler.ts";
import { startWorker } from "./jobs/worker.ts";
import { errorHandler } from "./lib/http.ts";
import { providerBlock, providerInfo } from "./providers/index.ts";
import { ads } from "./routes/ads.ts";
import { agents } from "./routes/agents.ts";
import { assets } from "./routes/assets.ts";
import { media } from "./routes/media.ts";
import { phase7 } from "./routes/phase7.ts";
import { phase8 } from "./routes/phase8.ts";
import { phase9 } from "./routes/phase9.ts";
import { requireAuth } from "./auth.ts";
import { startBackupTimer } from "./backup.ts";
import { guard, lanAddresses, lanEnabled, tlsOptions } from "./lan.ts";
import { startNotificationTimer } from "./notifications.ts";
import { startWorkflowTimer } from "./workflows.ts";
import { drafts } from "./routes/drafts.ts";
import { ideas } from "./routes/ideas.ts";
import { insights } from "./routes/insights.ts";
import { publishing } from "./routes/publish.ts";
import { jobs } from "./routes/jobs.ts";
import { brands, channels, goals, scripts, transactions } from "./routes/records.ts";

const PORT = Number(process.env.PORT) || 3001;
const app = express();
app.disable("x-powered-by");
// First: foreign Host headers, outside devices and unpaired phones are refused.
app.use(guard);
// Then: every /api call needs a signed-in session (a few sign-in routes excepted).
app.use(requireAuth);
app.use("/api/growth/import/csv", express.json({ limit: "6mb" }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/provider", (_req, res) => {
  res.json(providerInfo());
});
app.use("/api", agents);
app.use("/api", media);
app.use("/api", insights);
app.use("/api", publishing);
app.use("/api", ads);
app.use("/api", phase7);
app.use("/api", phase8);
app.use("/api", phase9);
app.use("/api/assets", assets);
app.use("/api/ideas", ideas);
app.use("/api/drafts", drafts);
app.use("/api/jobs", jobs);
app.use("/api/channels", channels);
app.use("/api/brands", brands);
app.use("/api/transactions", transactions);
app.use("/api/goals", goals);
app.use("/api/scripts", scripts);
// Library files. nosniff: the browser must trust the stored type, never guess it.
app.use(
  "/api/files",
  express.static("data/assets", {
    setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff"),
  }),
);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Unknown API route." });
});
app.use(errorHandler);

// The built app (npm run build), for phones and for running without Vite.
const CLIENT = resolve("dist/client");
if (existsSync(resolve(CLIENT, "index.html"))) {
  app.use(
    express.static(CLIENT, {
      index: false,
      setHeaders: (res, file) => {
        res.setHeader("X-Content-Type-Options", "nosniff");
        if (file.endsWith("sw.js")) res.setHeader("Cache-Control", "no-cache");
      },
    }),
  );
  app.get(["/", "/pair"], (_req, res) => res.sendFile(resolve(CLIENT, "index.html")));
}

startWorker();
startScheduler();
startWorkflowTimer();
startNotificationTimer();
startBackupTimer();

// 127.0.0.1 only, unless LAN_ACCESS=yes (then paired home-Wi-Fi phones too).
const host = lanEnabled() ? "0.0.0.0" : "127.0.0.1";
const tls = lanEnabled() ? tlsOptions() : null;
const server = tls ? createHttps(tls, app) : app;
server.listen(PORT, host, () => {
  console.log(`API on ${tls ? "https" : "http"}://127.0.0.1:${PORT} · AI provider: ${providerInfo().label}`);
  if (lanEnabled())
    console.log(
      `Phone access on: ${
        lanAddresses()
          .map((a) => `${tls ? "https" : "http"}://${a}:${PORT}`)
          .join(", ") || "no home network found"
      } (paired devices only)`,
    );
  const block = providerBlock();
  if (block) console.warn(block);
});
