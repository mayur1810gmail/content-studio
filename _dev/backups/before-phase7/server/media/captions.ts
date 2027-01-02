import type { Scene } from "../../shared/types.ts";

export type Cue = { start: number; end: number; text: string };

const words = (t: string) => t.split(/\s+/).filter(Boolean);

/**
 * How long each scene lasts. With a voice-over the total follows the audio,
 * shared out by how many words each scene has; without one, the director's
 * seconds (or a reading pace of about 2.3 words a second).
 */
export function sceneDurations(scenes: Scene[], voiceSeconds?: number): number[] {
  if (voiceSeconds) {
    const counts = scenes.map((s) => Math.max(1, words(s.narration).length));
    const sum = counts.reduce((a, b) => a + b, 0);
    const out = counts.map((c) => (voiceSeconds * c) / sum);
    out[out.length - 1] += 0.4; // let the last word breathe
    return out;
  }
  return scenes.map((s) => s.seconds ?? Math.max(2, words(s.narration).length / 2.3));
}

/** Splits each scene's narration into short on-screen chunks (about 7 words). */
export function cues(scenes: Scene[], durations: number[]): Cue[] {
  const out: Cue[] = [];
  let t = 0;
  scenes.forEach((s, i) => {
    const chunks: string[] = [];
    for (const sentence of s.narration.split(/(?<=[.!?।|])\s+/)) {
      const w = words(sentence);
      // Even chunks of at most 7 words (9 words → 5 + 4, not 7 + 2).
      const size = Math.ceil(w.length / Math.ceil(w.length / 7));
      for (let k = 0; k < w.length; k += size) chunks.push(w.slice(k, k + size).join(" "));
    }
    const total = chunks.reduce((n, c) => n + words(c).length, 0) || 1;
    let at = t;
    for (const c of chunks) {
      const len = (durations[i] * words(c).length) / total;
      out.push({ start: at, end: at + len, text: c });
      at += len;
    }
    t += durations[i];
  });
  return out;
}

const srtTime = (s: number) => {
  const ms = Math.round(s * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

export const toSrt = (list: Cue[]) =>
  list.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n");

const assTime = (s: number) => {
  const cs = Math.round(s * 100);
  return `${Math.floor(cs / 360_000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, "0")}:${String(
    Math.floor(cs / 100) % 60,
  ).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
};

/** Burned-in captions for a 1080×1920 video. Nirmala UI covers Hindi and English. */
export function toAss(list: Cue[], font = "Nirmala UI", w = 1080, h = 1920): string {
  // Scale the caption style from the 1080×1920 design to other sizes.
  const k = Math.min(w, h) / 1080;
  const size = Math.round(74 * k);
  const margin = Math.round((h > w ? 430 : 120) * k);
  // Strip ASS override/formatting characters so caption text is shown as plain text.
  const clean = (t: string) =>
    t
      .replace(/[{}\\]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${w}`,
    `PlayResY: ${h}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${font},${size},&H00FFFFFF,&H000000FF,&H00000000,&H78000000,-1,0,0,0,100,100,0,0,1,5,2,2,90,90,${margin},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...list.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,${clean(c.text)}`),
    "",
  ].join("\n");
}
