/**
 * Pixel Golf — drag-to-aim mini golf with bumpers, portals, moving platforms,
 * sand, water and boost pads.
 */

import { text, circle, roundRect, ring, line, glowRect } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, mulberry32, hashString, TAU, dist } from '../core/util.js';

export const config = { width: 940, height: 620, music: 'chill-zen', lowerIsBetter: true,
  touch: { hint: 'Drag back from the ball to aim' },
};

/** Nine designed holes per set; each is a list of typed shapes. */
function designedHole(index, W, H) {
  const rng = mulberry32(hashString(`golf-hole-${index}`));
  const hole = {
    par: 2 + (index % 3),
    start: { x: 90, y: H - 110 },
    cup: { x: W - 100, y: 110 },
    walls: [
      { x: 40, y: 40, w: W - 80, h: 14 },
      { x: 40, y: H - 54, w: W - 80, h: 14 },
      { x: 40, y: 40, w: 14, h: H - 80 },
      { x: W - 54, y: 40, w: 14, h: H - 80 },
    ],
    bumpers: [],
    sand: [],
    water: [],
    portals: [],
    boosters: [],
    movers: [],
  };

  const obstacles = 2 + (index % 4);
  for (let i = 0; i < obstacles; i++) {
    const horizontal = rng() > 0.5;
    const w = horizontal ? rand(120, 260) : 16;
    const h = horizontal ? 16 : rand(90, 200);
    hole.walls.push({
      x: rand(120, W - 200),
      y: rand(100, H - 180),
      w, h,
    });
  }
  for (let i = 0; i < 1 + (index % 3); i++) {
    hole.bumpers.push({ x: rand(180, W - 180), y: rand(110, H - 140), r: rand(18, 30) });
  }
  if (index % 3 === 1) {
    hole.sand.push({ x: rand(180, W - 260), y: rand(120, H - 200), w: rand(90, 180), h: rand(70, 120) });
  }
  if (index % 4 === 2) {
    hole.water.push({ x: rand(200, W - 280), y: rand(140, H - 220), w: rand(90, 170), h: rand(60, 110) });
  }
  if (index % 3 === 2) {
    const a = { x: rand(150, W / 2 - 40), y: rand(110, H - 140) };
    const b = { x: rand(W / 2 + 40, W - 150), y: rand(110, H - 140) };
    hole.portals.push({ ...a, link: 0 }, { ...b, link: 0 });
  }
  if (index % 4 === 3) {
    hole.boosters.push({ x: rand(200, W - 240), y: rand(140, H - 200), w: 60, h: 60, angle: rng() * TAU });
  }
  if (index % 5 === 4) {
    hole.movers.push({
      x: W / 2, y: rand(140, H - 200), w: 130, h: 16,
      range: rand(60, 140), speed: rand(0.6, 1.2), phase: rng() * TAU, baseX: W / 2,
    });
  }
  return hole;
}

export function create(api) {
  const endless = api.mode === 'endless';
  const back9 = api.mode === 'back9';
  const holesInSet = 9;
  const holeOffset = back9 ? 9 : 0;

  let hole, ball, holeNumber, strokes, totalStrokes, aiming, aimStart, ended, sunkTimer, parTotal, holesPlayed;

  holeNumber = 0;
  strokes = 0;
  totalStrokes = 0;
  parTotal = 0;
  holesPlayed = 0;
  ended = false;
  sunkTimer = 0;
  aiming = false;
  loadHole();

  function loadHole() {
    hole = designedHole(holeOffset + holeNumber + (endless ? randInt(1000) : 0), api.W, api.H);
    ball = { x: hole.start.x, y: hole.start.y, vx: 0, vy: 0, r: 8, inSand: false };
    strokes = 0;
    sunkTimer = 0;
    api.setStat('Hole', endless ? holeNumber + 1 : `${holeNumber + 1}/${holesInSet}`);
    api.setStat('Par', hole.par);
    api.setStat('Strokes', 0);
  }

  const moving = () => Math.hypot(ball.vx, ball.vy) > 8;

  function shoot(power, angle) {
    const speed = clamp(power, 40, 900);
    ball.vx = Math.cos(angle) * speed;
    ball.vy = Math.sin(angle) * speed;
    strokes++;
    totalStrokes++;
    api.setStat('Strokes', strokes);
    api.sfx('hit');
    api.particles.burst(ball.x, ball.y, 10, { color: '#fff', speedMax: 120, life: 0.35 });
  }

  function sink() {
    sunkTimer = 1.2;
    api.sfx('win');
    api.particles.burst(hole.cup.x, hole.cup.y, 40, { color: [api.colors.n3, '#fff'], speedMax: 260, glow: true, life: 0.9 });

    const diff = strokes - hole.par;
    const label = strokes === 1 ? 'HOLE IN ONE!' : diff <= -2 ? 'EAGLE!' : diff === -1 ? 'BIRDIE' : diff === 0 ? 'PAR' : diff === 1 ? 'BOGEY' : `+${diff}`;
    api.float(label, api.W / 2, api.H * 0.3, strokes <= hole.par ? api.colors.n3 : api.colors.dim);
    if (strokes === 1) bump('golfAce');

    api.addScore(Math.max(50, 800 - strokes * 120));
    parTotal += hole.par;
    holesPlayed++;
  }

  function nextHole() {
    holeNumber++;
    if (!endless && holeNumber >= holesInSet) {
      ended = true;
      const relative = totalStrokes - parTotal;
      api.win({
        score: totalStrokes,
        extra: {
          Total: totalStrokes,
          Par: parTotal,
          Result: relative === 0 ? 'Even par' : relative > 0 ? `+${relative}` : `${relative}`,
        },
      });
      return;
    }
    loadHole();
  }

  function resetBall() {
    ball.x = hole.start.x;
    ball.y = hole.start.y;
    ball.vx = ball.vy = 0;
    strokes++;
    totalStrokes++;
    api.sfx('splat');
    api.setStat('Strokes', strokes);
  }

  function collideWalls(dt) {
    const allWalls = [...hole.walls, ...hole.movers.map((m) => ({ x: m.x - m.w / 2, y: m.y, w: m.w, h: m.h }))];
    for (const w of allWalls) {
      if (ball.x + ball.r < w.x || ball.x - ball.r > w.x + w.w) continue;
      if (ball.y + ball.r < w.y || ball.y - ball.r > w.y + w.h) continue;

      const oL = ball.x + ball.r - w.x;
      const oR = w.x + w.w - (ball.x - ball.r);
      const oT = ball.y + ball.r - w.y;
      const oB = w.y + w.h - (ball.y - ball.r);
      const min = Math.min(oL, oR, oT, oB);

      if (min === oL) { ball.x = w.x - ball.r; ball.vx = -Math.abs(ball.vx) * 0.72; }
      else if (min === oR) { ball.x = w.x + w.w + ball.r; ball.vx = Math.abs(ball.vx) * 0.72; }
      else if (min === oT) { ball.y = w.y - ball.r; ball.vy = -Math.abs(ball.vy) * 0.72; }
      else { ball.y = w.y + w.h + ball.r; ball.vy = Math.abs(ball.vy) * 0.72; }

      api.sfx('bounce');
      api.particles.burst(ball.x, ball.y, 5, { color: api.colors.n1, speedMax: 100, life: 0.25 });
    }
  }

  return {
    update(dt) {
      if (ended) return;

      if (sunkTimer > 0) {
        sunkTimer -= dt;
        if (sunkTimer <= 0) nextHole();
        return;
      }

      for (const m of hole.movers) {
        m.phase += m.speed * dt;
        m.x = m.baseX + Math.sin(m.phase) * m.range;
      }

      const mouse = api.input.mouse;
      if (!moving()) {
        if (mouse.justDown && mouse.inside && dist(mouse.x, mouse.y, ball.x, ball.y) < 90) {
          aiming = true;
          aimStart = { x: mouse.x, y: mouse.y };
        }
        if (aiming && mouse.justUp) {
          aiming = false;
          const dx = ball.x - mouse.x;
          const dy = ball.y - mouse.y;
          const power = clamp(Math.hypot(dx, dy) * 4.6, 0, 900);
          if (power > 40) shoot(power, Math.atan2(dy, dx));
        }
      } else aiming = false;

      // Physics
      const inSand = hole.sand.some((s) => ball.x > s.x && ball.x < s.x + s.w && ball.y > s.y && ball.y < s.y + s.h);
      const friction = inSand ? 0.90 : 0.985;
      ball.vx *= friction ** (dt * 60);
      ball.vy *= friction ** (dt * 60);
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      if (Math.hypot(ball.vx, ball.vy) < 8) { ball.vx = 0; ball.vy = 0; }

      collideWalls(dt);

      for (const b of hole.bumpers) {
        const d = dist(ball.x, ball.y, b.x, b.y);
        if (d > b.r + ball.r) continue;
        const a = Math.atan2(ball.y - b.y, ball.x - b.x);
        const speed = Math.max(260, Math.hypot(ball.vx, ball.vy) * 1.25);
        ball.vx = Math.cos(a) * speed;
        ball.vy = Math.sin(a) * speed;
        ball.x = b.x + Math.cos(a) * (b.r + ball.r + 1);
        ball.y = b.y + Math.sin(a) * (b.r + ball.r + 1);
        api.sfx('bounce');
        api.addScore(20);
        api.particles.burst(ball.x, ball.y, 12, { color: api.colors.n2, speedMax: 180, glow: true });
      }

      for (const p of hole.portals) {
        if (dist(ball.x, ball.y, p.x, p.y) > 20) continue;
        const exit = hole.portals.find((q) => q !== p && q.link === p.link);
        if (!exit || p.cooldown > 0) continue;
        ball.x = exit.x;
        ball.y = exit.y;
        exit.cooldown = 0.4;
        api.sfx('whoosh');
        api.particles.burst(exit.x, exit.y, 20, { color: '#c77dff', speedMax: 200, glow: true });
      }
      for (const p of hole.portals) p.cooldown = Math.max(0, (p.cooldown || 0) - dt);

      for (const b of hole.boosters) {
        if (ball.x < b.x || ball.x > b.x + b.w || ball.y < b.y || ball.y > b.y + b.h) continue;
        ball.vx += Math.cos(b.angle) * 900 * dt;
        ball.vy += Math.sin(b.angle) * 900 * dt;
        api.particles.trail(ball.x, ball.y, { color: api.colors.n3, size: 3, life: 0.3 });
      }

      for (const w of hole.water) {
        if (ball.x > w.x && ball.x < w.x + w.w && ball.y > w.y && ball.y < w.y + w.h) {
          api.particles.burst(ball.x, ball.y, 20, { color: '#4dd2ff', speedMax: 180, glow: true });
          resetBall();
          break;
        }
      }

      if (dist(ball.x, ball.y, hole.cup.x, hole.cup.y) < 15 && Math.hypot(ball.vx, ball.vy) < 340) {
        sink();
        return;
      }

      if (moving()) api.particles.trail(ball.x, ball.y, { color: '#ffffff', size: 2, life: 0.2 });
      api.setScore(totalStrokes);
    },

    draw(ctx) {
      ctx.fillStyle = '#12401c';
      ctx.fillRect(0, 0, api.W, api.H);
      ctx.fillStyle = 'rgba(255,255,255,.025)';
      for (let y = 0; y < api.H; y += 8) ctx.fillRect(0, y, api.W, 3);

      for (const s of hole.sand) {
        roundRect(ctx, s.x, s.y, s.w, s.h, 14);
        ctx.fillStyle = '#d9c48a';
        ctx.fill();
      }
      for (const w of hole.water) {
        roundRect(ctx, w.x, w.y, w.w, w.h, 14);
        ctx.fillStyle = '#2a7ab5';
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.16)';
        for (let i = 0; i < 4; i++) {
          const wy = w.y + 12 + i * (w.h / 4);
          ctx.fillRect(w.x + 10 + Math.sin(api.elapsed * 2 + i) * 8, wy, w.w - 30, 2);
        }
      }
      for (const b of hole.boosters) {
        roundRect(ctx, b.x, b.y, b.w, b.h, 8);
        ctx.fillStyle = 'rgba(180,255,57,.25)';
        ctx.fill();
        ctx.save();
        ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
        ctx.rotate(b.angle);
        text(ctx, '»»', 0, 0, { size: 24, color: api.colors.n3 });
        ctx.restore();
      }

      for (const w of hole.walls) {
        glowRect(ctx, w.x, w.y, w.w, w.h, '#8a5a2a', { radius: 3, blur: 0 });
        ctx.fillStyle = 'rgba(255,255,255,.12)';
        ctx.fillRect(w.x, w.y, w.w, 3);
      }
      for (const m of hole.movers) {
        glowRect(ctx, m.x - m.w / 2, m.y, m.w, m.h, '#c77dff', { radius: 4, blur: 12 });
      }
      for (const b of hole.bumpers) {
        circle(ctx, b.x, b.y, b.r, '#ff5f9e', { blur: 18 });
        ring(ctx, b.x, b.y, b.r * 0.6, '#fff', 2);
      }
      for (const p of hole.portals) {
        const pulse = 0.75 + Math.sin(api.elapsed * 5 + p.link) * 0.25;
        ring(ctx, p.x, p.y, 18 * pulse, '#c77dff', 3, 16);
      }

      // Cup
      circle(ctx, hole.cup.x, hole.cup.y, 14, '#0a1a0a');
      ring(ctx, hole.cup.x, hole.cup.y, 14, api.colors.n3, 2, 14);
      // Flag
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(hole.cup.x, hole.cup.y);
      ctx.lineTo(hole.cup.x, hole.cup.y - 44);
      ctx.stroke();
      ctx.fillStyle = '#ff4d5e';
      ctx.beginPath();
      ctx.moveTo(hole.cup.x, hole.cup.y - 44);
      ctx.lineTo(hole.cup.x + 24 + Math.sin(api.elapsed * 3) * 3, hole.cup.y - 36);
      ctx.lineTo(hole.cup.x, hole.cup.y - 28);
      ctx.fill();

      // Ball + aim
      circle(ctx, ball.x, ball.y, ball.r, '#ffffff', { blur: 14 });
      if (aiming) {
        const mouse = api.input.mouse;
        const dx = ball.x - mouse.x;
        const dy = ball.y - mouse.y;
        const power = clamp(Math.hypot(dx, dy) * 4.6, 0, 900);
        const angle = Math.atan2(dy, dx);
        const len = (power / 900) * 180;
        line(ctx, ball.x, ball.y, ball.x + Math.cos(angle) * len, ball.y + Math.sin(angle) * len,
          power > 700 ? api.colors.danger : api.colors.n3, 4, 14);
        // Power meter
        ctx.fillStyle = 'rgba(0,0,0,.5)';
        roundRect(ctx, ball.x - 30, ball.y + 20, 60, 7, 4);
        ctx.fill();
        ctx.fillStyle = power > 700 ? api.colors.danger : api.colors.n3;
        roundRect(ctx, ball.x - 30, ball.y + 20, 60 * (power / 900), 7, 4);
        ctx.fill();
      } else if (!moving() && sunkTimer <= 0) {
        ring(ctx, ball.x, ball.y, 18 + Math.sin(api.elapsed * 4) * 3, 'rgba(255,255,255,.3)', 1.5);
      }

      const relative = totalStrokes - parTotal;
      text(ctx, `HOLE ${holeNumber + 1}${endless ? '' : ` / ${holesInSet}`}   PAR ${hole.par}   STROKES ${strokes}`,
        api.W / 2, 22, { size: 14, color: '#fff' });
      text(ctx, holesPlayed ? `Total ${totalStrokes} (${relative >= 0 ? '+' : ''}${relative})` : 'Drag back from the ball to aim',
        api.W / 2, api.H - 18, { size: 12, color: api.colors.dim });
    },
  };
}
