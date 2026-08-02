/** Dodge Storm — bullet-hell survival with a tiny hitbox and focus mode. */

import { text, circle, ring, bar } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU, dist, formatTime } from '../core/util.js';

export const config = { width: 820, height: 660, music: 'boss-battle',
  touch: { pad: 'stick', buttons: [{ action: 'action2', label: 'FOCUS' }], hint: 'Stick to move, FOCUS to slow down' },
};

const PATTERNS = [
  'ring', 'spiral', 'aimed', 'wall', 'rain', 'cross', 'spinner', 'homing',
];

export function create(api) {
  const bulletHell = api.mode === 'bullet';
  const chaos = api.mode === 'chaos';

  let player, bullets, pickups, timeSurvived, waveTimer, patternIndex, spiralAngle;
  let slowTimer, shieldTimer, ended, grazes, difficulty;

  player = { x: api.W / 2, y: api.H - 110, r: 5, speed: 300, focus: false, trail: [] };
  bullets = [];
  pickups = [];
  timeSurvived = 0;
  waveTimer = 1.5;
  patternIndex = 0;
  spiralAngle = 0;
  slowTimer = 0;
  shieldTimer = 0;
  grazes = 0;
  ended = false;
  difficulty = 0;

  function spawnPattern(name) {
    const cx = api.W / 2;
    const cy = 90;
    const speed = 130 + difficulty * 90;

    switch (name) {
      case 'ring': {
        const n = 18 + Math.floor(difficulty * 14);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + rand(0, 0.2);
          bullets.push(makeBullet(cx, cy, Math.cos(a) * speed, Math.sin(a) * speed));
        }
        break;
      }
      case 'spiral': {
        for (let i = 0; i < 3; i++) {
          const a = spiralAngle + (i / 3) * TAU;
          bullets.push(makeBullet(cx, cy, Math.cos(a) * speed, Math.sin(a) * speed));
        }
        break;
      }
      case 'aimed': {
        const a = Math.atan2(player.y - cy, player.x - cx);
        for (let i = -2; i <= 2; i++) {
          bullets.push(makeBullet(cx, cy, Math.cos(a + i * 0.16) * speed * 1.3, Math.sin(a + i * 0.16) * speed * 1.3));
        }
        break;
      }
      case 'wall': {
        const gap = randInt(3, api.W / 60 - 3);
        for (let i = 0; i < api.W / 60; i++) {
          if (Math.abs(i - gap) < 2) continue;
          bullets.push(makeBullet(i * 60 + 30, -10, 0, speed));
        }
        break;
      }
      case 'rain': {
        for (let i = 0; i < 8 + difficulty * 8; i++) {
          bullets.push(makeBullet(rand(api.W), -10, rand(-40, 40), speed * rand(0.7, 1.3)));
        }
        break;
      }
      case 'cross': {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU + spiralAngle * 0.5;
          for (let j = 0; j < 8; j++) {
            bullets.push(makeBullet(cx, api.H / 2, Math.cos(a) * (60 + j * 26), Math.sin(a) * (60 + j * 26)));
          }
        }
        break;
      }
      case 'spinner': {
        const n = 8;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + spiralAngle;
          bullets.push(makeBullet(cx, api.H / 2, Math.cos(a) * speed, Math.sin(a) * speed, { curve: 0.9 }));
        }
        break;
      }
      case 'homing': {
        for (let i = 0; i < 3 + Math.floor(difficulty * 3); i++) {
          bullets.push(makeBullet(rand(api.W), -10, 0, speed * 0.5, { homing: 1.4, life: 6 }));
        }
        break;
      }
      default: break;
    }
    api.sfx('blip');
  }

  function makeBullet(x, y, vx, vy, opts = {}) {
    return {
      x, y, vx, vy, r: opts.r ?? 6,
      curve: opts.curve ?? 0,
      homing: opts.homing ?? 0,
      life: opts.life ?? 14,
      hue: randInt(280, 360),
      grazed: false,
    };
  }

  function hit() {
    if (shieldTimer > 0) {
      shieldTimer = 0;
      api.sfx('hit');
      api.shake(1.5);
      api.particles.burst(player.x, player.y, 24, { color: '#7dd3fc', speedMax: 240, glow: true });
      bullets = bullets.filter((b) => dist(b.x, b.y, player.x, player.y) > 120);
      return;
    }
    ended = true;
    api.tookDamage();
    api.sfx('bigExplosion');
    api.shake(3);
    api.flash('rgba(255,80,90,.4)');
    api.particles.burst(player.x, player.y, 60, { color: [api.colors.n2, '#fff'], speedMax: 380, life: 1, glow: true });
    if (bulletHell && timeSurvived >= 180) bump('dodgeLong');
    api.gameOver({
      score: Math.round(timeSurvived),
      extra: { Survived: formatTime(timeSurvived, true), Grazes: grazes },
    });
  }

  return {
    update(dt) {
      if (ended) return;
      const scale = slowTimer > 0 ? 0.45 : 1;
      slowTimer = Math.max(0, slowTimer - dt);
      shieldTimer = Math.max(0, shieldTimer - dt);

      timeSurvived += dt;
      difficulty = clamp(timeSurvived / (bulletHell ? 90 : 140), 0, 1.6);
      api.setScore(Math.round(timeSurvived));
      api.setStat('Time', formatTime(timeSurvived, true));

      // Movement — focus halves speed and reveals the hitbox.
      player.focus = api.input.down('action2') || api.input.keyDown('ShiftLeft');
      const ax = api.input.axis();
      const speed = player.speed * (player.focus ? 0.42 : 1);
      player.x = clamp(player.x + ax.x * speed * dt, player.r, api.W - player.r);
      player.y = clamp(player.y + ax.y * speed * dt, player.r, api.H - player.r);
      player.trail.push({ x: player.x, y: player.y, t: 0.3 });
      for (const t of player.trail) t.t -= dt;
      player.trail = player.trail.filter((t) => t.t > 0);

      // Spawning
      spiralAngle += dt * 2.2;
      waveTimer -= dt;
      if (waveTimer <= 0) {
        const interval = chaos ? rand(0.25, 0.7) : bulletHell ? rand(0.7, 1.4) : rand(1.0, 2.0);
        waveTimer = interval / (0.7 + difficulty * 0.6);
        const available = chaos ? PATTERNS : PATTERNS.slice(0, clamp(2 + Math.floor(difficulty * 6), 2, PATTERNS.length));
        spawnPattern(bulletHell ? available[patternIndex++ % available.length] : pick(available));
      }
      if (chance(dt * 0.25) && pickups.length < 2) {
        pickups.push({ x: rand(60, api.W - 60), y: rand(80, api.H - 80), kind: pick(['slow', 'shield', 'clear']), t: 0 });
      }

      // Bullets
      for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.life -= dt;
        if (b.curve) {
          const a = Math.atan2(b.vy, b.vx) + b.curve * dt;
          const sp = Math.hypot(b.vx, b.vy);
          b.vx = Math.cos(a) * sp;
          b.vy = Math.sin(a) * sp;
        }
        if (b.homing) {
          const a = Math.atan2(player.y - b.y, player.x - b.x);
          b.vx += Math.cos(a) * 160 * b.homing * dt;
          b.vy += Math.sin(a) * 160 * b.homing * dt;
          const sp = Math.hypot(b.vx, b.vy);
          if (sp > 260) { b.vx = (b.vx / sp) * 260; b.vy = (b.vy / sp) * 260; }
        }
        b.x += b.vx * dt * scale;
        b.y += b.vy * dt * scale;

        if (b.life <= 0 || b.x < -40 || b.x > api.W + 40 || b.y < -40 || b.y > api.H + 40) {
          bullets.splice(i, 1);
          continue;
        }

        const d = dist(b.x, b.y, player.x, player.y);
        if (d < b.r + player.r) { hit(); return; }
        if (!b.grazed && d < b.r + 26) {
          b.grazed = true;
          grazes++;
          api.addScore(5);
          api.comboHit();
          api.particles.trail(player.x, player.y, { color: api.colors.n3, size: 2, life: 0.2 });
        }
      }

      for (let i = pickups.length - 1; i >= 0; i--) {
        const p = pickups[i];
        p.t += dt;
        if (dist(p.x, p.y, player.x, player.y) < 22) {
          api.sfx('powerup');
          if (p.kind === 'slow') { slowTimer = 5; api.float('slow', p.x, p.y - 30, api.colors.n1); }
          else if (p.kind === 'shield') { shieldTimer = 12; api.float('shield', p.x, p.y - 30, api.colors.n1); }
          else {
            api.flash('#fff');
            api.shake(2);
            for (const b of bullets) api.particles.burst(b.x, b.y, 2, { color: '#fff', speedMax: 100, life: 0.3 });
            bullets = [];
            api.addScore(200);
          }
          pickups.splice(i, 1);
        }
      }

      api.setStat('Bullets', bullets.length);
      api.setStat('Grazes', grazes);
      api.musicIntensity(clamp(0.8 + difficulty * 0.4, 0.8, 1.4));
    },

    draw(ctx) {
      ctx.fillStyle = '#0a0410';
      ctx.fillRect(0, 0, api.W, api.H);
      ctx.strokeStyle = 'rgba(255,255,255,.03)';
      for (let i = 0; i < api.W; i += 40) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, api.H);
        ctx.stroke();
      }

      if (slowTimer > 0) {
        ctx.fillStyle = 'rgba(60,140,255,.1)';
        ctx.fillRect(0, 0, api.W, api.H);
      }

      for (const p of pickups) {
        const pulse = 0.7 + Math.sin(p.t * 6) * 0.3;
        const color = p.kind === 'slow' ? '#4dd2ff' : p.kind === 'shield' ? '#7dff9e' : '#ffd166';
        circle(ctx, p.x, p.y, 13 * pulse, color, { blur: 18 });
        text(ctx, p.kind === 'slow' ? '⏳' : p.kind === 'shield' ? '🛡' : '💥', p.x, p.y, { size: 14 });
      }

      for (const b of bullets) {
        const color = `hsl(${b.hue}, 95%, 68%)`;
        circle(ctx, b.x, b.y, b.r, color, { blur: 12 });
        circle(ctx, b.x, b.y, b.r * 0.45, '#fff');
      }

      for (const t of player.trail) {
        ctx.globalAlpha = t.t;
        circle(ctx, t.x, t.y, 8 * t.t, api.colors.n1);
      }
      ctx.globalAlpha = 1;

      circle(ctx, player.x, player.y, 13, api.colors.n1, { blur: 20 });
      if (player.focus) {
        ring(ctx, player.x, player.y, 20, api.colors.n3, 1.5, 10);
        circle(ctx, player.x, player.y, player.r, '#fff', { blur: 14 });
      } else {
        circle(ctx, player.x, player.y, player.r, '#fff');
      }
      if (shieldTimer > 0) {
        ring(ctx, player.x, player.y, 26, '#7dff9e', 2, 14);
      }

      text(ctx, formatTime(timeSurvived, true), api.W / 2, 32, { size: 28, color: '#fff', blur: 14 });
      text(ctx, api.touch ? 'FOCUS shrinks your hitbox' : 'Shift / K to focus (smaller, slower)', api.W / 2, api.H - 16, { size: 11, color: api.colors.dim });
      if (shieldTimer > 0) bar(ctx, api.W / 2 - 60, api.H - 34, 120, 4, shieldTimer / 12, '#7dff9e');
    },
  };
}
