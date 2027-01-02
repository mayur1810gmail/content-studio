const fs = require("fs");
let s = fs.readFileSync("server/ads.ts", "utf8");
const rep = (a, b) => { if (!s.includes(a)) throw new Error("missing " + a.slice(0, 50)); s = s.replace(a, b); };
rep(`export function syncVideo(adId: number): number {
  const ad = getAd(adId);`, `export function syncVideo(adId: number, opts: { voiceAssetId?: unknown; musicAssetId?: unknown } = {}): number {
  const ad = getAd(adId);
  // undefined = keep what the video script has; null = remove.
  const pick = (x: unknown, kind: "audio") => (x === undefined ? undefined : x === null ? null : requireAsset(x, kind).id);
  const voice = pick(opts.voiceAssetId, "audio");
  const music = pick(opts.musicAssetId, "audio");`);
rep(`    return ad.scriptId!;
  }`, `    if (voice !== undefined) db.prepare("UPDATE scripts SET voiceAssetId = ? WHERE id = ?").run(voice, ad.scriptId);
    if (music !== undefined) db.prepare("UPDATE scripts SET musicAssetId = ? WHERE id = ?").run(music, ad.scriptId);
    return ad.scriptId!;
  }`);
rep(`    .prepare("INSERT INTO scripts (title, look, script, scenes, format, created) VALUES (?, ?, ?, ?, ?, ?)")
    .run(ad.title, ad.style.look, text, JSON.stringify(scenes), ad.brief.format, now());`,
`    .prepare(
      "INSERT INTO scripts (title, look, script, scenes, format, voiceAssetId, musicAssetId, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(ad.title, ad.style.look, text, JSON.stringify(scenes), ad.brief.format, voice ?? null, music ?? null, now());`);
fs.writeFileSync("server/ads.ts", s);
let r = fs.readFileSync("server/routes/ads.ts", "utf8");
r = r.replace(`res.json({ scriptId: syncVideo(idParam(req)) });`, `res.json({ scriptId: syncVideo(idParam(req), req.body ?? {}) });`);
fs.writeFileSync("server/routes/ads.ts", r);
console.log("ok");
