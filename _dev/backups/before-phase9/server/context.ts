import { db } from "./db/index.ts";

/** Local calendar date, YYYY-MM-DD (the laptop's time zone). */
export const todayLocal = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString("en-CA");
};

export const todayLabel = () => `${todayLocal()} (${new Date().toLocaleDateString("en-IN", { weekday: "long" })})`;

export function channelsText(): string {
  const rows = db.prepare("SELECT name, platform, niche, followers FROM channels ORDER BY id").all() as {
    name: string;
    platform: string | null;
    niche: string | null;
    followers: number | null;
  }[];
  if (!rows.length) return "Not listed yet.";
  return rows
    .map(
      (c) =>
        `${c.name} (${[c.platform, c.niche, c.followers != null && `${c.followers} followers`].filter(Boolean).join(", ")})`,
    )
    .join("; ");
}

/** Top posted content by latest views, so scoring learns from results. */
export function performanceText(): string {
  const rows = db
    .prepare(
      `SELECT d.platform, i.text AS idea, i.tags,
         (SELECT m.views FROM metrics m WHERE m.draftId = d.id ORDER BY m.recorded DESC, m.id DESC LIMIT 1) AS views
       FROM drafts d JOIN ideas i ON i.id = d.ideaId
       WHERE d.status = 'posted'
       ORDER BY views DESC NULLS LAST LIMIT 10`,
    )
    .all() as { platform: string; idea: string; tags: string; views: number | null }[];
  if (!rows.length) return "Nothing published yet.";
  return rows.map((r) => `- ${r.platform}: "${r.idea}" ${r.tags} → ${r.views ?? "no"} views`).join("\n");
}

export function scheduleText(days = 14): string {
  const rows = db
    .prepare(
      `SELECT s.date, s.time, d.platform, i.text AS idea FROM schedule s
       JOIN drafts d ON d.id = s.draftId JOIN ideas i ON i.id = d.ideaId
       WHERE s.date BETWEEN ? AND ? ORDER BY s.date, s.time`,
    )
    .all(todayLocal(), todayLocal(days)) as { date: string; time: string | null; platform: string; idea: string }[];
  if (!rows.length) return "Nothing scheduled.";
  return rows.map((r) => `- ${r.date} ${r.time ?? ""} ${r.platform}: ${r.idea.slice(0, 60)}`).join("\n");
}
