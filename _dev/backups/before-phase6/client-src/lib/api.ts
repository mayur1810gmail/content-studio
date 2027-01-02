import { useCallback, useEffect, useState } from "react";
import type { Job } from "../../../shared/types.ts";

/** Calls the local API. Throws an Error with a message fit to show the user. */
export async function api<T = any>(path: string, method = "GET", data?: unknown): Promise<T> {
  const r = await fetch("/api" + path, {
    method,
    headers: data === undefined ? undefined : { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  }).catch(() => null);
  const j = await r?.json().catch(() => null);
  if (!r) throw new Error("The server is not responding. Check the terminal running npm run dev.");
  if (!r.ok) throw new Error(j?.error ?? `Request failed (${r.status}).`);
  return j as T;
}

/** Polls a background job until it finishes. Resolves with the job; rejects if it failed. */
export async function waitForJob(id: number, onUpdate?: (job: Job) => void): Promise<Job> {
  for (;;) {
    const job = await api<Job>(`/jobs/${id}`);
    onUpdate?.(job);
    if (job.status === "done") return job;
    if (job.status === "failed") throw new Error(job.error ?? "The job failed.");
    await new Promise((r) => setTimeout(r, 1500));
  }
}

/** Loads a list from the API, with a reload function and error message. */
export function useList<T>(path: string) {
  const [rows, setRows] = useState<T[]>([]);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      setRows(await api<T[]>(path));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { rows, error, setError, reload };
}

export const copyText = (t: string) => navigator.clipboard.writeText(t);
export const todayIso = () => new Date().toLocaleDateString("en-CA");

/** Uploads a file to the asset library. Returns the new asset id. */
export async function uploadAsset(
  file: Blob,
  meta: { name?: string; ideaId?: number | null; source?: string; licence?: string } = {},
): Promise<number> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(meta)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const r = await fetch(`/api/assets?${q}`, {
    method: "POST",
    headers: { "Content-Type": file.type },
    body: file,
  }).catch(() => null);
  const j = await r?.json().catch(() => null);
  if (!r) throw new Error("The server is not responding.");
  if (!r.ok) throw new Error(j?.error ?? "Upload failed.");
  return j.id;
}

export const fileUrl = (file: string) => `/api/files/${file}`;
