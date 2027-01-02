/** Each platform's official text limits, so a draft is never cut off or refused. */
export const LIMITS: Record<string, { max: number; tags?: number; what: string }> = {
  "X Thread": { max: 280, what: "per post" },
  LinkedIn: { max: 3000, what: "post" },
  "Instagram Post": { max: 2200, tags: 30, what: "caption" },
  "Instagram Carousel": { max: 2200, tags: 30, what: "caption" },
  "Instagram Story": { max: 2200, what: "text" },
  "YouTube Short": { max: 5000, what: "description" },
  Facebook: { max: 63206, what: "post" },
};

/** Counts characters the way the platforms do: an emoji or Devanagari cluster is one. */
function length(text: string): number {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    let n = 0;
    for (const _ of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) n++;
    return n;
  }
  return [...text].length;
}

/** "123 / 280" under a draft, turning amber near the limit and red past it. */
export function CharCount({ platform, text }: { platform: string; text: string }) {
  const lim = LIMITS[platform];
  if (!lim) return null;
  const n = length(text);
  const tags = (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length;
  const over = n > lim.max || (lim.tags !== undefined && tags > lim.tags);
  const near = !over && n > lim.max * 0.9;
  return (
    <p className={`count-line${over ? " over" : near ? " near" : ""}`} aria-live="polite">
      <span>
        {n.toLocaleString()} / {lim.max.toLocaleString()} {lim.what}
        {over && n > lim.max && ` · ${(n - lim.max).toLocaleString()} too long`}
      </span>
      {lim.tags !== undefined && (
        <span>
          {tags} / {lim.tags} hashtags
        </span>
      )}
    </p>
  );
}
