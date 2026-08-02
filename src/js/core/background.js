/**
 * The animated menu backdrop: perspective neon grid, starfields, light beams,
 * drifting particles, weather and time-of-day lighting.
 *
 * Everything scales off the graphics preset so the low preset stays cheap on
 * integrated GPUs while ultra still looks like a showcase.
 */

import { state } from './store.js';
import { onTick } from './ticker.js';
import { rand, randInt, clamp, TAU, currentSeason } from './util.js';
import { sfx } from './audio.js';

let canvas = null;
let ctx = null;
let W = 0, H = 0, DPR = 1;
let time = 0;

const stars = [];
const floaters = [];
const weather = [];
const bats = [];
let lightning = 0;
let lightningNext = rand(8, 20);

const QUALITY = { low: 0.35, medium: 0.65, high: 1, ultra: 1.5 };

export function initBackground() {
  canvas = document.getElementById('bg-canvas');
  if (!canvas) return;
  ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
  resize();
  window.addEventListener('resize', resize);
  seed();
  onTick(tick, -50);
}

function quality() {
  return QUALITY[state.settings.graphics] ?? 1;
}

function resize() {
  if (!canvas) return;
  DPR = clamp(window.devicePixelRatio || 1, 1, state.settings.graphics === 'low' ? 1 : 1.75);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.floor(W * DPR);
  canvas.height = Math.floor(H * DPR);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  seed();
}

function seed() {
  const q = quality();
  stars.length = 0;
  const starCount = Math.round(220 * q);
  for (let i = 0; i < starCount; i++) {
    stars.push({
      x: rand(W), y: rand(H), z: rand(0.2, 1),
      size: rand(0.6, 2.1), twinkle: rand(TAU), speed: rand(2, 16),
    });
  }

  floaters.length = 0;
  const floatCount = Math.round(46 * q * clamp(state.settings.particles ?? 1, 0, 1.5));
  for (let i = 0; i < floatCount; i++) {
    floaters.push({
      x: rand(W), y: rand(H),
      vx: rand(-14, 14), vy: rand(-26, -6),
      size: rand(1.4, 3.6), hue: rand(1), life: rand(TAU),
    });
  }

  bats.length = 0;
  for (let i = 0; i < Math.round(7 * q); i++) {
    bats.push({ x: rand(W), y: rand(H * 0.55), vx: rand(30, 90) * (Math.random() < 0.5 ? -1 : 1), phase: rand(TAU), scale: rand(0.6, 1.3) });
  }

  weather.length = 0;
}

/** Which visual mode the current theme + season implies. */
function mode() {
  const override = state.settings.seasonalOverride;
  const theme = document.documentElement.dataset.theme || 'cyberpunk';
  if (override && override !== 'auto' && override !== 'off') return override;
  if (['halloween', 'christmas', 'space', 'crt', 'pixel', 'retro', 'synthwave', 'midnight', 'contrast'].includes(theme)) return theme;
  return 'cyberpunk';
}

function weatherKind() {
  if (state.settings.weather === false) return null;
  const m = mode();
  if (m === 'christmas') return 'snow';
  if (m === 'halloween') return 'rain';
  const season = state.settings.seasonalOverride === 'off' ? null : currentSeason();
  if (season === 'christmas') return 'snow';
  if (season === 'halloween') return 'rain';
  return null;
}

/** Time-of-day tint — mornings are warmer, small hours are colder. */
function daylight() {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  const noon = 1 - Math.abs(h - 13) / 13;
  return clamp(noon, 0, 1);
}

function themeColor(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

let cachedColors = { at: 0, c1: '#00e5ff', c2: '#ff2fd0', c3: '#b4ff39' };
function colors() {
  if (performance.now() - cachedColors.at > 1000) {
    cachedColors = {
      at: performance.now(),
      c1: themeColor('--neon-1', '#00e5ff'),
      c2: themeColor('--neon-2', '#ff2fd0'),
      c3: themeColor('--neon-3', '#b4ff39'),
    };
  }
  return cachedColors;
}

/* ------------------------------------------------------------------ */

function tick(dt) {
  if (!ctx) return;
  if (state.settings.backgroundFx === false) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }

  time += dt;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const m = mode();
  const { c1, c2, c3 } = colors();
  const light = daylight();

  drawNebula(m, c1, c2, light);

  if (m === 'space' || m === 'midnight' || m === 'christmas' || m === 'contrast') drawStars(dt, c1);
  if (m === 'cyberpunk' || m === 'synthwave' || m === 'retro' || m === 'crt' || m === 'pixel') drawGrid(dt, m, c1, c2);
  if (m === 'space') drawPlanet(c2);
  if (m === 'halloween') drawMoonAndBats(dt, c1);

  if (state.settings.graphics !== 'low') drawBeams(c1, c2);
  drawFloaters(dt, c1, c2, c3);
  drawWeather(dt, m);
  drawLightning(dt, m);
}

function drawNebula(m, c1, c2, light) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  const topAlpha = 0.16 + light * 0.06;
  g.addColorStop(0, withA(c1, topAlpha * 0.5));
  g.addColorStop(0.55, 'rgba(0,0,0,0)');
  g.addColorStop(1, withA(c2, 0.1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  if (m === 'space' || m === 'synthwave') {
    const t = time * 0.06;
    for (let i = 0; i < 2; i++) {
      const cx = W * (0.3 + 0.4 * i) + Math.sin(t + i) * W * 0.08;
      const cy = H * (0.35 + 0.2 * i) + Math.cos(t * 1.3 + i) * H * 0.06;
      const r = Math.min(W, H) * (0.5 + i * 0.2);
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, withA(i ? c2 : c1, 0.1));
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }
  }
}

function drawStars(dt, c1) {
  ctx.save();
  for (const s of stars) {
    s.twinkle += dt * 2.2 * s.z;
    s.y += s.speed * s.z * dt * 0.12;
    if (s.y > H) { s.y = -2; s.x = rand(W); }
    const a = 0.35 + Math.sin(s.twinkle) * 0.35 + s.z * 0.25;
    ctx.globalAlpha = clamp(a, 0.05, 1);
    ctx.fillStyle = s.z > 0.85 ? c1 : '#ffffff';
    ctx.fillRect(s.x, s.y, s.size, s.size);
  }
  ctx.restore();
}

function drawGrid(dt, m, c1, c2) {
  const horizon = H * 0.62;
  const speed = m === 'crt' ? 0.35 : 0.6;
  const offset = (time * speed) % 1;

  ctx.save();
  ctx.lineWidth = 1;

  // Horizon sun / glow line
  const sunG = ctx.createLinearGradient(0, horizon - 120, 0, horizon);
  sunG.addColorStop(0, withA(c2, 0));
  sunG.addColorStop(1, withA(c2, 0.35));
  ctx.fillStyle = sunG;
  ctx.fillRect(0, horizon - 120, W, 120);

  ctx.strokeStyle = withA(c1, 0.9);
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  ctx.lineTo(W, horizon);
  ctx.stroke();

  // Receding horizontal lines
  const rows = state.settings.graphics === 'low' ? 12 : 20;
  for (let i = 0; i < rows; i++) {
    const t = (i + offset) / rows;
    const y = horizon + (H - horizon) * t * t;
    if (y > H) continue;
    ctx.globalAlpha = clamp(0.5 - t * 0.42, 0.04, 0.5);
    ctx.strokeStyle = c1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Vanishing-point verticals
  const cols = state.settings.graphics === 'low' ? 14 : 26;
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = c2;
  for (let i = -cols; i <= cols; i++) {
    const x = W / 2 + i * (W / cols) * 0.9;
    ctx.beginPath();
    ctx.moveTo(W / 2, horizon);
    ctx.lineTo(x * 2 - W / 2, H);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlanet(c2) {
  const cx = W * 0.82;
  const cy = H * 0.24;
  const r = Math.min(W, H) * 0.11;
  ctx.save();
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
  g.addColorStop(0, withA(c2, 0.85));
  g.addColorStop(0.7, withA(c2, 0.22));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = withA(c2, 0.35);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 1.9, r * 0.34, -0.42, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawMoonAndBats(dt, c1) {
  const cx = W * 0.84, cy = H * 0.2, r = Math.min(W, H) * 0.08;
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.4);
  g.addColorStop(0, 'rgba(255,235,190,0.85)');
  g.addColorStop(0.25, 'rgba(255,220,150,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 2.4, 0, TAU);
  ctx.fill();

  ctx.fillStyle = withA(c1, 0.85);
  for (const b of bats) {
    b.x += b.vx * dt;
    b.phase += dt * 9;
    if (b.x < -40) b.x = W + 40;
    if (b.x > W + 40) b.x = -40;
    const flap = Math.sin(b.phase) * 5 * b.scale;
    const s = 8 * b.scale;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.quadraticCurveTo(b.x - s, b.y - flap - s * 0.5, b.x - s * 2, b.y + 1);
    ctx.quadraticCurveTo(b.x - s, b.y + 2, b.x, b.y + s * 0.4);
    ctx.quadraticCurveTo(b.x + s, b.y + 2, b.x + s * 2, b.y + 1);
    ctx.quadraticCurveTo(b.x + s, b.y - flap - s * 0.5, b.x, b.y);
    ctx.fill();
  }
  ctx.restore();
}

function drawBeams(c1, c2) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const a = time * (0.11 + i * 0.05) + i * 2.1;
    const x = W / 2 + Math.cos(a) * W * 0.36;
    const w = 130 + Math.sin(a * 1.6) * 70;
    const g = ctx.createLinearGradient(x, 0, x + w * 0.4, H);
    const col = i % 2 ? c2 : c1;
    g.addColorStop(0, withA(col, 0.12));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, 0);
    ctx.lineTo(x + w / 2, 0);
    ctx.lineTo(x + w * 1.4, H);
    ctx.lineTo(x - w * 0.6, H);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawFloaters(dt, c1, c2, c3) {
  const palette = [c1, c2, c3];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const f of floaters) {
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.life += dt;
    if (f.y < -10) { f.y = H + 10; f.x = rand(W); }
    if (f.x < -10) f.x = W + 10;
    if (f.x > W + 10) f.x = -10;
    const pulse = 0.5 + Math.sin(f.life * 1.8) * 0.5;
    const col = palette[(f.hue * palette.length) | 0];
    ctx.globalAlpha = 0.16 + pulse * 0.3;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.size * (0.7 + pulse * 0.5), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawWeather(dt, m) {
  const kind = weatherKind();
  if (!kind) { weather.length = 0; return; }

  const target = Math.round((kind === 'snow' ? 140 : 200) * quality() * clamp(state.settings.particles ?? 1, 0, 1.5));
  while (weather.length < target) {
    weather.push({
      x: rand(-40, W + 40), y: rand(-H, H),
      v: kind === 'snow' ? rand(30, 80) : rand(520, 900),
      drift: kind === 'snow' ? rand(-24, 24) : rand(-40, -10),
      size: kind === 'snow' ? rand(1.4, 3.4) : rand(6, 16),
      phase: rand(TAU),
    });
  }
  while (weather.length > target) weather.pop();

  ctx.save();
  if (kind === 'snow') {
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    for (const p of weather) {
      p.phase += dt * 1.6;
      p.y += p.v * dt;
      p.x += (p.drift + Math.sin(p.phase) * 22) * dt;
      if (p.y > H + 6) { p.y = -6; p.x = rand(-40, W + 40); }
      ctx.globalAlpha = 0.35 + Math.sin(p.phase) * 0.25;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, TAU);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = 'rgba(180,220,255,0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const p of weather) {
      p.y += p.v * dt;
      p.x += p.drift * dt;
      if (p.y > H + 20) { p.y = -20; p.x = rand(-40, W + 40); }
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + p.drift * 0.02, p.y + p.size);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawLightning(dt, m) {
  if (m !== 'halloween' || state.settings.weather === false) return;
  lightningNext -= dt;
  if (lightningNext <= 0) {
    lightning = 0.5;
    lightningNext = rand(10, 26);
    if (state.settings.sfxVolume > 0) setTimeout(() => sfx('thunder'), 400);
  }
  if (lightning > 0) {
    lightning -= dt * 2.4;
    const a = clamp(lightning, 0, 1) * (Math.random() > 0.4 ? 1 : 0.3);
    ctx.fillStyle = `rgba(200,220,255,${a * 0.32})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/* ---------- helpers ---------- */

function withA(color, a) {
  const c = color.trim();
  if (c.startsWith('#')) {
    const hex = c.length === 4
      ? c.slice(1).split('').map((ch) => ch + ch).join('')
      : c.slice(1);
    const n = parseInt(hex, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  if (c.startsWith('rgb')) return c.replace(/rgba?\(([^)]+)\)/, (_, inner) => {
    const parts = inner.split(',').slice(0, 3).join(',');
    return `rgba(${parts}, ${a})`;
  });
  return c;
}

export function refreshBackground() {
  cachedColors.at = 0;
  seed();
}
