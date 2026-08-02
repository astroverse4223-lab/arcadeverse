/**
 * Visual effects: a reusable particle system for games, plus the app-wide
 * overlay layer (confetti, fireworks, floating text, shake, flash, toasts).
 */

import { bus, EV } from './bus.js';
import { state } from './store.js';
import { onTick } from './ticker.js';
import { el, rand, randInt, pick, clamp, TAU } from './util.js';

/* ------------------------------------------------------------------ *
 * ParticleSystem — pooled, allocation-free in steady state            *
 * ------------------------------------------------------------------ */

export class ParticleSystem {
  constructor(max = 900) {
    this.max = max;
    this.pool = new Array(max);
    this.count = 0;
    for (let i = 0; i < max; i++) {
      this.pool[i] = {
        x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1,
        size: 2, color: '#fff', gravity: 0, drag: 1, shape: 'circle',
        rot: 0, vrot: 0, glow: false, fade: true, shrink: true,
      };
    }
  }

  get density() { return clamp(state.settings.particles ?? 1, 0, 1.5); }

  spawn(opts) {
    if (this.count >= this.max) return null;
    const p = this.pool[this.count++];
    p.x = opts.x ?? 0;
    p.y = opts.y ?? 0;
    p.vx = opts.vx ?? 0;
    p.vy = opts.vy ?? 0;
    p.maxLife = p.life = opts.life ?? 0.6;
    p.size = opts.size ?? 3;
    p.color = opts.color ?? '#fff';
    p.gravity = opts.gravity ?? 0;
    p.drag = opts.drag ?? 0.98;
    p.shape = opts.shape ?? 'circle';
    p.rot = opts.rot ?? 0;
    p.vrot = opts.vrot ?? 0;
    p.glow = opts.glow ?? false;
    p.fade = opts.fade !== false;
    p.shrink = opts.shrink !== false;
    return p;
  }

  /** Radial burst — the workhorse for hits, pickups and deaths. */
  burst(x, y, count, opts = {}) {
    const n = Math.round(count * this.density);
    for (let i = 0; i < n; i++) {
      const a = opts.angle !== undefined ? opts.angle + rand(-(opts.spread ?? 0.6), opts.spread ?? 0.6) : rand(TAU);
      const speed = rand(opts.speedMin ?? 40, opts.speedMax ?? 200);
      this.spawn({
        ...opts,
        x: x + rand(-(opts.jitter ?? 0), opts.jitter ?? 0),
        y: y + rand(-(opts.jitter ?? 0), opts.jitter ?? 0),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: rand((opts.life ?? 0.6) * 0.6, (opts.life ?? 0.6) * 1.3),
        size: rand((opts.size ?? 3) * 0.6, (opts.size ?? 3) * 1.4),
        color: Array.isArray(opts.color) ? pick(opts.color) : (opts.color ?? '#fff'),
        vrot: rand(-8, 8),
      });
    }
  }

  /** Directional trail — one or two particles per call, cheap enough per-frame. */
  trail(x, y, opts = {}) {
    if (Math.random() > this.density * 0.9) return;
    this.spawn({
      x, y,
      vx: rand(-14, 14) + (opts.vx ?? 0),
      vy: rand(-14, 14) + (opts.vy ?? 0),
      life: opts.life ?? 0.35,
      size: opts.size ?? 2.4,
      color: Array.isArray(opts.color) ? pick(opts.color) : (opts.color ?? '#fff'),
      drag: 0.9,
      glow: opts.glow ?? true,
    });
  }

  update(dt) {
    for (let i = 0; i < this.count; i++) {
      const p = this.pool[i];
      p.life -= dt;
      if (p.life <= 0) {
        // Swap-remove keeps the live range contiguous with no allocation.
        this.pool[i] = this.pool[this.count - 1];
        this.pool[this.count - 1] = p;
        this.count--;
        i--;
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= p.drag ** (dt * 60);
      p.vy *= p.drag ** (dt * 60);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }
  }

  draw(ctx) {
    const glowOn = state.settings.bloom !== false;
    ctx.save();
    for (let i = 0; i < this.count; i++) {
      const p = this.pool[i];
      const t = p.life / p.maxLife;
      ctx.globalAlpha = p.fade ? clamp(t, 0, 1) : 1;
      ctx.fillStyle = p.color;
      if (p.glow && glowOn) {
        ctx.shadowBlur = p.size * 3;
        ctx.shadowColor = p.color;
      } else {
        ctx.shadowBlur = 0;
      }
      const s = p.shrink ? p.size * (0.35 + t * 0.65) : p.size;
      if (p.shape === 'rect') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-s, -s * 0.6, s * 2, s * 1.2);
        ctx.restore();
      } else if (p.shape === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, s * 0.5);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.02, p.y - p.vy * 0.02);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, s, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  clear() { this.count = 0; }
}

/* ------------------------------------------------------------------ *
 * App-wide overlay effects                                            *
 * ------------------------------------------------------------------ */

let overlayCanvas = null;
let octx = null;
const overlay = new ParticleSystem(1400);
let shakeTimer = 0;

export function initFx() {
  overlayCanvas = el('canvas#fx-canvas');
  document.body.appendChild(overlayCanvas);
  octx = overlayCanvas.getContext('2d');
  resizeOverlay();
  window.addEventListener('resize', resizeOverlay);

  onTick((dt) => {
    if (shakeTimer > 0) shakeTimer -= dt;
    if (overlay.count === 0) {
      if (octx.__dirty) { octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height); octx.__dirty = false; }
      return;
    }
    overlay.update(dt);
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    octx.scale(dpr(), dpr());
    overlay.draw(octx);
    octx.__dirty = true;
  }, 100);

  bus.on(EV.CONFETTI, (opts) => confetti(opts));
  bus.on(EV.SHAKE, (level) => shake(level));
  bus.on(EV.FLASH, (color) => flash(color));
  bus.on(EV.FLOAT, (opts) => floatText(opts.text, opts.x, opts.y, opts.color));
  bus.on(EV.TOAST, (opts) => toast(opts));
}

const dpr = () => clamp(window.devicePixelRatio || 1, 1, state.settings.graphics === 'low' ? 1 : 2);

function resizeOverlay() {
  if (!overlayCanvas) return;
  overlayCanvas.width = Math.floor(window.innerWidth * dpr());
  overlayCanvas.height = Math.floor(window.innerHeight * dpr());
  overlayCanvas.style.width = `${window.innerWidth}px`;
  overlayCanvas.style.height = `${window.innerHeight}px`;
}

export function confetti({ x = window.innerWidth / 2, y = window.innerHeight * 0.3, count = 140, colors } = {}) {
  const palette = colors || ['#ff2fd0', '#00e5ff', '#b4ff39', '#ffc93c', '#ffffff', '#ff6b6b'];
  const n = Math.round(count * clamp(state.settings.particles ?? 1, 0, 1.5));
  for (let i = 0; i < n; i++) {
    overlay.spawn({
      x: x + rand(-140, 140),
      y: y + rand(-40, 40),
      vx: rand(-320, 320),
      vy: rand(-520, -120),
      life: rand(1.4, 2.8),
      size: rand(3, 7),
      color: pick(palette),
      gravity: 620,
      drag: 0.985,
      shape: 'rect',
      vrot: rand(-12, 12),
    });
  }
}

export function fireworks(bursts = 5) {
  for (let b = 0; b < bursts; b++) {
    setTimeout(() => {
      const x = rand(window.innerWidth * 0.15, window.innerWidth * 0.85);
      const y = rand(window.innerHeight * 0.15, window.innerHeight * 0.55);
      const hue = randInt(360);
      overlay.burst(x, y, 90, {
        color: [`hsl(${hue},100%,65%)`, `hsl(${(hue + 40) % 360},100%,70%)`, '#fff'],
        speedMin: 90, speedMax: 420, life: 1.5, size: 3.2, gravity: 260, glow: true, drag: 0.96,
      });
    }, b * 260);
  }
}

export function shake(level = 1) {
  const strength = clamp(state.settings.screenShake ?? 1, 0, 2);
  if (strength <= 0 || state.settings.reducedMotion) return;
  const lvl = clamp(Math.round(level * strength), 1, 3);
  const body = document.body;
  body.classList.remove('shake-1', 'shake-2', 'shake-3');
  void body.offsetWidth; // restart the animation
  body.classList.add(`shake-${lvl}`);
  shakeTimer = 0.5;
  setTimeout(() => body.classList.remove(`shake-${lvl}`), 460);
}

export function flash(color = '#fff') {
  if (state.settings.reducedMotion) return;
  const node = document.getElementById('screen-flash');
  if (!node) return;
  node.style.background = color;
  node.classList.remove('go');
  void node.offsetWidth;
  node.classList.add('go');
}

export function floatText(text, x, y, color) {
  const root = document.getElementById('fx-root');
  if (!root) return;
  const node = el('div.float-text', { text, style: { left: `${x}px`, top: `${y}px`, color: color || 'var(--neon-3)' } });
  root.appendChild(node);
  setTimeout(() => node.remove(), 1200);
}

/* ---------- Toasts ---------- */

const toastQueue = [];
let toastShowing = 0;

export function toast({ title, body = '', icon = '✨', kind = '', duration = 3400 } = {}) {
  toastQueue.push({ title, body, icon, kind, duration });
  drainToasts();
}

function drainToasts() {
  const root = document.getElementById('toasts');
  if (!root || toastShowing >= 4 || toastQueue.length === 0) return;
  const t = toastQueue.shift();
  toastShowing++;

  const node = el(`div.toast${t.kind ? `.${t.kind}` : ''}`, null, [
    el('div.icon', { text: t.icon }),
    el('div.body', null, [el('b', { text: t.title }), t.body ? el('small', { text: t.body }) : null]),
  ]);
  root.appendChild(node);

  setTimeout(() => {
    node.classList.add('out');
    setTimeout(() => {
      node.remove();
      toastShowing--;
      drainToasts();
    }, 320);
  }, t.duration);

  drainToasts();
}

/* ---------- Level-up + cheat banners ---------- */

export function levelUpBanner(level) {
  const node = el('div.levelup', null, [
    el('div.t', { text: 'Level Up' }),
    el('div.n', { text: String(level) }),
  ]);
  document.body.appendChild(node);
  confetti({ y: window.innerHeight * 0.28, count: 180 });
  setTimeout(() => node.remove(), 2700);
}

export function cheatBanner(text) {
  const node = el('div.cheat-banner', { text });
  document.body.appendChild(node);
  setTimeout(() => node.remove(), 2500);
}

/** Weather particles for the menu background are handled in background.js. */
export const overlayParticles = overlay;
