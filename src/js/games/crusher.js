/**
 * Brick Crusher — a level-based breaker with 100 generated-but-fixed layouts
 * (deterministic per level number, so they are the same for everyone), an
 * endless procedural gauntlet, and upgradeable active abilities.
 */

import { text, circle, roundRect, glowRect, bar, line } from '../engine/draw.js';
import { clamp, rand, randInt, chance, pick, mulberry32, hashString, TAU } from '../core/util.js';

export const config = { width: 900, height: 680, music: 'neon-drive',
  touch: { buttons: [{ action: 'action', label: 'LAUNCH' }], hint: 'Drag to move the paddle' },
};

const TOTAL_LEVELS = 100;

const ABILITIES = [
  { id: 'nova', name: 'Nova Blast', cd: 14, icon: '💥', desc: 'Destroys nearby bricks' },
  { id: 'slow', name: 'Time Dilation', cd: 18, icon: '⏳', desc: 'Halves ball speed for 5s' },
  { id: 'wall', name: 'Safety Net', cd: 22, icon: '🛡️', desc: 'Blocks one fall' },
];

/** Deterministic layout for a given level index. */
function layoutFor(level) {
  const rng = mulberry32(hashString(`crusher-level-${level}`));
  const cols = 12;
  const rows = clamp(4 + Math.floor(level / 8), 4, 10);
  const shape = level % 8;
  const cells = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let present = true;
      const midC = (cols - 1) / 2;
      switch (shape) {
        case 0: present = true; break;
        case 1: present = (r + c) % 2 === 0; break;
        case 2: present = Math.abs(c - midC) <= rows - 1 - r; break;
        case 3: present = r === 0 || r === rows - 1 || c === 0 || c === cols - 1; break;
        case 4: present = Math.abs(c - midC) > 1.2 || r > rows / 2; break;
        case 5: present = (c % 4 !== 3); break;
        case 6: present = rng() > 0.22; break;
        default: present = Math.sin(c * 0.9 + r) > -0.4; break;
      }
      if (!present) continue;
      const roll = rng();
      const hp = roll > 0.9 ? 4 : roll > 0.72 ? 3 : roll > 0.45 ? 2 : 1;
      cells.push({ c, r, hp: Math.min(hp + Math.floor(level / 25), 6), special: rng() > 0.94 ? 'explosive' : rng() > 0.9 ? 'steel' : null });
    }
  }
  return { cols, rows, cells };
}

export function create(api) {
  const endless = api.mode === 'endless';
  const abilityRun = api.mode === 'abilities';
  const saved = api.load({ level: 1, abilityLevels: {} });

  let level = endless ? 1 : clamp(saved.level || 1, 1, TOTAL_LEVELS);
  let paddle, balls, bricks, drops, lives, cleared, abilityCd, abilityIndex, netCharges, slowTimer;

  const PAD_Y = api.H - 44;
  paddle = { x: api.W / 2, w: 130, h: 15, speed: 700 };
  drops = [];
  lives = 3;
  cleared = 0;
  abilityCd = 0;
  abilityIndex = 0;
  netCharges = 0;
  slowTimer = 0;
  buildLevel();

  function buildLevel() {
    const layout = endless ? proceduralLayout(level) : layoutFor(level);
    const marginX = 44;
    const bw = (api.W - marginX * 2) / layout.cols;
    const bh = 24;
    bricks = layout.cells.map((cell) => ({
      x: marginX + cell.c * bw,
      y: 86 + cell.r * (bh + 5),
      w: bw - 4,
      h: bh,
      hp: cell.special === 'steel' ? cell.hp + 3 : cell.hp,
      maxHp: cell.special === 'steel' ? cell.hp + 3 : cell.hp,
      special: cell.special,
      hue: (cell.r * 26 + level * 17) % 360,
      shake: 0,
    }));
    resetBall();
    api.setStat('Level', endless ? `${level} ∞` : `${level}/${TOTAL_LEVELS}`);
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
  }

  function proceduralLayout(lvl) {
    const rng = mulberry32(Date.now() ^ (lvl * 7919));
    const cols = 12;
    const rows = clamp(4 + Math.floor(lvl / 3), 4, 11);
    const cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rng() < 0.18) continue;
        cells.push({ c, r, hp: 1 + Math.floor(rng() * Math.min(5, 1 + lvl / 4)), special: rng() > 0.93 ? 'explosive' : null });
      }
    }
    return { cols, rows, cells };
  }

  function resetBall() {
    balls = [{ x: paddle.x, y: PAD_Y - 14, vx: 0, vy: 0, r: 8, stuck: true }];
  }

  function launch() {
    for (const b of balls) {
      if (!b.stuck) continue;
      b.stuck = false;
      b.vx = rand(-160, 160);
      b.vy = -460;
    }
    api.sfx('laser');
  }

  function useAbility() {
    if (!abilityRun || abilityCd > 0) return;
    const ability = ABILITIES[abilityIndex];
    abilityCd = ability.cd;
    api.sfx('powerup');
    api.float(ability.name, api.W / 2, api.H * 0.4, api.colors.n3);
    if (ability.id === 'nova') {
      const cx = paddle.x;
      for (const brick of bricks) {
        if (Math.hypot(brick.x + brick.w / 2 - cx, brick.y - PAD_Y) < 300) hitBrick(brick, 2);
      }
      api.shake(2);
      api.particles.burst(cx, PAD_Y, 60, { color: [api.colors.n1, '#fff'], speedMax: 400, glow: true, life: 0.8 });
    } else if (ability.id === 'slow') {
      slowTimer = 5;
    } else {
      netCharges++;
    }
  }

  function hitBrick(brick, dmg = 1) {
    if (brick.hp <= 0) return;
    brick.hp -= dmg;
    brick.shake = 0.16;
    api.comboHit();
    if (brick.hp <= 0) {
      api.addScore(Math.round((60 + brick.maxHp * 40) * (1 + api.combo * 0.03)));
      api.particles.burst(brick.x + brick.w / 2, brick.y + brick.h / 2, 12, {
        color: [`hsl(${brick.hue},85%,62%)`, '#fff'], speedMax: 240, life: 0.55, glow: true, gravity: 240,
      });
      if (brick.special === 'explosive') {
        api.sfx('explosion');
        api.shake(1.5);
        for (const other of bricks) {
          if (other === brick || other.hp <= 0) continue;
          if (Math.hypot(other.x - brick.x, other.y - brick.y) < 110) hitBrick(other, 2);
        }
      } else api.sfx('hit');
      if (chance(0.1)) drops.push({ x: brick.x + brick.w / 2, y: brick.y, vy: 150, kind: pick(['multi', 'wide', 'life']) });
    } else api.sfx('blip');
  }

  function loseBall() {
    if (netCharges > 0) {
      netCharges--;
      balls = [{ x: paddle.x, y: PAD_Y - 20, vx: rand(-140, 140), vy: -420, r: 8, stuck: false }];
      api.sfx('powerup');
      api.float('net saved you', api.W / 2, api.H * 0.5, api.colors.n3);
      return;
    }
    lives--;
    api.tookDamage();
    api.comboBreak();
    api.sfx('hurt');
    api.shake(2);
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    if (lives <= 0) {
      api.save({ level });
      api.gameOver({ score: cleared + (endless ? level - 1 : level - 1), extra: { 'Levels cleared': cleared } });
    } else resetBall();
  }

  function nextLevel() {
    cleared++;
    level++;
    api.addScore(1500 + level * 100);
    api.sfx('win');
    api.particles.burst(api.W / 2, api.H / 2, 80, { color: [api.colors.n1, api.colors.n3, '#fff'], speedMax: 400, glow: true, life: 1 });
    if (!endless && level > TOTAL_LEVELS) {
      api.save({ level: TOTAL_LEVELS });
      api.win({ score: TOTAL_LEVELS, extra: { 'Campaign': 'Complete!' } });
      return;
    }
    if (!endless) api.save({ level });
    paddle.w = 130;
    buildLevel();
  }

  return {
    update(dt) {
      const mouse = api.input.mouse;
      if (mouse.inside) paddle.x = mouse.x;
      const ax = (api.input.down('right') ? 1 : 0) - (api.input.down('left') ? 1 : 0);
      paddle.x = clamp(paddle.x + ax * paddle.speed * dt, paddle.w / 2, api.W - paddle.w / 2);

      if (api.input.pressed('action')) {
        if (balls.some((b) => b.stuck)) launch();
      }
      if (api.input.keyPressed('KeyE')) useAbility();
      if (api.input.pressed('action2')) abilityIndex = (abilityIndex + 1) % ABILITIES.length;

      abilityCd = Math.max(0, abilityCd - dt);
      slowTimer = Math.max(0, slowTimer - dt);
      const speedScale = slowTimer > 0 ? 0.5 : 1;

      for (const b of balls) {
        if (b.stuck) { b.x = paddle.x; b.y = PAD_Y - 14; continue; }
        b.x += b.vx * dt * speedScale;
        b.y += b.vy * dt * speedScale;
        if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx); }
        if (b.x + b.r > api.W) { b.x = api.W - b.r; b.vx = -Math.abs(b.vx); }
        if (b.y - b.r < 62) { b.y = 62 + b.r; b.vy = Math.abs(b.vy); }

        if (b.vy > 0 && b.y + b.r > PAD_Y && b.y < PAD_Y + paddle.h + 10 && Math.abs(b.x - paddle.x) < paddle.w / 2 + b.r) {
          const offset = (b.x - paddle.x) / (paddle.w / 2);
          const speed = clamp(Math.hypot(b.vx, b.vy) * 1.02, 420, 950);
          const angle = -Math.PI / 2 + offset * 1.05;
          b.vx = Math.cos(angle) * speed;
          b.vy = Math.sin(angle) * speed;
          b.y = PAD_Y - b.r;
          api.sfx('bounce');
        }

        for (const brick of bricks) {
          if (brick.hp <= 0) continue;
          if (b.x + b.r < brick.x || b.x - b.r > brick.x + brick.w) continue;
          if (b.y + b.r < brick.y || b.y - b.r > brick.y + brick.h) continue;
          const oL = b.x + b.r - brick.x;
          const oR = brick.x + brick.w - (b.x - b.r);
          const oT = b.y + b.r - brick.y;
          const oB = brick.y + brick.h - (b.y - b.r);
          const min = Math.min(oL, oR, oT, oB);
          if (min === oL || min === oR) b.vx *= -1; else b.vy *= -1;
          hitBrick(brick);
          break;
        }
        api.particles.trail(b.x, b.y, { color: api.colors.n1, size: 3, life: 0.22 });
      }

      bricks = bricks.filter((b) => b.hp > 0);
      balls = balls.filter((b) => b.y < api.H + 40);
      if (!balls.length) { loseBall(); if (!balls.length) return; }

      for (const d of drops) {
        d.y += d.vy * dt;
        if (Math.abs(d.x - paddle.x) < paddle.w / 2 + 14 && Math.abs(d.y - PAD_Y) < 22) {
          d.dead = true;
          api.sfx('powerup');
          if (d.kind === 'life') { lives++; api.setStat('Lives', '♥'.repeat(lives)); }
          else if (d.kind === 'wide') paddle.w = Math.min(230, paddle.w * 1.35);
          else {
            const src = balls[0];
            if (src) for (let i = 0; i < 2; i++) {
              balls.push({ ...src, stuck: false, vx: rand(-320, 320), vy: -Math.abs(src.vy || 460) });
            }
          }
        }
      }
      drops = drops.filter((d) => !d.dead && d.y < api.H + 20);

      for (const brick of bricks) brick.shake = Math.max(0, brick.shake - dt);
      if (bricks.length === 0) nextLevel();

      api.setStat('Bricks', bricks.length);
    },

    draw(ctx) {
      ctx.fillStyle = '#0d0612';
      ctx.fillRect(0, 0, api.W, api.H);
      line(ctx, 0, 62, api.W, 62, api.colors.n2, 2, 12);

      for (const brick of bricks) {
        const sx = brick.shake ? rand(-2.5, 2.5) : 0;
        const damage = brick.hp / brick.maxHp;
        const color = brick.special === 'steel'
          ? `hsl(220, 12%, ${40 + damage * 25}%)`
          : brick.special === 'explosive'
            ? `hsl(24, 95%, ${45 + damage * 18}%)`
            : `hsl(${brick.hue}, 82%, ${36 + damage * 24}%)`;
        glowRect(ctx, brick.x + sx, brick.y, brick.w, brick.h, color, { radius: 4, blur: brick.special ? 14 : 6 });
        if (brick.maxHp > 1) text(ctx, String(brick.hp), brick.x + brick.w / 2 + sx, brick.y + brick.h / 2, { size: 11, color: '#fff' });
        if (brick.special === 'explosive') text(ctx, '✸', brick.x + brick.w / 2 + sx, brick.y + brick.h / 2, { size: 13, color: '#fff' });
      }

      for (const d of drops) {
        circle(ctx, d.x, d.y, 11, d.kind === 'life' ? '#ff4d6d' : d.kind === 'wide' ? '#4dd2ff' : '#b4ff39', { blur: 14 });
      }

      glowRect(ctx, paddle.x - paddle.w / 2, PAD_Y, paddle.w, paddle.h, api.colors.n1, { radius: 7, blur: 20 });
      if (netCharges > 0) {
        glowRect(ctx, 0, api.H - 8, api.W, 5, api.colors.n3, { radius: 2, blur: 16 });
      }

      for (const b of balls) {
        circle(ctx, b.x, b.y, b.r, slowTimer > 0 ? '#a8e8ff' : '#fff', { blur: 20 });
      }

      if (abilityRun) {
        const ability = ABILITIES[abilityIndex];
        const ready = abilityCd <= 0;
        text(ctx, `${ability.icon} ${ability.name}  [E]`, 16, api.H - 20, {
          size: 13, align: 'left', color: ready ? api.colors.n3 : api.colors.dim,
        });
        bar(ctx, 16, api.H - 10, 160, 4, ready ? 1 : 1 - abilityCd / ability.cd, ready ? api.colors.n3 : api.colors.dim);
        text(ctx, api.touch ? 'tap to switch' : '[K] switch', 190, api.H - 20, { size: 11, align: 'left', color: api.colors.dim });
      }

      if (balls.some((b) => b.stuck)) {
        text(ctx, api.touch ? 'TAP LAUNCH' : 'SPACE TO LAUNCH', api.W / 2, api.H - 80, { size: 14, color: api.colors.dim });
      }
    },
  };
}
