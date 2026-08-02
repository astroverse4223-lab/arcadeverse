/** Canvas drawing helpers shared by every game. */

import { TAU, clamp, withAlpha } from '../core/util.js';
import { state } from '../core/store.js';

export const bloomOn = () => state.settings.bloom !== false && state.settings.graphics !== 'low';

/** Rounded rectangle path (kept for older Chromium without roundRect). */
export function roundRect(ctx, x, y, w, h, r = 6) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, rad);
  else {
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
  return ctx;
}

export function fillRound(ctx, x, y, w, h, r, color) {
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
}

export function strokeRound(ctx, x, y, w, h, r, color, width = 2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  roundRect(ctx, x, y, w, h, r);
  ctx.stroke();
}

/** Filled shape with a neon halo. The halo is skipped on the low preset. */
export function glow(ctx, color, blur, drawFn) {
  if (bloomOn()) {
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    drawFn();
    ctx.restore();
  } else {
    drawFn();
  }
}

export function glowRect(ctx, x, y, w, h, color, { radius = 4, blur = 14 } = {}) {
  glow(ctx, color, blur, () => fillRound(ctx, x, y, w, h, radius, color));
}

export function circle(ctx, x, y, r, color, { blur = 0 } = {}) {
  const paint = () => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, TAU);
    ctx.fill();
  };
  if (blur) glow(ctx, color, blur, paint);
  else paint();
}

export function ring(ctx, x, y, r, color, width = 2, blur = 0) {
  const paint = () => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, TAU);
    ctx.stroke();
  };
  if (blur) glow(ctx, color, blur, paint);
  else paint();
}

export function line(ctx, x1, y1, x2, y2, color, width = 2, blur = 0) {
  const paint = () => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  if (blur) glow(ctx, color, blur, paint);
  else paint();
}

export function poly(ctx, points, color, { fill = true, width = 2, blur = 0, close = true } = {}) {
  const paint = () => {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    if (close) ctx.closePath();
    if (fill) { ctx.fillStyle = color; ctx.fill(); }
    else { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
  };
  if (blur) glow(ctx, color, blur, paint);
  else paint();
}

/**
 * Text with sensible defaults.
 * @param {object} o { size, font, color, align, baseline, blur, weight, alpha }
 */
export function text(ctx, str, x, y, o = {}) {
  const {
    size = 16, weight = 700, color = '#fff', align = 'center', baseline = 'middle',
    blur = 0, font = 'Segoe UI, system-ui, sans-serif', alpha = 1, stroke = null, strokeWidth = 4,
  } = o;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  if (stroke) {
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = stroke;
    ctx.lineJoin = 'round';
    ctx.strokeText(str, x, y);
  }
  if (blur && bloomOn()) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export function monoText(ctx, str, x, y, o = {}) {
  return text(ctx, str, x, y, { font: 'Cascadia Mono, Consolas, monospace', ...o });
}

/** Horizontal progress/health bar. */
export function bar(ctx, x, y, w, h, pct, color, bg = 'rgba(255,255,255,.14)') {
  fillRound(ctx, x, y, w, h, h / 2, bg);
  const filled = clamp(pct, 0, 1) * w;
  if (filled > 0) {
    glow(ctx, color, 10, () => fillRound(ctx, x, y, filled, h, h / 2, color));
  }
}

/** Vertical linear gradient between two colours. */
export function vGradient(ctx, x, y, w, h, top, bottom) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

export function radial(ctx, x, y, r, inner, outer) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** Background grid — used by most of the neon-styled games. */
export function grid(ctx, w, h, cell, color, offset = 0) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = ((offset % cell) + cell) % cell; x < w; x += cell) {
    ctx.moveTo(Math.floor(x) + 0.5, 0);
    ctx.lineTo(Math.floor(x) + 0.5, h);
  }
  for (let y = ((offset % cell) + cell) % cell; y < h; y += cell) {
    ctx.moveTo(0, Math.floor(y) + 0.5);
    ctx.lineTo(w, Math.floor(y) + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

/** Scanline overlay for the retro/CRT feel inside a game canvas. */
export function scanlines(ctx, w, h, alpha = 0.08, spacing = 3) {
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  for (let y = 0; y < h; y += spacing) ctx.fillRect(0, y, w, 1);
  ctx.restore();
}

/** Star field helper used by space-flavoured games. */
export function starfield(ctx, stars, w, h, dt, speed = 1) {
  ctx.save();
  for (const s of stars) {
    s.y += s.v * speed * dt;
    if (s.y > h) { s.y -= h; s.x = Math.random() * w; }
    ctx.globalAlpha = s.a;
    ctx.fillStyle = '#fff';
    ctx.fillRect(s.x, s.y, s.s, s.s);
  }
  ctx.restore();
}

export function makeStars(count, w, h) {
  return Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    v: 20 + Math.random() * 90,
    s: Math.random() < 0.8 ? 1 : 2,
    a: 0.25 + Math.random() * 0.65,
  }));
}

/** Soft vignette drawn inside the game canvas. */
export function vignette(ctx, w, h, strength = 0.55) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Shortcut for translucent fills without building strings at call sites. */
export const alpha = withAlpha;

/** Simple sprite-free "pixel character" used by several games. */
export function pixelFigure(ctx, x, y, size, color, frame = 0) {
  const p = size / 8;
  ctx.fillStyle = color;
  // head
  ctx.fillRect(x - p * 1.5, y - p * 4, p * 3, p * 3);
  // body
  ctx.fillRect(x - p, y - p, p * 2, p * 3);
  // legs alternate with the animation frame
  const swing = frame % 2 === 0 ? 1 : -1;
  ctx.fillRect(x - p * 1.6, y + p * 2, p * 1.2, p * 2 * (swing > 0 ? 1 : 0.7));
  ctx.fillRect(x + p * 0.4, y + p * 2, p * 1.2, p * 2 * (swing > 0 ? 0.7 : 1));
  // arms
  ctx.fillRect(x - p * 2.4, y - p, p, p * 2.2);
  ctx.fillRect(x + p * 1.4, y - p, p, p * 2.2);
}
