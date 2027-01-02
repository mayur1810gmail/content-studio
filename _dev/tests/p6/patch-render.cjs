const fs = require("fs");
const f = "server/media/render.ts";
let s = fs.readFileSync(f, "utf8");
const rep = (a, b) => {
  if (!s.includes(a)) throw new Error("missing: " + a.slice(0, 60));
  s = s.replace(a, b);
};
rep(`const W = 1080;
const H = 1920;
const FPS = 30;`, `const FPS = 30;
/** Output size for each format (Phase 6 adds horizontal and square). */
const SIZES: Record<string, [number, number]> = { "9:16": [1080, 1920], "16:9": [1920, 1080], "1:1": [1080, 1080] };
export const sizeOf = (format: string | null | undefined) => SIZES[format ?? ""] ?? SIZES["9:16"];`);
rep(`/** One scene as a silent clip: slow zoom on its image, or a plain background. */
function sceneArgs(scene: Scene, seconds: number, index: number, out: string): string[] {
  const img = assetOf(scene.image, "image");
  const d = seconds.toFixed(3);
  if (!img) {`, `/** One scene as a silent clip: its video clip, a slow zoom on its image, or a plain background. */
function sceneArgs(scene: Scene, seconds: number, index: number, out: string, [W, H]: [number, number]): string[] {
  const img = assetOf(scene.image, "image");
  const clip = assetOf(scene.clip, "video");
  const d = seconds.toFixed(3);
  if (clip) {
    // Loop a short clip if the scene is longer, fill the frame, drop its sound.
    return [
      "-stream_loop",
      "-1",
      "-i",
      assetPath(clip),
      "-t",
      d,
      "-vf",
      \`scale=\${W}:\${H}:force_original_aspect_ratio=increase,crop=\${W}:\${H},fps=\${FPS},format=yuv420p\`,
      ...X264,
      "-an",
      out,
    ];
  }
  if (!img) {`);
rep(`      await ffmpeg(sceneArgs(scenes[i], durations[i], i, out), work);`, `      await ffmpeg(sceneArgs(scenes[i], durations[i], i, out, size), work);`);
rep(`    const total = durations.reduce((a, b) => a + b, 0);
`, `    const total = durations.reduce((a, b) => a + b, 0);
    const size = sizeOf(script.format);
`);
rep(`toAss(list, FONT_NAME())`, `toAss(list, FONT_NAME(), size[0], size[1])`);
rep(`const used = [voice, music, ...scenes.map((s) => assetOf(s.image, "image"))].filter(Boolean) as Asset[];`,
  `const used = [
      voice,
      music,
      ...scenes.map((s) => assetOf(s.clip, "video") ?? assetOf(s.image, "image")),
    ].filter(Boolean) as Asset[];`);
fs.writeFileSync(f, s);

// Captions: size-aware.
const c = "server/media/captions.ts";
let t = fs.readFileSync(c, "utf8");
const r2 = (a, b) => {
  if (!t.includes(a)) throw new Error("missing: " + a.slice(0, 60));
  t = t.replace(a, b);
};
r2(`export function toAss(list: Cue[], font = "Nirmala UI"): string {`, `export function toAss(list: Cue[], font = "Nirmala UI", w = 1080, h = 1920): string {
  // Scale the caption style from the 1080×1920 design to other sizes.
  const k = Math.min(w, h) / 1080;
  const size = Math.round(74 * k);
  const margin = Math.round((h > w ? 430 : 120) * k);`);
r2(`    "PlayResX: 1080",
    "PlayResY: 1920",`, `    \`PlayResX: \${w}\`,
    \`PlayResY: \${h}\`,`);
r2("`Style: Default,${font},74,", "`Style: Default,${font},${size},");
r2(",1,5,2,2,90,90,430,1`", ",1,5,2,2,90,90,${margin},1`");
fs.writeFileSync(c, t);

// Script type + PUT keep the clip and format.
const ty = "shared/types.ts";
let u = fs.readFileSync(ty, "utf8");
u = u.replace(`  musicAssetId: number | null;
  created: string;
};`, `  musicAssetId: number | null;
  /** "9:16" (default), "16:9" or "1:1". */
  format?: string;
  created: string;
};`);
fs.writeFileSync(ty, u);

const m = "server/routes/media.ts";
let v = fs.readFileSync(m, "utf8");
const r3 = (a, b) => {
  if (!v.includes(a)) throw new Error("missing: " + a.slice(0, 60));
  v = v.replace(a, b);
};
r3(`      const image = x.image == null ? null : requireAsset(x.image, "image").id;
      return { narration, visual: typeof x.visual === "string" ? x.visual.slice(0, 1000) : "", seconds, image };`,
  `      const image = x.image == null ? null : requireAsset(x.image, "image").id;
      const clip = x.clip == null ? null : requireAsset(x.clip, "video").id;
      return { narration, visual: typeof x.visual === "string" ? x.visual.slice(0, 1000) : "", seconds, image, clip };`);
fs.writeFileSync(m, v);
console.log("patched");
