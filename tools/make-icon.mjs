/**
 * Generates the ArcadeVerse app icon as a PNG, with no image dependencies.
 *
 * Draws a neon arcade cabinet on a dark rounded square, then encodes the raw
 * pixels through Node's zlib as a minimal PNG.
 *
 *   node tools/make-icon.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SIZE = 512;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const px = new Uint8Array(SIZE * SIZE * 4);

const set = (x, y, r, g, b, a = 255) => {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  // Simple source-over so glows can be layered.
  const sa = a / 255;
  px[i] = px[i] * (1 - sa) + r * sa;
  px[i + 1] = px[i + 1] * (1 - sa) + g * sa;
  px[i + 2] = px[i + 2] * (1 - sa) + b * sa;
  px[i + 3] = Math.max(px[i + 3], a);
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function roundedRect(x0, y0, w, h, radius, paint) {
  for (let y = Math.floor(y0); y < y0 + h; y++) {
    for (let x = Math.floor(x0); x < x0 + w; x++) {
      const dx = Math.max(x0 + radius - x, x - (x0 + w - radius), 0);
      const dy = Math.max(y0 + radius - y, y - (y0 + h - radius), 0);
      if (dx * dx + dy * dy > radius * radius) continue;
      paint(x, y);
    }
  }
}

/* Background: rounded square with a vertical gradient. */
roundedRect(0, 0, SIZE, SIZE, 96, (x, y) => {
  const t = y / SIZE;
  set(x, y, 10 + t * 18, 4 + t * 6, 26 + t * 30, 255);
});

/* Corner glows. */
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const d1 = Math.hypot(x - SIZE * 0.2, y - SIZE * 0.15) / (SIZE * 0.75);
    const d2 = Math.hypot(x - SIZE * 0.85, y - SIZE * 0.9) / (SIZE * 0.8);
    const a1 = clamp(1 - d1, 0, 1) ** 2 * 90;
    const a2 = clamp(1 - d2, 0, 1) ** 2 * 80;
    if (px[(y * SIZE + x) * 4 + 3] === 0) continue;
    if (a1 > 1) set(x, y, 0, 229, 255, a1);
    if (a2 > 1) set(x, y, 255, 47, 208, a2);
  }
}

/* Cabinet body. */
const bodyX = SIZE * 0.24;
const bodyY = SIZE * 0.16;
const bodyW = SIZE * 0.52;
const bodyH = SIZE * 0.68;
roundedRect(bodyX, bodyY, bodyW, bodyH, 34, (x, y) => set(x, y, 24, 18, 52, 255));

/* Marquee. */
roundedRect(bodyX + 18, bodyY + 16, bodyW - 36, SIZE * 0.075, 12, (x, y) => set(x, y, 255, 47, 208, 255));

/* Screen. */
const scrX = bodyX + 26;
const scrY = bodyY + SIZE * 0.115;
const scrW = bodyW - 52;
const scrH = SIZE * 0.3;
roundedRect(scrX, scrY, scrW, scrH, 16, (x, y) => set(x, y, 4, 3, 14, 255));

/* A tiny "snake" on the screen, in the app's signature cyan. */
const cell = scrW / 9;
const segments = [[2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [5, 2], [6, 2]];
for (const [cx, cy] of segments) {
  roundedRect(scrX + cx * cell + 3, scrY + cy * cell + 3, cell - 6, cell - 6, 5, (x, y) => set(x, y, 0, 229, 255, 255));
}
/* Food pellet. */
const fx = scrX + 7.5 * cell;
const fy = scrY + 5.2 * cell;
for (let y = -cell; y <= cell; y++) {
  for (let x = -cell; x <= cell; x++) {
    if (Math.hypot(x, y) > cell * 0.34) continue;
    set(Math.round(fx + x), Math.round(fy + y), 180, 255, 57, 255);
  }
}

/* Control panel: joystick + two buttons. */
const panelY = scrY + scrH + SIZE * 0.055;
roundedRect(bodyX + 26, panelY, bodyW - 52, SIZE * 0.11, 14, (x, y) => set(x, y, 40, 30, 78, 255));
const jx = bodyX + 26 + (bodyW - 52) * 0.28;
const jy = panelY + SIZE * 0.055;
for (let y = -40; y <= 40; y++) {
  for (let x = -40; x <= 40; x++) {
    const d = Math.hypot(x, y);
    if (d < 15) set(Math.round(jx + x), Math.round(jy + y), 255, 60, 90, 255);
    else if (Math.abs(x) < 5 && y > 0 && y < 34) set(Math.round(jx + x), Math.round(jy + y), 200, 200, 220, 255);
  }
}
for (let i = 0; i < 2; i++) {
  const bx = bodyX + 26 + (bodyW - 52) * (0.6 + i * 0.2);
  for (let y = -16; y <= 16; y++) {
    for (let x = -16; x <= 16; x++) {
      if (Math.hypot(x, y) > 14) continue;
      const c = i === 0 ? [180, 255, 57] : [255, 201, 60];
      set(Math.round(bx + x), Math.round(jy + y), c[0], c[1], c[2], 255);
    }
  }
}

/* Cabinet outline glow. */
for (let pass = 1; pass <= 6; pass++) {
  const alpha = 40 - pass * 5;
  roundedRect(bodyX - pass, bodyY - pass, bodyW + pass * 2, bodyH + pass * 2, 34 + pass, (x, y) => {
    const insideX = x > bodyX + pass && x < bodyX + bodyW - pass;
    const insideY = y > bodyY + pass && y < bodyY + bodyH - pass;
    if (insideX && insideY) return;
    set(x, y, 0, 229, 255, alpha);
  });
}

/* ---------- PNG encoding ---------- */

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

// Each scanline is prefixed with filter type 0.
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0;
  Buffer.from(px.buffer, y * SIZE * 4, SIZE * 4).copy(raw, y * (SIZE * 4 + 1) + 1);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;   // bit depth
ihdr[9] = 6;   // colour type: RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

for (const out of [path.join(ROOT, 'src', 'assets', 'icon.png'), path.join(ROOT, 'build', 'icon.png')]) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, png);
  console.log(`wrote ${path.relative(ROOT, out)} (${(png.length / 1024).toFixed(1)} KB)`);
}
