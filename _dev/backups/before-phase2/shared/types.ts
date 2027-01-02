export const DRAFT_STATUSES = ["draft", "approved", "rejected", "posted"] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export type Idea = {
  id: number;
  text: string;
  language: string | null;
  tone: string | null;
  format: string | null;
  score: number | null;
  tags: string; // JSON array of strings
  status: string;
  created: string;
};

export type Draft = {
  id: number;
  ideaId: number;
  platform: string;
  title: string;
  body: string;
  status: DraftStatus;
  created: string;
  updated: string;
};

/** A draft as listed across the app: joined with its idea, schedule date and latest views. */
export type DraftListItem = Draft & { idea: string; date: string | null; views: number | null };

export type Version = { id: number; draftId: number; title: string; body: string; created: string };

export type Asset = {
  id: number;
  ideaId: number | null;
  file: string;
  kind: string;
  source: string | null;
  licence: string | null;
  created: string;
};

export type JobStatus = "queued" | "running" | "done" | "failed";
export type Job = {
  id: number;
  type: string;
  payload: string;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  result: string | null;
  error: string | null;
  created: string;
  started: string | null;
  finished: string | null;
};

export type ProviderName = "manual" | "gemini" | "claude-code" | "api";
export type ProviderInfo = { name: ProviderName; label: string; automatic: boolean };

/** One generated piece of content before it is saved as a draft. */
export type DraftInput = { platform: string; title: string; body: string };
