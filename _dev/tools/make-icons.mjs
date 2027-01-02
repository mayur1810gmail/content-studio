// Draws the app icon (rounded dark square, red→violet disc, white play triangle) as PNGs, no packages.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
function png(size, maskable) {
  const px = Buffer.alloc((size * 4 + 1) * size);
  const S = 4; // supersampling
  const mix = (a, b, t) => a + (b - a) * t;
  for (let y = 0; y < size; y++) {
    px[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++)
        for (let sx = 0; sx < S; sx++) {
          const u = (x + (sx + 0.5) / S) / size, v = (y + (sy + 0.5) / S) / size;
          // background: rounded square (full bleed when maskable)
          const rad = maskable ? 0 : 0.22, m = maskable ? 0 : 0.02;
          const qx = Math.max(Math.abs(u - 0.5) - (0.5 - m - rad), 0), qy = Math.max(Math.abs(v - 0.5) - (0.5 - m - rad), 0);
          if (Math.hypot(qx, qy) > rad) continue;
          let cr = 11, cg = 12, cb = 15;
          // disc
          const dr = maskable ? 0.3 : 0.36, d = Math.hypot(u - 0.5, v - 0.5);
          if (d < dr) {
            const t = Math.min(1, Math.max(0, (u + v) / 2 - 0.2) / 0.6);
            cr = mix(229, 124, t); cg = mix(57, 77, t); cb = mix(53, 255, t);
            // play triangle
            const s = dr * 0.55, cx = 0.5 + s * 0.15;
            const tx = u - cx, ty = v - 0.5;
            if (tx > -s * 0.55 && tx < s * 0.75 && Math.abs(ty) < (s * 0.75 - tx) * 0.7) { cr = 255; cg = 255; cb = 255; }
          }
          r += cr; g += cg; b += cb; a += 255;
        }
      const n = S * S, o = y * (size * 4 + 1) + 1 + x * 4;
      const cov = a / 255 / n;
      px[o] = cov ? r / (a / 255) : 0; px[o + 1] = cov ? g / (a / 255) : 0; px[o + 2] = cov ? b / (a / 255) : 0; px[o + 3] = Math.round(cov * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(px)), chunk("IEND", Buffer.alloc(0))]);
}
const out = process.argv[2];
writeFileSync(`${out}/icon-192.png`, png(192, false));
writeFileSync(`${out}/icon-512.png`, png(512, false));
writeFileSync(`${out}/maskable-512.png`, png(512, true));
writeFileSync(`${out}/apple-touch-icon.png`, png(180, true));
writeFileSync(`${out}/badge-96.png`, png(96, false));
console.log("icons written");
