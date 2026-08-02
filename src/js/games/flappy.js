/**
 * Flap Rush — one-button flyer with five worlds, variable gravity and
 * randomised obstacle patterns.
 */

import { text, circle, roundRect, vGradient, poly, ring } from '../engine/draw.js';
import { getItem } from '../data/items.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 900, height: 620, music: 'retro-quest',
  touch: { tap: 'action', hint: 'Tap anywhere to flap', landscape: false },
};

const WORLDS = {
  day: { sky: ['#2b6cb0', '#90cdf4'], ground: '#2f855a', pipe: '#38a169', accent: '#f6e05e', particles: '#ffffff', gravity: 1750, lift: -520 },
  night: { sky: ['#0b1030', '#1a2a6c'], ground: '#12203a', pipe: '#4c51bf', accent: '#faf089', particles: '#fef08a', gravity: 1750, lift: -520 },
  halloween: { sky: ['#140a1c', '#3d1a4a'], ground: '#241030', pipe: '#7b2d8e', accent: '#ff8a1e', particles: '#ff8a1e', gravity: 1820, lift: -530 },
  winter: { sky: ['#1e3a5f', '#a8d8ff'], ground: '#e2eaf5', pipe: '#7fb2d9', accent: '#ffffff', particles: '#ffffff', gravity: 1620, lift: -500 },
  space: { sky: ['#05030f', '#1a1040'], ground: '#160f2e', pipe: '#7b5cff', accent: '#7dfce0', particles: '#c77dff', gravity: 900, lift: -390 },
  chaos: { sky: ['#2d0a2e', '#0a2e2d'], ground: '#1a1a2e', pipe: '#ff2fd0', accent: '#b4ff39', particles: '#ffffff', gravity: 1750, lift: -520 },
};

export function create(api) {
  const world = WORLDS[api.mode] || WORLDS.day;
  const birdItem = getItem(api.equipped.bird);
  const birdColor = birdItem?.color || '#ffd93d';
  const trail = getItem(api.equipped.trail);

  const GROUND_H = 78;
  const GAP_BASE = api.mode === 'space' ? 210 : 185;

  let bird, pipes, spawnX, scrollSpeed, gravity, lift, alive, started;
  let cleanRun, passed, backdrop, flashTimer, gravityFlipTimer, gapDrift;

  reset();

  function reset() {
    bird = { x: api.W * 0.28, y: api.H / 2, vy: 0, rot: 0, flapTime: 0, r: 15 };
    pipes = [];
    spawnX = api.W + 120;
    scrollSpeed = 210;
    gravity = world.gravity * (1 - api.assist * 0.08);
    lift = world.lift * (1 + api.assist * 0.03);
    alive = true;
    started = false;
    cleanRun = 0;
    passed = 0;
    flashTimer = 0;
    gravityFlipTimer = 0;
    gapDrift = 0;
    backdrop = Array.from({ length: 60 }, () => ({
      x: rand(api.W), y: rand(api.H - GROUND_H), s: rand(1, 3), v: rand(6, 26), p: rand(TAU),
    }));
    api.setStat('Pipes', 0);
  }

  function spawnPipe() {
    const difficulty = clamp(passed / 40, 0, 1);
    const gap = GAP_BASE - difficulty * 45 + api.assist * 18;
    const margin = 70;
    const centre = rand(margin + gap / 2, api.H - GROUND_H - margin - gap / 2);

    const pipe = {
      x: spawnX,
      gapY: centre,
      gap,
      w: 68,
      passed: false,
      // Movement patterns ramp in as you get further.
      move: api.mode === 'chaos' || (difficulty > 0.3 && chance(0.35)) ? rand(20, 55) * (chance(0.5) ? 1 : -1) : 0,
      phase: rand(TAU),
      spike: difficulty > 0.5 && chance(0.2),
    };
    pipes.push(pipe);
    spawnX += rand(230, 300) - difficulty * 40;
  }

  function flap() {
    if (!alive) return;
    started = true;
    bird.vy = lift;
    bird.flapTime = 0.18;
    api.sfx('jump');
    api.particles.burst(bird.x - 12, bird.y + 8, 6, {
      color: trail?.colors || [world.particles], speedMax: 90, life: 0.4, glow: true,
    });
  }

  function die(reason) {
    if (!alive) return;
    alive = false;
    api.tookDamage();
    api.sfx('hurt');
    api.shake(2);
    api.flash('#ff4d6d');
    api.particles.burst(bird.x, bird.y, 30, { color: [birdColor, '#fff'], speedMax: 260, life: 0.8, gravity: 700, glow: true });
    api.gameOver({ extra: { Pipes: passed, World: api.mode } });
  }

  return {
    update(dt) {
      if (!alive) return;

      for (const b of backdrop) {
        b.x -= b.v * dt;
        b.p += dt;
        if (b.x < -6) { b.x = api.W + 6; b.y = rand(api.H - GROUND_H); }
      }

      const flapPressed = api.input.pressed('action') || api.input.pressed('up') || api.input.mouse.justDown;
      if (flapPressed) flap();

      if (!started) {
        bird.y = api.H / 2 + Math.sin(api.elapsed * 3) * 12;
        return;
      }

      if (api.mode === 'chaos') {
        gravityFlipTimer -= dt;
        if (gravityFlipTimer <= 0) {
          gravityFlipTimer = rand(4, 9);
          gravity = world.gravity * rand(0.6, 1.5);
          lift = world.lift * rand(0.8, 1.15);
          api.float('gravity shift', api.W / 2, 80, api.colors.n3);
          api.sfx('blip');
        }
        gapDrift += dt;
      }

      bird.vy += gravity * dt;
      bird.y += bird.vy * dt;
      bird.rot = clamp(bird.vy / 900, -0.6, 1.3);
      bird.flapTime = Math.max(0, bird.flapTime - dt);

      if (trail?.colors) {
        api.particles.trail(bird.x - 14, bird.y, { color: trail.colors, size: 2.6, life: 0.4, vx: -60 });
      }

      scrollSpeed = 210 + Math.min(140, passed * 3.2);
      const dx = scrollSpeed * dt;
      spawnX -= dx;
      while (spawnX < api.W + 260) spawnPipe();

      for (const p of pipes) {
        p.x -= dx;
        if (p.move) {
          p.gapY += Math.sin(api.elapsed * 1.4 + p.phase) * p.move * dt * 3;
          p.gapY = clamp(p.gapY, 80 + p.gap / 2, api.H - GROUND_H - 80 - p.gap / 2);
        }
        if (!p.passed && p.x + p.w < bird.x) {
          p.passed = true;
          passed++;
          cleanRun++;
          api.addScore(10 + Math.floor(passed / 5) * 2);
          api.comboHit();
          api.setStat('Pipes', passed);
          api.sfx('blip');
          if (cleanRun === 20) bump('flappyClean', 20);
        }
      }
      pipes = pipes.filter((p) => p.x > -140);

      // Collisions
      if (bird.y + bird.r > api.H - GROUND_H) { bird.y = api.H - GROUND_H - bird.r; return die('ground'); }
      if (bird.y - bird.r < 0) { bird.y = bird.r; bird.vy = 0; }

      for (const p of pipes) {
        if (bird.x + bird.r < p.x || bird.x - bird.r > p.x + p.w) continue;
        const top = p.gapY - p.gap / 2;
        const bottom = p.gapY + p.gap / 2;
        if (bird.y - bird.r < top || bird.y + bird.r > bottom) return die('pipe');
      }

      api.musicIntensity(clamp(0.7 + passed / 40, 0.7, 1.3));
    },

    draw(ctx) {
      vGradient(ctx, 0, 0, api.W, api.H, world.sky[0], world.sky[1]);

      // Parallax specks: stars, snow, fireflies depending on world.
      ctx.save();
      for (const b of backdrop) {
        ctx.globalAlpha = api.mode === 'day' ? 0.25 : 0.5 + Math.sin(b.p) * 0.3;
        ctx.fillStyle = world.particles;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.s, 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      if (api.mode === 'night' || api.mode === 'halloween' || api.mode === 'space') {
        circle(ctx, api.W * 0.8, api.H * 0.18, 44, api.mode === 'halloween' ? '#ffcf8a' : '#e8eeff', { blur: 40 });
      }

      // Pipes
      for (const p of pipes) {
        const top = p.gapY - p.gap / 2;
        const bottom = p.gapY + p.gap / 2;
        drawPipe(ctx, p.x, 0, p.w, top, world, true, p.spike);
        drawPipe(ctx, p.x, bottom, p.w, api.H - GROUND_H - bottom, world, false, p.spike);
      }

      // Ground
      ctx.fillStyle = world.ground;
      ctx.fillRect(0, api.H - GROUND_H, api.W, GROUND_H);
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      for (let x = -((api.elapsed * scrollSpeed) % 40); x < api.W; x += 40) {
        ctx.fillRect(x, api.H - GROUND_H, 20, 6);
      }

      // Bird
      ctx.save();
      ctx.translate(bird.x, bird.y);
      ctx.rotate(bird.rot);
      const wingUp = bird.flapTime > 0.06;
      circle(ctx, 0, 0, bird.r, birdColor, { blur: 16 });
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.beginPath();
      ctx.ellipse(-3, wingUp ? -8 : 6, 11, 6, wingUp ? -0.5 : 0.4, 0, TAU);
      ctx.fill();
      circle(ctx, 6, -4, 4, '#fff');
      circle(ctx, 7.5, -4, 2, '#111');
      poly(ctx, [[12, 1], [21, 4], [12, 7]], '#ff8a1e');
      ctx.restore();

      if (!started) {
        text(ctx, api.touch ? 'TAP TO FLY' : 'TAP / SPACE TO FLY', api.W / 2, api.H * 0.3, { size: 24, color: '#fff', blur: 18 });
        text(ctx, WORLDS[api.mode] ? api.mode.toUpperCase() : 'DAY', api.W / 2, api.H * 0.3 + 32, { size: 13, color: world.accent });
      }

      // Big score
      text(ctx, String(passed), api.W / 2, 74, { size: 58, color: '#fff', blur: 22, stroke: 'rgba(0,0,0,.5)', strokeWidth: 6 });
    },
  };
}

function drawPipe(ctx, x, y, w, h, world, isTop, spike) {
  if (h <= 0) return;
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  grad.addColorStop(0, world.pipe);
  grad.addColorStop(0.35, lighten(world.pipe, 30));
  grad.addColorStop(1, darken(world.pipe, 30));
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  const capH = 22;
  const capY = isTop ? y + h - capH : y;
  ctx.fillStyle = grad;
  roundRect(ctx, x - 6, capY, w + 12, capH, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.3)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);

  if (spike) {
    ctx.fillStyle = world.accent;
    const sy = isTop ? y + h : y;
    for (let i = 0; i < 4; i++) {
      const sx = x + 8 + i * ((w - 16) / 3);
      ctx.beginPath();
      ctx.moveTo(sx - 7, sy);
      ctx.lineTo(sx, sy + (isTop ? 12 : -12));
      ctx.lineTo(sx + 7, sy);
      ctx.fill();
    }
  }
}

const clampByte = (v) => Math.max(0, Math.min(255, v));
function lighten(hex, n) {
  const c = parseInt(hex.slice(1), 16);
  return `rgb(${clampByte(((c >> 16) & 255) + n)},${clampByte(((c >> 8) & 255) + n)},${clampByte((c & 255) + n)})`;
}
function darken(hex, n) { return lighten(hex, -n); }
