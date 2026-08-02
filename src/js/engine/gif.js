/**
 * Minimal animated-GIF encoder (GIF89a + LZW).
 *
 * Uses a fixed 216-colour web-safe cube plus a 40-step grey ramp, which
 * quantises with a direct index calculation — no palette search per pixel, so
 * encoding a few hundred frames stays fast enough to run on the main thread
 * between animation frames.
 */

const CUBE = 6;
const GREYS = 40;

/** Build the global colour table once and reuse it. */
const PALETTE = (() => {
  const table = new Uint8Array(256 * 3);
  let i = 0;
  for (let r = 0; r < CUBE; r++) {
    for (let g = 0; g < CUBE; g++) {
      for (let b = 0; b < CUBE; b++) {
        table[i++] = Math.round((r * 255) / (CUBE - 1));
        table[i++] = Math.round((g * 255) / (CUBE - 1));
        table[i++] = Math.round((b * 255) / (CUBE - 1));
      }
    }
  }
  for (let k = 0; k < GREYS; k++) {
    const v = Math.round((k * 255) / (GREYS - 1));
    table[i++] = v; table[i++] = v; table[i++] = v;
  }
  return table;
})();

const CUBE_COUNT = CUBE * CUBE * CUBE; // 216

function quantize(r, g, b) {
  // Near-grey pixels look much better on the dedicated ramp.
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx - mn < 16) {
    return CUBE_COUNT + Math.min(GREYS - 1, Math.round((((r + g + b) / 3) * (GREYS - 1)) / 255));
  }
  const ri = Math.round((r * (CUBE - 1)) / 255);
  const gi = Math.round((g * (CUBE - 1)) / 255);
  const bi = Math.round((b * (CUBE - 1)) / 255);
  return ri * CUBE * CUBE + gi * CUBE + bi;
}

class ByteWriter {
  constructor() { this.chunks = []; this.buf = new Uint8Array(65536); this.len = 0; }
  byte(v) {
    if (this.len === this.buf.length) { this.chunks.push(this.buf); this.buf = new Uint8Array(65536); this.len = 0; }
    this.buf[this.len++] = v & 0xff;
  }
  bytes(arr) { for (let i = 0; i < arr.length; i++) this.byte(arr[i]); }
  short(v) { this.byte(v); this.byte(v >> 8); }
  string(s) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); }
  finish() {
    this.chunks.push(this.buf.subarray(0, this.len));
    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of this.chunks) { out.set(c, off); off += c.length; }
    return out;
  }
}

/** LZW-compress one frame's index buffer into GIF sub-blocks. */
function lzwEncode(indices, out) {
  const minCodeSize = 8;
  out.byte(minCodeSize);

  const clearCode = 1 << minCodeSize;      // 256
  const eoiCode = clearCode + 1;           // 257
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  let dict = new Map();
  const block = new Uint8Array(255);
  let blockLen = 0;
  let bitBuffer = 0;
  let bitCount = 0;

  const flushBlock = () => {
    if (blockLen === 0) return;
    out.byte(blockLen);
    for (let i = 0; i < blockLen; i++) out.byte(block[i]);
    blockLen = 0;
  };

  const writeCode = (code) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      block[blockLen++] = bitBuffer & 0xff;
      bitBuffer >>= 8;
      bitCount -= 8;
      if (blockLen === 255) flushBlock();
    }
  };

  const resetDict = () => {
    dict = new Map();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  writeCode(clearCode);
  resetDict();

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    writeCode(prefix);
    if (nextCode < 4096) {
      dict.set(key, nextCode++);
      if (nextCode - 1 === (1 << codeSize) && codeSize < 12) codeSize++;
    } else {
      writeCode(clearCode);
      resetDict();
    }
    prefix = k;
  }
  writeCode(prefix);
  writeCode(eoiCode);

  if (bitCount > 0) {
    block[blockLen++] = bitBuffer & 0xff;
    if (blockLen === 255) flushBlock();
  }
  flushBlock();
  out.byte(0); // block terminator
}

export class GifEncoder {
  /**
   * @param {number} width
   * @param {number} height
   * @param {number} delayMs frame delay
   */
  constructor(width, height, delayMs = 80) {
    this.width = width;
    this.height = height;
    this.delay = Math.max(2, Math.round(delayMs / 10)); // GIF delay is in 1/100 s
    this.out = new ByteWriter();
    this.frames = 0;
    this.writeHeader();
  }

  writeHeader() {
    const o = this.out;
    o.string('GIF89a');
    o.short(this.width);
    o.short(this.height);
    o.byte(0xf7);  // global colour table, 256 entries, 8 bits per channel
    o.byte(0);     // background index
    o.byte(0);     // pixel aspect ratio
    o.bytes(PALETTE);

    // Netscape application extension — loop forever.
    o.byte(0x21); o.byte(0xff); o.byte(11);
    o.string('NETSCAPE2.0');
    o.byte(3); o.byte(1); o.short(0);
    o.byte(0);
  }

  /** @param {ImageData} imageData full-frame RGBA at the encoder's dimensions */
  addFrame(imageData) {
    const { data } = imageData;
    const n = this.width * this.height;
    const indices = new Uint8Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      indices[i] = quantize(data[p], data[p + 1], data[p + 2]);
    }

    const o = this.out;
    // Graphic control extension
    o.byte(0x21); o.byte(0xf9); o.byte(4);
    o.byte(0x04);            // disposal: do not dispose, no transparency
    o.short(this.delay);
    o.byte(0);
    o.byte(0);

    // Image descriptor
    o.byte(0x2c);
    o.short(0); o.short(0);
    o.short(this.width); o.short(this.height);
    o.byte(0);

    lzwEncode(indices, o);
    this.frames++;
  }

  finish() {
    this.out.byte(0x3b); // trailer
    return this.out.finish();
  }
}

/**
 * Capture a canvas to an animated GIF.
 * Frames are grabbed on a timer and scaled through an offscreen canvas so the
 * output stays a sane size.
 *
 * @returns {{ stop: () => Promise<Uint8Array>, frames: () => number }}
 */
export function captureGif(sourceCanvas, { fps = 12, maxSeconds = 8, maxWidth = 480 } = {}) {
  const scale = Math.min(1, maxWidth / sourceCanvas.width);
  const w = Math.max(2, Math.round(sourceCanvas.width * scale));
  const h = Math.max(2, Math.round(sourceCanvas.height * scale));

  const scratch = document.createElement('canvas');
  scratch.width = w;
  scratch.height = h;
  const sctx = scratch.getContext('2d', { willReadFrequently: true });

  const encoder = new GifEncoder(w, h, 1000 / fps);
  let stopped = false;
  let count = 0;
  const maxFrames = Math.ceil(fps * maxSeconds);

  const timer = setInterval(() => {
    if (stopped || count >= maxFrames) return;
    sctx.drawImage(sourceCanvas, 0, 0, w, h);
    encoder.addFrame(sctx.getImageData(0, 0, w, h));
    count++;
    if (count >= maxFrames) stop();
  }, 1000 / fps);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
  }

  return {
    frames: () => count,
    stop: async () => {
      stop();
      return encoder.finish();
    },
  };
}
