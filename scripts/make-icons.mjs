// Writes the app icons (PNG) used by the web app manifest: a dark tile with
// three coloured bars, like a day of planned blocks. No image library needed.
// Usage: node scripts/make-icons.mjs
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const BG = [24, 24, 27];
const BARS = [
  [96, 165, 250],
  [244, 114, 182],
  [52, 211, 153],
];

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, maskable) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const pad = maskable ? 0.2 : 0.14; // maskable icons keep content in the middle 60%
  const r = size * 0.18;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let px = BG;
      // rounded tile for regular icons
      const cx = Math.min(x, size - 1 - x);
      const cy = Math.min(y, size - 1 - y);
      if (!maskable && cx < r && cy < r && (r - cx) ** 2 + (r - cy) ** 2 > r * r) px = [0, 0, 0];
      const lo = size * pad;
      const hi = size * (1 - pad);
      const bh = (hi - lo) / 3;
      const lens = [0.55, 0.85, 0.4];
      for (let i = 0; i < 3; i++) {
        const top = lo + i * bh + bh * 0.15;
        const bottom = lo + (i + 1) * bh - bh * 0.15;
        if (y >= top && y < bottom && x >= lo && x < lo + (hi - lo) * lens[i]) px = BARS[i];
      }
      raw.set(px, y * (size * 3 + 1) + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

writeFileSync("public/icon-192.png", png(192, false));
writeFileSync("public/icon-512.png", png(512, false));
writeFileSync("public/icon-maskable-512.png", png(512, true));
writeFileSync("public/apple-touch-icon.png", png(180, true));
console.log("icons written to public/");
