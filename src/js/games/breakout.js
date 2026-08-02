/**
 * Neon Breaker — physics brick breaker with powerups, lasers, explosive balls,
 * a gravity ruleset and armoured boss bricks.
 */

import { text, circle, roundRect, glowRect, bar, line } from '../engine/draw.js';
import { bump, best } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 900, height: 660, music: 'neon-drive',
  touch: { tap: 'action', hint: 'Drag to move, tap to launch' },
};

const POWERS = [
  { id: 'wide', icon: '↔', color: '#4dd2ff', desc: 'Wide paddle' },
  { id: 'multi', icon: '⚭', color: '#b4ff39', desc: 'Multiball' },
  { id: 'laser', icon: '⇡', color: '#ff5f9e', desc: 'Lasers' },
  { id: 'slow', icon: '🐌', color: '#a8e8ff', desc: 'Slow ball' },
  { id: 'explode', icon: '💥', color: '#ff8a1e', desc: 'Explosive ball' },
  { id: 'magnet', icon: '🧲', color: '#ffd166', desc: 'Catch the ball' },
  { id: 'life', icon: '❤', color: '#ff4d6d', desc: 'Extra life' },
  { id: 'shrink', icon: '↕', color: '#8b7bff', desc: 'Small paddle' },
];

export function create(api) {
  const boss = api.mode === 'boss';
  const gravityMode = api.mode === 'gravity';
  const endless = api.mode === 'endless';
  const powerMode = api.mode !== 'classic';

  const PAD_Y = api.H - 46;
  let paddle, balls, bricks, drops, lasers, effects, lives, level, descendTimer, launchAim;

  lives = 3;
  level = 1;
  paddle = { x: api.W / 2, w: 120, baseW: 120, h: 14, speed: 640, laserCd: 0 };
  effects = new Map();
  reset(true);

  function reset(full) {
    balls = [{ x: paddle.x, y: PAD_Y - 12, vx: 0, vy: 0, r: 8, stuck: true, explosive: false, power: 1 }];
    lasers = [];
    drops = [];
    launchAim = 0;
    descendTimer = 0;
    if (full) buildLevel();
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    api.setStat('Level', level);
  }

  function buildLevel() {
    bricks = [];
    const cols = 11;
    const rows = boss ? 4 : clamp(4 + level, 5, 9);
    const bw = (api.W - 80) / cols;
    const bh = 26;
    const top = 90;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pattern = levelPattern(level, r, c, cols, rows);
        if (!pattern) continue;
        const hp = pattern === 2 ? 2 + Math.floor(level / 3) : 1;
        bricks.push({
          x: 40 + c * bw, y: top + r * (bh + 6), w: bw - 5, h: bh,
          hp, maxHp: hp,
          hue: (r * 32 + level * 24) % 360,
          shake: 0,
        });
      }
    }

    if (boss) {
      bricks.push({
        x: api.W / 2 - 130, y: 30, w: 260, h: 46,
        hp: 22 + level * 12, maxHp: 22 + level * 12, hue: 320, boss: true, shake: 0,
      });
    }
  }

  function levelPattern(lvl, r, c, cols, rows) {
    const shape = lvl % 5;
    if (shape === 1) return 1;
    if (shape === 2) return (r + c) % 2 === 0 ? 1 : 2;
    if (shape === 3) return Math.abs(c - (cols - 1) / 2) <= rows - 1 - r ? 1 : 0;
    if (shape === 4) return r === 0 || r === rows - 1 || c === 0 || c === cols - 1 ? 2 : 1;
    return c % 3 === 0 ? 2 : 1;
  }

  const has = (id) => effects.has(id);

  function applyPower(p) {
    api.sfx('powerup');
    api.float(p.desc, api.W / 2, api.H * 0.35, p.color);
    switch (p.id) {
      case 'wide': effects.set('wide', 12); paddle.w = paddle.baseW * 1.7; break;
      case 'shrink': effects.set('shrink', 10); paddle.w = paddle.baseW * 0.62; break;
      case 'laser': effects.set('laser', 12); break;
      case 'slow': effects.set('slow', 9); break;
      case 'magnet': effects.set('magnet', 12); break;
      case 'explode': effects.set('explode', 12); for (const b of balls) b.explosive = true; break;
      case 'life': lives++; api.setStat('Lives', '♥'.repeat(lives)); break;
      case 'multi': {
        const source = balls[0];
        if (!source) break;
        for (let i = 0; i < 2; i++) {
          const a = Math.atan2(source.vy, source.vx) + rand(-0.7, 0.7);
          const speed = Math.hypot(source.vx, source.vy) || 420;
          balls.push({ ...source, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, stuck: false });
        }
        best('breakoutBalls', balls.length);
        break;
      }
      default: break;
    }
  }

  function launch() {
    for (const b of balls) {
      if (!b.stuck) continue;
      b.stuck = false;
      const a = -Math.PI / 2 + launchAim;
      const speed = 420;
      b.vx = Math.cos(a) * speed;
      b.vy = Math.sin(a) * speed;
    }
    api.sfx('laser');
  }

  function hitBrick(brick, ball) {
    brick.hp -= ball.power;
    brick.shake = 0.18;
    api.comboHit();
    api.sfx(brick.hp <= 0 ? 'hit' : 'blip');

    if (ball.explosive) {
      for (const other of bricks) {
        if (other === brick || other.hp <= 0) continue;
        if (Math.hypot(other.x - brick.x, other.y - brick.y) < 90) other.hp -= 1;
      }
      api.particles.burst(brick.x + brick.w / 2, brick.y + brick.h / 2, 26, {
        color: ['#ff8a1e', '#ffd166'], speedMax: 300, life: 0.6, glow: true, gravity: 200,
      });
      api.shake(1);
    }

    if (brick.hp <= 0) {
      const points = (brick.boss ? 3000 : 50) * (1 + api.combo * 0.04);
      api.addScore(points);
      api.particles.burst(brick.x + brick.w / 2, brick.y + brick.h / 2, brick.boss ? 60 : 14, {
        color: [`hsl(${brick.hue},90%,65%)`, '#fff'], speedMax: brick.boss ? 400 : 220, life: 0.6, glow: true, gravity: 260,
      });
      if (brick.boss) { api.shake(3); api.sfx('bigExplosion'); }
      if (powerMode && chance(brick.boss ? 1 : 0.14)) {
        drops.push({ x: brick.x + brick.w / 2, y: brick.y + brick.h / 2, vy: 130, power: pick(POWERS) });
      }
    }
  }

  function loseBall() {
    lives--;
    api.tookDamage();
    api.comboBreak();
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    api.sfx('hurt');
    api.shake(2);
    if (lives <= 0) {
      api.gameOver({ extra: { Level: level } });
      return;
    }
    effects.clear();
    paddle.w = paddle.baseW;
    reset(false);
  }

  function nextLevel() {
    level++;
    api.addScore(1000 * level);
    api.sfx('win');
    api.particles.burst(api.W / 2, api.H / 2, 70, { color: [api.colors.n1, api.colors.n3], speedMax: 380, glow: true, life: 1 });
    effects.clear();
    paddle.w = paddle.baseW;
    reset(true);
  }

  return {
    update(dt) {
      // Paddle
      const mouse = api.input.mouse;
      if (mouse.inside && Math.abs(mouse.x - paddle.x) > 1) paddle.x = mouse.x;
      const ax = (api.input.down('right') ? 1 : 0) - (api.input.down('left') ? 1 : 0);
      paddle.x += ax * paddle.speed * dt;
      paddle.x = clamp(paddle.x, paddle.w / 2, api.W - paddle.w / 2);

      if (api.input.pressed('action')) {
        if (balls.some((b) => b.stuck)) launch();
      }
      launchAim = Math.sin(api.elapsed * 2) * 0.6;

      // Effects
      for (const [id, t] of effects) {
        const left = t - dt;
        if (left <= 0) {
          effects.delete(id);
          if (id === 'wide' || id === 'shrink') paddle.w = paddle.baseW;
          if (id === 'explode') for (const b of balls) b.explosive = false;
        } else effects.set(id, left);
      }

      // Lasers
      if (has('laser')) {
        paddle.laserCd -= dt;
        if (paddle.laserCd <= 0 && (api.input.down('action') || api.input.mouse.down)) {
          paddle.laserCd = 0.22;
          lasers.push({ x: paddle.x - paddle.w / 2 + 6, y: PAD_Y }, { x: paddle.x + paddle.w / 2 - 6, y: PAD_Y });
          api.sfx('laser');
        }
      }
      for (const l of lasers) l.y -= 780 * dt;
      lasers = lasers.filter((l) => {
        if (l.y < 0) return false;
        for (const brick of bricks) {
          if (brick.hp <= 0) continue;
          if (l.x > brick.x && l.x < brick.x + brick.w && l.y < brick.y + brick.h && l.y > brick.y) {
            hitBrick(brick, { power: 1, explosive: false });
            return false;
          }
        }
        return true;
      });

      // Balls
      const speedScale = has('slow') ? 0.65 : 1;
      for (const b of balls) {
        if (b.stuck) {
          b.x = paddle.x;
          b.y = PAD_Y - 12;
          continue;
        }
        if (gravityMode) b.vy += 300 * dt;

        b.x += b.vx * dt * speedScale;
        b.y += b.vy * dt * speedScale;

        if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx); api.sfx('bounce'); }
        if (b.x + b.r > api.W) { b.x = api.W - b.r; b.vx = -Math.abs(b.vx); api.sfx('bounce'); }
        if (b.y - b.r < 60) { b.y = 60 + b.r; b.vy = Math.abs(b.vy); api.sfx('bounce'); }

        // Paddle
        if (b.vy > 0 && b.y + b.r > PAD_Y && b.y - b.r < PAD_Y + paddle.h && Math.abs(b.x - paddle.x) < paddle.w / 2 + b.r) {
          if (has('magnet')) {
            b.stuck = true;
            b.vx = b.vy = 0;
          } else {
            const offset = (b.x - paddle.x) / (paddle.w / 2);
            const angle = -Math.PI / 2 + offset * 1.05;
            const speed = clamp(Math.hypot(b.vx, b.vy) * 1.015, 380, 900);
            b.vx = Math.cos(angle) * speed;
            b.vy = Math.sin(angle) * speed;
            b.y = PAD_Y - b.r;
          }
          api.sfx('bounce');
          api.particles.burst(b.x, PAD_Y, 6, { color: api.colors.n1, speedMax: 120, life: 0.3, glow: true });
        }

        // Bricks
        for (const brick of bricks) {
          if (brick.hp <= 0) continue;
          if (b.x + b.r < brick.x || b.x - b.r > brick.x + brick.w) continue;
          if (b.y + b.r < brick.y || b.y - b.r > brick.y + brick.h) continue;

          const overlapLeft = b.x + b.r - brick.x;
          const overlapRight = brick.x + brick.w - (b.x - b.r);
          const overlapTop = b.y + b.r - brick.y;
          const overlapBottom = brick.y + brick.h - (b.y - b.r);
          const min = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
          if (min === overlapLeft || min === overlapRight) b.vx *= -1;
          else b.vy *= -1;

          hitBrick(brick, b);
          break;
        }

        api.particles.trail(b.x, b.y, { color: b.explosive ? ['#ff8a1e', '#ffd166'] : api.colors.n1, size: b.r * 0.35, life: 0.25 });
      }

      bricks = bricks.filter((b) => b.hp > 0);
      balls = balls.filter((b) => b.y - b.r < api.H + 30);
      if (balls.length === 0) { loseBall(); return; }

      // Drops
      for (const d of drops) {
        d.y += d.vy * dt;
        if (Math.abs(d.x - paddle.x) < paddle.w / 2 + 14 && Math.abs(d.y - PAD_Y) < 20) {
          applyPower(d.power);
          d.dead = true;
        }
      }
      drops = drops.filter((d) => !d.dead && d.y < api.H + 20);

      // Endless descent
      if (endless) {
        descendTimer += dt;
        if (descendTimer > 8) {
          descendTimer = 0;
          for (const brick of bricks) brick.y += 26;
          spawnRow();
          if (bricks.some((b) => b.y + b.h > PAD_Y - 20)) { loseBall(); return; }
        }
      }

      for (const brick of bricks) brick.shake = Math.max(0, brick.shake - dt);

      if (bricks.length === 0 || (boss && !bricks.some((b) => b.boss))) nextLevel();

      api.setStat('Bricks', bricks.length);
      api.setStat('Combo', `${api.combo}×`);
      api.musicIntensity(clamp(0.7 + level * 0.06, 0.7, 1.3));
    },

    draw(ctx) {
      ctx.fillStyle = '#07051a';
      ctx.fillRect(0, 0, api.W, api.H);

      ctx.strokeStyle = 'rgba(255,255,255,.06)';
      ctx.lineWidth = 1;
      for (let y = 60; y < api.H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(api.W, y);
        ctx.stroke();
      }
      line(ctx, 0, 60, api.W, 60, api.colors.n2, 2, 12);

      for (const brick of bricks) {
        const shake = brick.shake > 0 ? rand(-3, 3) : 0;
        const damage = brick.hp / brick.maxHp;
        const color = `hsl(${brick.hue}, 85%, ${38 + damage * 22}%)`;
        glowRect(ctx, brick.x + shake, brick.y, brick.w, brick.h, color, { radius: 5, blur: brick.boss ? 24 : 8 });
        if (brick.maxHp > 1) {
          text(ctx, String(brick.hp), brick.x + brick.w / 2 + shake, brick.y + brick.h / 2, { size: 12, color: '#fff' });
        }
        if (brick.boss) {
          bar(ctx, brick.x, brick.y + brick.h + 5, brick.w, 5, brick.hp / brick.maxHp, api.colors.danger);
        }
      }

      for (const d of drops) {
        circle(ctx, d.x, d.y, 12, d.power.color, { blur: 16 });
        text(ctx, d.power.icon, d.x, d.y, { size: 14, color: '#04030c' });
      }

      for (const l of lasers) {
        line(ctx, l.x, l.y, l.x, l.y - 16, '#ff5f9e', 3, 12);
      }

      // Paddle
      const padColor = has('laser') ? '#ff5f9e' : has('magnet') ? '#ffd166' : api.colors.n1;
      glowRect(ctx, paddle.x - paddle.w / 2, PAD_Y, paddle.w, paddle.h, padColor, { radius: 7, blur: 20 });
      if (has('laser')) {
        glowRect(ctx, paddle.x - paddle.w / 2 + 2, PAD_Y - 8, 8, 8, '#ff5f9e', { radius: 2, blur: 10 });
        glowRect(ctx, paddle.x + paddle.w / 2 - 10, PAD_Y - 8, 8, 8, '#ff5f9e', { radius: 2, blur: 10 });
      }

      for (const b of balls) {
        circle(ctx, b.x, b.y, b.r, b.explosive ? '#ff8a1e' : '#fff', { blur: 20 });
        if (b.stuck) {
          const a = -Math.PI / 2 + launchAim;
          line(ctx, b.x, b.y, b.x + Math.cos(a) * 60, b.y + Math.sin(a) * 60, 'rgba(255,255,255,.35)', 2);
        }
      }

      // Effect chips
      let ex = 14;
      for (const [id, t] of effects) {
        const p = POWERS.find((pw) => pw.id === id);
        if (!p) continue;
        text(ctx, p.icon, ex, api.H - 16, { size: 18, align: 'left', color: p.color });
        ctx.fillStyle = p.color;
        ctx.fillRect(ex - 4, api.H - 6, 22 * clamp(t / 12, 0, 1), 3);
        ex += 30;
      }

      if (balls.some((b) => b.stuck)) {
        text(ctx, api.touch ? 'TAP TO LAUNCH' : 'SPACE / CLICK TO LAUNCH', api.W / 2, api.H - 88, { size: 14, color: api.colors.dim });
      }
    },
  };

  function spawnRow() {
    const cols = 11;
    const bw = (api.W - 80) / cols;
    for (let c = 0; c < cols; c++) {
      if (chance(0.25)) continue;
      bricks.push({
        x: 40 + c * bw, y: 90, w: bw - 5, h: 26,
        hp: chance(0.3) ? 2 : 1, maxHp: 2, hue: (level * 40 + c * 18) % 360, shake: 0,
      });
    }
  }
}
