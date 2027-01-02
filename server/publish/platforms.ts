import { readFileSync, statSync } from "node:fs";
import { HttpError } from "../lib/http.ts";
import { accessToken, base, call, graphVersion, markError, secretsOf } from "./connections.ts";

/**
 * Official publishing APIs. Each returns the post's id and public link.
 * Base URLs can be pointed at a local fake server (tests never touch the
 * real services).
 */

export type Posted = { remoteId: string; url: string };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- YouTube: resumable upload of a Short ----

export async function youtubeUpload(
  file: string,
  meta: { title: string; description: string; privacy: string; tags?: string[] },
): Promise<Posted> {
  const { token } = await accessToken("youtube");
  const size = statSync(file).size;
  const api = base("YOUTUBE_API_BASE", "https://www.googleapis.com");
  const start = await call("YouTube", `${api}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(size),
    },
    body: JSON.stringify({
      snippet: {
        title: meta.title.slice(0, 100),
        description: meta.description.slice(0, 5000),
        tags: meta.tags,
        categoryId: "22",
      },
      status: { privacyStatus: meta.privacy, selfDeclaredMadeForKids: false },
    }),
  });
  const uploadUrl = start._headers.get("location");
  if (!uploadUrl) throw new HttpError(502, "YouTube did not return an upload address.");
  const video = await call("YouTube upload", uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "video/mp4", "Content-Length": String(size) },
    body: readFileSync(file),
    signal: AbortSignal.timeout(30 * 60_000),
  });
  if (!video.id) throw new HttpError(502, "YouTube did not return the video id.");
  return { remoteId: video.id, url: `https://www.youtube.com/shorts/${video.id}` };
}

export async function youtubeStats(videoId: string) {
  const { token } = await accessToken("youtube");
  const j = await call(
    "YouTube",
    `${base("YOUTUBE_API_BASE", "https://www.googleapis.com")}/youtube/v3/videos?part=statistics&id=${encodeURIComponent(videoId)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const s = j.items?.[0]?.statistics;
  if (!s) return null;
  return { views: Number(s.viewCount ?? 0), likes: Number(s.likeCount ?? 0), comments: Number(s.commentCount ?? 0) };
}

// ---- Meta: Instagram Reel (local file, resumable) and Facebook Page posts ----

const graph = () => `${base("GRAPH_API_BASE", "https://graph.facebook.com")}/${graphVersion()}`;

export async function instagramReel(file: string, caption: string): Promise<Posted> {
  const s = secretsOf("meta");
  if (!s.igUserId) throw new HttpError(400, "Add your Instagram account ID in the Facebook / Instagram connection.");
  const q = new URLSearchParams({
    media_type: "REELS",
    upload_type: "resumable",
    caption: caption.slice(0, 2200),
    share_to_feed: "true",
    access_token: s.token,
  });
  const container = await call("Instagram", `${graph()}/${s.igUserId}/media?${q}`, { method: "POST" });
  if (!container.id) throw new HttpError(502, "Instagram did not create the Reel.");
  const bytes = readFileSync(file);
  await call(
    "Instagram upload",
    `${base("RUPLOAD_BASE", "https://rupload.facebook.com")}/ig-api-upload/${graphVersion()}/${container.id}`,
    {
      method: "POST",
      headers: { Authorization: `OAuth ${s.token}`, offset: "0", file_size: String(bytes.length) },
      body: bytes,
      signal: AbortSignal.timeout(30 * 60_000),
    },
  );
  // Instagram processes the video before it can be published.
  const waitMs = Number(process.env.PUBLISH_POLL_MS ?? 5000);
  for (let i = 0; ; i++) {
    const st = await call(
      "Instagram",
      `${graph()}/${container.id}?fields=status_code,status&access_token=${encodeURIComponent(s.token)}`,
    );
    if (st.status_code === "FINISHED") break;
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED")
      throw new HttpError(502, `Instagram could not process the video: ${st.status ?? st.status_code}`);
    if (i >= 120) throw new HttpError(502, "Instagram took too long to process the video. Try again later.");
    await sleep(waitMs);
  }
  const pub = await call(
    "Instagram",
    `${graph()}/${s.igUserId}/media_publish?creation_id=${container.id}&access_token=${encodeURIComponent(s.token)}`,
    { method: "POST" },
  );
  const link = await call(
    "Instagram",
    `${graph()}/${pub.id}?fields=permalink&access_token=${encodeURIComponent(s.token)}`,
  ).catch(() => ({}));
  return { remoteId: pub.id, url: link.permalink ?? "https://www.instagram.com/" };
}

export async function instagramStats(mediaId: string) {
  const s = secretsOf("meta");
  const t = encodeURIComponent(s.token);
  const m = await call("Instagram", `${graph()}/${mediaId}?fields=like_count,comments_count&access_token=${t}`);
  const out: Record<string, number> = { likes: Number(m.like_count ?? 0), comments: Number(m.comments_count ?? 0) };
  // Insights need extra permission; numbers above still count without them.
  const ins = await call(
    "Instagram",
    `${graph()}/${mediaId}/insights?metric=views,shares,saved&access_token=${t}`,
  ).catch(() => null);
  for (const x of ins?.data ?? []) {
    const v = Number(x.values?.[0]?.value ?? x.total_value?.value ?? 0);
    if (x.name === "views") out.views = v;
    if (x.name === "shares") out.shares = v;
    if (x.name === "saved") out.saves = v;
  }
  return out;
}

/** Facebook Page post: text, or a photo / video with the text as caption. */
export async function facebookPost(text: string, media?: { file: string; mime: string }): Promise<Posted> {
  const s = secretsOf("meta");
  let j: any;
  if (!media) {
    j = await call("Facebook", `${graph()}/${s.pageId}/feed`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ message: text, access_token: s.token }).toString(),
    });
  } else {
    const video = media.mime.startsWith("video/");
    const fd = new FormData();
    fd.set("access_token", s.token);
    fd.set(video ? "description" : "caption", text);
    fd.set("source", new Blob([readFileSync(media.file)], { type: media.mime }), video ? "video.mp4" : "image");
    const host = video
      ? base("GRAPH_VIDEO_BASE", "https://graph-video.facebook.com")
      : base("GRAPH_API_BASE", "https://graph.facebook.com");
    j = await call("Facebook", `${host}/${graphVersion()}/${s.pageId}/${video ? "videos" : "photos"}`, {
      method: "POST",
      body: fd,
      signal: AbortSignal.timeout(30 * 60_000),
    });
  }
  const id = j.post_id ?? j.id;
  if (!id) throw new HttpError(502, "Facebook did not return the post id.");
  return { remoteId: String(id), url: `https://www.facebook.com/${id}` };
}

// ---- LinkedIn: text post on my profile ----

export async function linkedinPost(text: string): Promise<Posted> {
  const { token, secrets } = await accessToken("linkedin");
  const r = await call("LinkedIn", `${base("LINKEDIN_API_BASE", "https://api.linkedin.com")}/rest/posts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "LinkedIn-Version": process.env.LINKEDIN_VERSION?.trim() || "202511",
      "X-Restli-Protocol-Version": "2.0.0",
    },
    body: JSON.stringify({
      author: `urn:li:person:${secrets.sub}`,
      commentary: text.slice(0, 3000),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  }).catch((e) => {
    if (/401|expired|revoked/i.test(e.message)) markError("linkedin", e.message);
    throw e;
  });
  const urn = r._headers.get("x-restli-id") ?? r.id;
  if (!urn) throw new HttpError(502, "LinkedIn did not return the post id.");
  return { remoteId: urn, url: `https://www.linkedin.com/feed/update/${urn}/` };
}
