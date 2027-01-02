import "./env.ts"; // must be first: loads .env before anything reads process.env
import express from "express";
import "./db/index.ts";
import { startWorker } from "./jobs/worker.ts";
import { errorHandler } from "./lib/http.ts";
import { providerInfo } from "./providers/index.ts";
import { drafts } from "./routes/drafts.ts";
import { ideas } from "./routes/ideas.ts";
import { jobs } from "./routes/jobs.ts";
import { brands, channels, goals, scripts, transactions } from "./routes/records.ts";

const PORT = Number(process.env.PORT) || 3001;
const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/api/provider", (_req, res) => {
  res.json(providerInfo());
});
app.use("/api/ideas", ideas);
app.use("/api/drafts", drafts);
app.use("/api/jobs", jobs);
app.use("/api/channels", channels);
app.use("/api/brands", brands);
app.use("/api/transactions", transactions);
app.use("/api/goals", goals);
app.use("/api/scripts", scripts);
app.use("/api/files", express.static("data/assets"));
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Unknown API route." });
});
app.use(errorHandler);

startWorker();
app.listen(PORT, "127.0.0.1", () => {
  console.log(`API on http://127.0.0.1:${PORT} · AI provider: ${providerInfo().label}`);
});
