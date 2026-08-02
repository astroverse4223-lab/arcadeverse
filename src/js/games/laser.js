/** Laser Dodge — momentum movement through sweeping, pulsing laser grids. */

import { text, circle, line, ring, bar } from '../engine/draw.js';
import { best } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU, dist, formatTime } from '../core/util.js';

export const config = { width: 860, height: 660, music: 'midnight-run',
  touch: { pad: 'stick', hint: 'Drag the stick to thrust' },
};

export function create(api) {
  const gridMode = api.mode === 'grid';
  const chaos = api.mode === 'chaos';

  let player, lasers, orbs, timeSurvived, spawnTimer, ended, grazes, difficulty, shieldTimer;

  player = { x: api.W / 2, y: api.H / 2, vx: 0, vy: 0, r: 9, trail: [] };
  lasers = [];
  orbs = [];
  timeSurvived = 0;
  spawnTimer = 1.2;
  grazes = 0;
  difficulty = 0;
  shieldTimer = 0;
  ended = false;

  addLaser();

  function addLaser() {
    const kinds = gridMode ? ['pulseH', 'pulseV'] : chaos ? ['sweep', 'rotate', 'pulseH', 'pulseV', 'homing'] : ['sweep', 'rotate'];
    const kind = pick(kinds);
    const base = {
      kind,
      warn: 1.1,
      on: false,
      cycle: rand(1.6, 3.2),
      timer: 0,
      width: 8 + difficulty * 5,
    };

    if (kind === 'sweep') {
      const horizontal = chance(0.5);
      lasers.push({ ...base, horizontal, pos: horizontal ? rand(80, api.H - 80) : rand(80, api.W - 80), speed: rand(30, 80) * (chance(0.5) ? 1 : -1) });
    } else if (kind === 'rotate') {
      lasers.push({ ...base, cx: rand(api.W * 0.25, api.W * 0.75), cy: rand(api.H * 0.25, api.H * 0.75), angle: rand(TAU), spin: rand(0.4, 1.1) * (chance(0.5) ? 1 : -1), length: Math.max(api.W, api.H) });
    } else if (kind === 'homing') {
      lasers.push({ ...base, cx: rand(api.W), cy: rand(api.H), angle: 0, homing: true, length: Math.max(api.W, api.H) });
    } else {
      const horizontal = kind === 'pulseH';
      lasers.push({ ...base, horizontal, pos: horizontal ? rand(60, api.H - 60) : rand(60, api.W - 60), speed: 0 });
    }
  }

  function hit() {
    if (shieldTimer > 0) {
      shieldTimer = 0;
      api.sfx('hit');
      api.shake(2);
      api.particles.burst(player.x, player.y, 26, { color: '#7dd3fc', speedMax: 240, glow: true });
      return;
    }
    ended = true;
    api.tookDamage();
    api.sfx('bigExplosion');
    api.shake(3);
    api.flash('rgba(255,80,90,.4)');
    api.particles.burst(player.x, player.y, 60, { color: [api.colors.n1, '#fff'], speedMax: 380, life: 1, glow: true });
    best('laserGraze', grazes);
    api.gameOver({ score: Math.round(timeSurvived), extra: { Survived: formatTime(timeSurvived, true), Grazes: grazes } });
  }

  /** Distance from the player to a laser's beam, or Infinity if it is off. */
  function beamDistance(l) {
    if (l.kind === 'sweep' || l.kind === 'pulseH' || l.kind === 'pulseV') {
      return l.horizontal ? Math.abs(player.y - l.pos) : Math.abs(player.x - l.pos);
    }
    // Rotating / homing beams: perpendicular distance to an infinite line.
    const dx = Math.cos(l.angle);
    const dy = Math.sin(l.angle);
    const px = player.x - l.cx;
    const py = player.y - l.cy;
    return Math.abs(px * dy - py * dx);
  }

  return {
    update(dt) {
      if (ended) return;
      timeSurvived += dt;
      difficulty = clamp(timeSurvived / 90, 0, 1.5);
      api.setScore(Math.round(timeSurvived));
      api.setStat('Time', formatTime(timeSurvived, true));
      shieldTimer = Math.max(0, shieldTimer - dt);

      // Momentum movement — thrust plus drag, no instant stops.
      const ax = api.input.axis();
      player.vx += ax.x * 900 * dt;
      player.vy += ax.y * 900 * dt;
      player.vx *= 0.955 ** (dt * 60);
      player.vy *= 0.955 ** (dt * 60);
      player.x += player.vx * dt;
      player.y += player.vy * dt;

      if (player.x < player.r) { player.x = player.r; player.vx = Math.abs(player.vx) * 0.6; }
      if (player.x > api.W - player.r) { player.x = api.W - player.r; player.vx = -Math.abs(player.vx) * 0.6; }
      if (player.y < player.r) { player.y = player.r; player.vy = Math.abs(player.vy) * 0.6; }
      if (player.y > api.H - player.r) { player.y = api.H - player.r; player.vy = -Math.abs(player.vy) * 0.6; }

      if (ax.len > 0.1) {
        api.particles.trail(player.x - player.vx * 0.02, player.y - player.vy * 0.02, {
          color: [api.colors.n1, '#fff'], size: 2.4, life: 0.3,
        });
      }
      player.trail.push({ x: player.x, y: player.y, t: 0.35 });
      for (const t of player.trail) t.t -= dt;
      player.trail = player.trail.filter((t) => t.t > 0);

      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnTimer = clamp(5 - difficulty * 3, 1.2, 5);
        if (lasers.length < 4 + Math.floor(difficulty * 6)) addLaser();
      }
      if (chance(dt * 0.2) && orbs.length < 3) {
        orbs.push({ x: rand(60, api.W - 60), y: rand(60, api.H - 60), t: 0, kind: chance(0.5) ? 'shield' : 'score' });
      }

      for (const l of lasers) {
        l.timer += dt;
        if (l.warn > 0) { l.warn -= dt; if (l.warn <= 0) api.sfx('laser'); continue; }

        if (l.kind === 'sweep') {
          l.pos += l.speed * dt;
          const max = l.horizontal ? api.H : api.W;
          if (l.pos < 40 || l.pos > max - 40) l.speed *= -1;
          l.on = true;
        } else if (l.kind === 'rotate') {
          l.angle += l.spin * dt;
          l.on = true;
        } else if (l.kind === 'homing') {
          const target = Math.atan2(player.y - l.cy, player.x - l.cx);
          const diff = Math.atan2(Math.sin(target - l.angle), Math.cos(target - l.angle));
          l.angle += clamp(diff, -0.5, 0.5) * dt;
          l.on = Math.sin(l.timer * 2) > 0;
        } else {
          // Pulsing beams flash on for a third of their cycle.
          const t = (l.timer % l.cycle) / l.cycle;
          l.on = t > 0.66;
        }

        if (!l.on) continue;
        const d = beamDistance(l);
        if (d < l.width / 2 + player.r * 0.6) { hit(); return; }
        if (d < l.width / 2 + 26) {
          if (!l.grazedRecently) {
            grazes++;
            api.addScore(10);
            api.comboHit();
            l.grazedRecently = 0.5;
          }
        }
        if (l.grazedRecently > 0) l.grazedRecently -= dt;
      }

      for (let i = orbs.length - 1; i >= 0; i--) {
        const o = orbs[i];
        o.t += dt;
        if (dist(o.x, o.y, player.x, player.y) < 22) {
          api.sfx('powerup');
          if (o.kind === 'shield') { shieldTimer = 10; api.float('shield', o.x, o.y - 30, api.colors.n1); }
          else { api.addScore(300); api.float('+300', o.x, o.y - 30, api.colors.n3); }
          orbs.splice(i, 1);
        }
      }

      api.setStat('Grazes', grazes);
      api.setStat('Lasers', lasers.length);
      api.musicIntensity(clamp(0.8 + difficulty * 0.4, 0.8, 1.35));
    },

    draw(ctx) {
      ctx.fillStyle = '#12040a';
      ctx.fillRect(0, 0, api.W, api.H);
      ctx.strokeStyle = 'rgba(255,255,255,.03)';
      for (let i = 0; i < api.W; i += 44) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, api.H); ctx.stroke();
      }
      for (let i = 0; i < api.H; i += 44) {
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(api.W, i); ctx.stroke();
      }

      for (const l of lasers) {
        const warning = l.warn > 0;
        const color = warning ? 'rgba(255,120,140,.35)' : '#ff4d6d';
        const width = warning ? 2 : l.width;

        if (l.kind === 'sweep' || l.kind === 'pulseH' || l.kind === 'pulseV') {
          if (!warning && !l.on) continue;
          if (l.horizontal) line(ctx, 0, l.pos, api.W, l.pos, color, width, warning ? 0 : 22);
          else line(ctx, l.pos, 0, l.pos, api.H, color, width, warning ? 0 : 22);
          // Emitters
          const ex = l.horizontal ? 0 : l.pos;
          const ey = l.horizontal ? l.pos : 0;
          circle(ctx, ex, ey, 7, color, { blur: 12 });
        } else {
          if (!warning && !l.on) continue;
          const dx = Math.cos(l.angle) * l.length;
          const dy = Math.sin(l.angle) * l.length;
          line(ctx, l.cx - dx, l.cy - dy, l.cx + dx, l.cy + dy, color, width, warning ? 0 : 22);
          circle(ctx, l.cx, l.cy, 10, warning ? 'rgba(255,120,140,.5)' : '#ff9db0', { blur: 16 });
        }
      }

      for (const o of orbs) {
        const pulse = 0.75 + Math.sin(o.t * 6) * 0.25;
        circle(ctx, o.x, o.y, 12 * pulse, o.kind === 'shield' ? '#7dd3fc' : api.colors.n3, { blur: 18 });
      }

      for (const t of player.trail) {
        ctx.globalAlpha = t.t * 1.6;
        circle(ctx, t.x, t.y, 7 * t.t * 2.4, api.colors.n1);
      }
      ctx.globalAlpha = 1;

      circle(ctx, player.x, player.y, player.r, '#fff', { blur: 22 });
      circle(ctx, player.x, player.y, player.r * 0.5, api.colors.n1);
      if (shieldTimer > 0) ring(ctx, player.x, player.y, 24, '#7dd3fc', 2, 14);

      text(ctx, formatTime(timeSurvived, true), api.W / 2, 34, { size: 28, color: '#fff', blur: 14 });
      text(ctx, `${grazes} grazes  ·  ${api.combo}× combo`, api.W / 2, 62, { size: 12, color: api.colors.n3 });
      text(ctx, api.touch ? 'Drag the stick — you keep your momentum' : 'Thrust with WASD — you keep your momentum', api.W / 2, api.H - 16, { size: 11, color: api.colors.dim });
    },
  };
}
