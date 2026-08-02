/** Fruit Slice — physics tossing, blade trails, combo multipliers and slow motion. */

import { text, circle, poly } from '../engine/draw.js';
import { best } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 900, height: 640, music: 'arcade-fever',
  touch: { hint: 'Drag across the fruit to slice' },
};

const FRUITS = [
  { glyph: '🍉', color: '#ff5b6e', score: 100, r: 34 },
  { glyph: '🍊', color: '#ff9f45', score: 120, r: 28 },
  { glyph: '🍏', color: '#7dff9e', score: 120, r: 28 },
  { glyph: '🍇', color: '#c77dff', score: 150, r: 26 },
  { glyph: '🍓', color: '#ff4d6d', score: 150, r: 24 },
  { glyph: '🥝', color: '#b4ff39', score: 180, r: 26 },
  { glyph: '🍍', color: '#ffd93d', score: 200, r: 32 },
  { glyph: '🥥', color: '#d0c0a0', score: 220, r: 30 },
];

export function create(api) {
  const zen = api.mode === 'zen';
  const frenzy = api.mode === 'frenzy';

  const GRAV = 900;
  let objects, blade, lives, spawnTimer, slowTimer, timeLeft, swipeCount, swipeTimer, ended;

  objects = [];
  blade = [];
  lives = 3;
  spawnTimer = 0.6;
  slowTimer = 0;
  timeLeft = frenzy ? 90 : 0;
  swipeCount = 0;
  swipeTimer = 0;
  ended = false;

  api.setStat('Lives', zen ? '∞' : '♥'.repeat(lives));

  function spawnWave() {
    const count = frenzy ? randInt(2, 5) : randInt(1, 3);
    for (let i = 0; i < count; i++) {
      const bomb = !zen && chance(0.14);
      const special = !bomb && chance(0.06);
      const fruit = pick(FRUITS);
      objects.push({
        x: rand(api.W * 0.15, api.W * 0.85),
        y: api.H + 40,
        vx: rand(-160, 160),
        vy: rand(-980, -740),
        rot: rand(TAU),
        vrot: rand(-4, 4),
        r: bomb ? 26 : fruit.r,
        fruit,
        bomb,
        special,
        sliced: false,
        halves: null,
      });
    }
  }

  function sliceObject(o) {
    if (o.sliced) return;
    o.sliced = true;

    if (o.bomb) {
      lives--;
      api.tookDamage();
      api.comboBreak();
      api.sfx('explosion');
      api.shake(3);
      api.flash('rgba(255,90,60,.4)');
      api.particles.burst(o.x, o.y, 46, { color: ['#ff4d3d', '#ffd166', '#333'], speedMax: 340, life: 0.9, glow: true, gravity: 400 });
      api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
      if (lives <= 0) end();
      return;
    }

    swipeCount++;
    const combo = api.comboHit();
    const points = Math.round(o.fruit.score * (o.special ? 3 : 1) * (1 + combo * 0.06));
    api.addScore(points);
    api.sfx('slice');

    o.halves = [
      { x: o.x, y: o.y, vx: o.vx - 120, vy: o.vy * 0.5, rot: o.rot, vrot: -3 },
      { x: o.x, y: o.y, vx: o.vx + 120, vy: o.vy * 0.5, rot: o.rot, vrot: 3 },
    ];
    api.particles.burst(o.x, o.y, 22, {
      color: [o.fruit.color, '#fff'], speedMax: 260, life: 0.7, glow: true, gravity: 500,
    });

    if (o.special) {
      slowTimer = 4;
      api.sfx('powerup');
      api.float('SLOW MOTION', api.W / 2, api.H * 0.3, api.colors.n1);
    }
    if (combo >= 3) api.float(`${combo}× COMBO +${points}`, o.x, o.y - 40, api.colors.n3);
  }

  function end() {
    if (ended) return;
    ended = true;
    best('fruitSwipe', swipeCount);
    api.gameOver({ extra: { 'Best swipe': `${swipeCount} fruit`, Mode: api.mode } });
  }

  return {
    update(dt) {
      if (ended) return;
      const scale = slowTimer > 0 ? 0.4 : 1;
      slowTimer = Math.max(0, slowTimer - dt);

      if (frenzy) {
        timeLeft -= dt;
        api.setStat('Time', Math.max(0, Math.ceil(timeLeft)));
        if (timeLeft <= 0) { end(); return; }
      }

      // Blade trail
      const mouse = api.input.mouse;
      if (mouse.inside) {
        blade.push({ x: mouse.x, y: mouse.y, t: 0.22, down: mouse.down });
      }
      for (const b of blade) b.t -= dt;
      blade = blade.filter((b) => b.t > 0);
      if (blade.length > 24) blade.splice(0, blade.length - 24);

      // Swipe grouping for combos
      swipeTimer -= dt;
      if (swipeTimer <= 0) {
        if (swipeCount > 1) best('fruitSwipe', swipeCount);
        swipeCount = 0;
      }

      spawnTimer -= dt * scale;
      if (spawnTimer <= 0) {
        spawnTimer = (frenzy ? rand(0.5, 1.0) : rand(0.9, 1.7)) * (1 + api.assist * 0.15);
        spawnWave();
      }

      for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        if (o.halves) {
          for (const h of o.halves) {
            h.vy += GRAV * dt * scale;
            h.x += h.vx * dt * scale;
            h.y += h.vy * dt * scale;
            h.rot += h.vrot * dt * scale;
          }
          if (o.halves.every((h) => h.y > api.H + 80)) objects.splice(i, 1);
          continue;
        }

        o.vy += GRAV * dt * scale;
        o.x += o.vx * dt * scale;
        o.y += o.vy * dt * scale;
        o.rot += o.vrot * dt * scale;

        if (o.y > api.H + 60) {
          objects.splice(i, 1);
          if (!o.bomb && !zen) {
            lives--;
            api.comboBreak();
            api.sfx('wrong');
            api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
            if (lives <= 0) { end(); return; }
          }
          continue;
        }

        // Blade intersection — check the last few trail segments.
        if (mouse.down && blade.length > 1) {
          for (let s = Math.max(1, blade.length - 6); s < blade.length; s++) {
            const a = blade[s - 1];
            const b = blade[s];
            if (segmentCircle(a.x, a.y, b.x, b.y, o.x, o.y, o.r)) {
              sliceObject(o);
              swipeTimer = 0.45;
              break;
            }
          }
        }
      }

      api.setStat('Combo', `${api.combo}×`);
      api.musicIntensity(slowTimer > 0 ? 0.6 : clamp(0.8 + api.combo * 0.03, 0.8, 1.3));
    },

    draw(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, api.H);
      g.addColorStop(0, '#2a0a1c');
      g.addColorStop(1, '#0c0208');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, api.W, api.H);

      if (slowTimer > 0) {
        ctx.fillStyle = 'rgba(60,140,255,.12)';
        ctx.fillRect(0, 0, api.W, api.H);
      }

      for (const o of objects) {
        if (o.halves) {
          for (const h of o.halves) {
            ctx.save();
            ctx.translate(h.x, h.y);
            ctx.rotate(h.rot);
            ctx.globalAlpha = 0.9;
            text(ctx, o.fruit.glyph, 0, 0, { size: o.r * 1.7 });
            ctx.restore();
          }
          continue;
        }
        ctx.save();
        ctx.translate(o.x, o.y);
        ctx.rotate(o.rot);
        if (o.special) {
          circle(ctx, 0, 0, o.r + 8, 'rgba(0,229,255,.3)', { blur: 22 });
        }
        text(ctx, o.bomb ? '💣' : o.fruit.glyph, 0, 0, { size: o.r * 2 });
        ctx.restore();
      }

      // Blade
      if (blade.length > 1) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < blade.length; i++) {
          const a = blade[i - 1];
          const b = blade[i];
          const t = i / blade.length;
          ctx.strokeStyle = `rgba(255,255,255,${t * 0.85})`;
          ctx.lineWidth = t * 9;
          ctx.shadowColor = api.colors.n1;
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      text(ctx, zen ? 'ZEN — no bombs' : frenzy ? 'FRENZY' : 'CLASSIC', api.W / 2, 24, { size: 12, color: api.colors.dim });
      text(ctx, api.touch ? 'Drag your finger across the fruit' : 'Hold the mouse and swipe', api.W / 2, api.H - 18, { size: 11, color: api.colors.dim });
    },
  };
}

/** Distance from a circle centre to a line segment, compared against its radius. */
function segmentCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((cx - x1) * dx + (cy - y1) * dy) / lenSq;
  t = clamp(t, 0, 1);
  const px = x1 + t * dx;
  const py = y1 + t * dy;
  return Math.hypot(cx - px, cy - py) <= r;
}
