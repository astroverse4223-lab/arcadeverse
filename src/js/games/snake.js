/**
 * Neon Serpent — grid snake with powerups, bombs, portals, boss hunter and
 * several rule sets layered on the same core.
 */

import { text, circle, glowRect, grid, roundRect, ring, line } from '../engine/draw.js';
import { getItem } from '../data/items.js';
import { bump, best } from '../systems/achievements.js';
import { clamp, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 960, height: 640, music: 'arcade-fever',
  touch: { pad: 'dpad', swipe: true, buttons: [{ action: 'action', label: 'BOOST' }], hint: 'Swipe or use the pad to steer' },
};

const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

const POWERUPS = [
  { id: 'speed', icon: '⚡', color: '#ffe066', dur: 6, desc: 'Speed surge' },
  { id: 'slow', icon: '🐌', color: '#7dd3fc', dur: 7, desc: 'Slow motion' },
  { id: 'ghost', icon: '👻', color: '#d0d0ff', dur: 6, desc: 'Phase through walls' },
  { id: 'magnet', icon: '🧲', color: '#ff6b6b', dur: 8, desc: 'Attract food' },
  { id: 'double', icon: '✨', color: '#b4ff39', dur: 10, desc: 'Double points' },
  { id: 'shrink', icon: '✂️', color: '#ff9ff3', dur: 0, desc: 'Trim tail' },
];

export function create(api) {
  const opts = modeOptions(api.mode);
  const cell = opts.giant ? 20 : 26;
  const cols = Math.floor(api.W / cell);
  const rows = Math.floor((api.H - 8) / cell);
  const offX = (api.W - cols * cell) / 2;
  const offY = (api.H - rows * cell) / 2;

  const skin = getItem(api.equipped.snakeSkin) || { colors: ['#34e5a1', '#1f9d6f'] };
  const skinColors = skin.colors?.length ? skin.colors : ['#34e5a1', '#1f9d6f'];

  let snake, dir, queuedDir, food, bombs, portals, powerups, activeEffects;
  let moveTimer, stepTime, alive, hunter, hunterTimer, timeLeft, shockwave;
  let eaten, boostFuel, boosting, screenPulse;

  reset();

  function reset() {
    snake = [];
    const startX = Math.floor(cols / 2);
    const startY = Math.floor(rows / 2);
    for (let i = 0; i < 4; i++) snake.push({ x: startX - i, y: startY });
    dir = [1, 0];
    queuedDir = null;
    food = [];
    bombs = [];
    portals = [];
    powerups = [];
    activeEffects = new Map();
    moveTimer = 0;
    stepTime = opts.baseStep;
    alive = true;
    hunter = null;
    hunterTimer = 0;
    timeLeft = opts.timeLimit;
    shockwave = 0;
    eaten = 0;
    boostFuel = 1;
    boosting = false;
    screenPulse = 0;

    spawnFood();
    if (opts.portals) makePortals();
    if (opts.boss) spawnHunter();
    if (opts.bombs) for (let i = 0; i < 3; i++) spawnBomb();

    api.setStat('Length', snake.length);
    if (opts.timeLimit) api.setStat('Time', Math.ceil(timeLeft));
  }

  /* ---------------- spawning ---------------- */

  function freeCell() {
    for (let attempt = 0; attempt < 300; attempt++) {
      const x = randInt(cols);
      const y = randInt(rows);
      if (snake.some((s) => s.x === x && s.y === y)) continue;
      if (bombs.some((b) => b.x === x && b.y === y)) continue;
      if (food.some((f) => f.x === x && f.y === y)) continue;
      if (portals.some((p) => p.x === x && p.y === y)) continue;
      return { x, y };
    }
    return { x: randInt(cols), y: randInt(rows) };
  }

  function spawnFood() {
    const spot = freeCell();
    const golden = chance(0.12);
    food.push({ ...spot, golden, born: 0, value: golden ? 5 : 1 });
  }

  function spawnBomb() {
    bombs.push({ ...freeCell(), fuse: 0, born: 0 });
  }

  function spawnPowerup() {
    const def = pick(POWERUPS);
    powerups.push({ ...freeCell(), def, life: 12 });
  }

  function makePortals() {
    portals = [];
    for (let pair = 0; pair < 2; pair++) {
      const a = freeCell();
      const b = freeCell();
      portals.push({ ...a, link: pair, hue: pair ? 300 : 190 });
      portals.push({ ...b, link: pair, hue: pair ? 300 : 190 });
    }
  }

  function spawnHunter() {
    hunter = { x: 2, y: 2, body: [{ x: 2, y: 2 }], len: 6, timer: 0, step: 0.16 };
  }

  /* ---------------- effects ---------------- */

  function applyPowerup(def) {
    api.sfx('powerup');
    api.float(`${def.icon} ${def.desc}`, api.W / 2, api.H * 0.2, def.color);
    screenPulse = 1;

    if (def.id === 'shrink') {
      const remove = Math.min(5, Math.max(0, snake.length - 4));
      snake.splice(snake.length - remove, remove);
      api.setStat('Length', snake.length);
      return;
    }
    activeEffects.set(def.id, { def, left: def.dur });
  }

  const hasEffect = (id) => activeEffects.has(id);

  function updateEffects(dt) {
    for (const [id, eff] of activeEffects) {
      eff.left -= dt;
      if (eff.left <= 0) activeEffects.delete(id);
    }
  }

  /* ---------------- movement ---------------- */

  function readInput() {
    if (api.input.pressed('up') && dir[1] === 0) queuedDir = DIRS.up;
    else if (api.input.pressed('down') && dir[1] === 0) queuedDir = DIRS.down;
    else if (api.input.pressed('left') && dir[0] === 0) queuedDir = DIRS.left;
    else if (api.input.pressed('right') && dir[0] === 0) queuedDir = DIRS.right;

    boosting = api.input.down('action') && boostFuel > 0.02 && snake.length > 5;
  }

  function step() {
    if (queuedDir) { dir = queuedDir; queuedDir = null; }

    const head = snake[0];
    let nx = head.x + dir[0];
    let ny = head.y + dir[1];

    const wrap = opts.wrap || hasEffect('ghost');
    if (wrap) {
      nx = (nx + cols) % cols;
      ny = (ny + rows) % rows;
    } else if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) {
      return die('wall');
    }

    // Portals
    const portal = portals.find((p) => p.x === nx && p.y === ny);
    if (portal) {
      const exit = portals.find((p) => p !== portal && p.link === portal.link);
      if (exit) {
        api.sfx('whoosh');
        api.particles.burst(gx(nx), gy(ny), 18, { color: `hsl(${portal.hue},100%,65%)`, speedMax: 160, glow: true });
        nx = exit.x + dir[0];
        ny = exit.y + dir[1];
        nx = (nx + cols) % cols;
        ny = (ny + rows) % rows;
      }
    }

    // Self collision (the tail tip moves away this step, so it is safe)
    const selfHit = snake.some((s, i) => i < snake.length - 1 && s.x === nx && s.y === ny);
    if (selfHit && !hasEffect('ghost')) return die('self');

    // Bombs
    const bombIndex = bombs.findIndex((b) => b.x === nx && b.y === ny);
    if (bombIndex >= 0) {
      const bomb = bombs[bombIndex];
      api.particles.burst(gx(bomb.x), gy(bomb.y), 40, { color: ['#ff6b35', '#ffd166', '#fff'], speedMax: 320, life: .8, glow: true, gravity: 120 });
      api.sfx('explosion');
      api.shake(2);
      return die('bomb');
    }

    // Hunter body
    if (hunter && hunter.body.some((h) => h.x === nx && h.y === ny)) return die('hunter');

    snake.unshift({ x: nx, y: ny });

    // Food
    const foodIndex = food.findIndex((f) => f.x === nx && f.y === ny);
    if (foodIndex >= 0) {
      const f = food[foodIndex];
      food.splice(foodIndex, 1);
      eaten++;
      const multiplier = (hasEffect('double') ? 2 : 1) * (1 + api.combo * 0.05);
      const gained = Math.round(f.value * 10 * multiplier);
      api.addScore(gained);
      api.comboHit();
      api.sfx('eat');
      api.particles.burst(gx(nx), gy(ny), f.golden ? 26 : 12, {
        color: f.golden ? ['#ffd166', '#fff'] : skinColors,
        speedMax: 190, life: 0.5, glow: true,
      });
      if (f.golden) api.float(`+${gained}`, gx(nx), gy(ny), '#ffd166');
      boostFuel = clamp(boostFuel + 0.18, 0, 1);

      spawnFood();
      if (opts.bombs && eaten % 3 === 0) spawnBomb();
      if (opts.powerups && chance(0.4)) spawnPowerup();
      stepTime = Math.max(opts.minStep, stepTime * opts.accel);
      api.setStat('Length', snake.length);
      best('snakeLength', snake.length);
      if (snake.length >= 100) bump('snakeLength100');
    } else {
      snake.pop();
    }

    // Powerups
    const puIndex = powerups.findIndex((p) => p.x === nx && p.y === ny);
    if (puIndex >= 0) {
      applyPowerup(powerups[puIndex].def);
      powerups.splice(puIndex, 1);
    }
  }

  function stepHunter() {
    if (!hunter) return;
    const head = snake[0];
    const dx = Math.sign(head.x - hunter.x);
    const dy = Math.sign(head.y - hunter.y);
    // Chase on the dominant axis, with a little randomness so it is beatable.
    if (chance(0.18)) {
      hunter.x = clamp(hunter.x + randInt(-1, 1), 0, cols - 1);
      hunter.y = clamp(hunter.y + randInt(-1, 1), 0, rows - 1);
    } else if (Math.abs(head.x - hunter.x) > Math.abs(head.y - hunter.y)) {
      hunter.x = clamp(hunter.x + dx, 0, cols - 1);
    } else {
      hunter.y = clamp(hunter.y + dy, 0, rows - 1);
    }
    hunter.body.unshift({ x: hunter.x, y: hunter.y });
    while (hunter.body.length > hunter.len) hunter.body.pop();
    hunter.len = Math.min(24, 6 + Math.floor(api.score / 250));
    hunter.step = Math.max(0.075, 0.17 - api.score / 40000);
  }

  function die(cause) {
    if (!alive) return;
    alive = false;
    api.tookDamage();
    if (cause === 'self') bump('snakeSelfBite');
    api.sfx('death');
    api.shake(2);
    api.flash('#ff4d6d');
    for (const s of snake) {
      api.particles.burst(gx(s.x), gy(s.y), 4, { color: skinColors, speedMax: 150, life: 0.7, glow: true });
    }
    api.gameOver({ extra: { Length: snake.length, Food: eaten } });
  }

  const gx = (cx) => offX + cx * cell + cell / 2;
  const gy = (cy) => offY + cy * cell + cell / 2;

  /* ---------------- loop ---------------- */

  return {
    update(dt) {
      if (!alive) return;
      readInput();
      updateEffects(dt);
      screenPulse = Math.max(0, screenPulse - dt * 2);

      if (opts.timeLimit) {
        timeLeft -= dt;
        api.setStat('Time', Math.max(0, Math.ceil(timeLeft)));
        if (timeLeft <= 0) {
          alive = false;
          api.win({ extra: { Length: snake.length, Food: eaten } });
          return;
        }
      }

      let speed = stepTime;
      if (hasEffect('speed')) speed *= 0.6;
      if (hasEffect('slow')) speed *= 1.7;
      if (api.assist) speed *= 1 + api.assist * 0.12;
      if (boosting) {
        speed *= 0.55;
        boostFuel = clamp(boostFuel - dt * 0.5, 0, 1);
      } else {
        boostFuel = clamp(boostFuel + dt * 0.08, 0, 1);
      }

      moveTimer += dt;
      while (moveTimer >= speed && alive) {
        moveTimer -= speed;
        step();
      }

      if (hunter && alive) {
        hunter.timer += dt;
        while (hunter.timer >= hunter.step) {
          hunter.timer -= hunter.step;
          stepHunter();
        }
      }

      // Magnet pulls food one cell per second.
      if (hasEffect('magnet')) {
        for (const f of food) {
          f.born = (f.born || 0) + dt;
          if (f.born > 0.5) {
            f.born = 0;
            const head = snake[0];
            if (Math.abs(f.x - head.x) > Math.abs(f.y - head.y)) f.x += Math.sign(head.x - f.x);
            else f.y += Math.sign(head.y - f.y);
          }
        }
      }

      for (const p of powerups) p.life -= dt;
      powerups = powerups.filter((p) => p.life > 0);

      if (opts.survival) {
        shockwave += dt;
        if (shockwave > 4) {
          shockwave = 0;
          spawnBomb();
        }
      }

      if (opts.powerups && powerups.length === 0 && chance(dt * 0.15)) spawnPowerup();

      api.musicIntensity(clamp(0.6 + snake.length / 60, 0.6, 1.3));
      api.setStat('Combo', `${api.combo}×`);
    },

    draw(ctx) {
      // Playfield
      ctx.fillStyle = '#070512';
      ctx.fillRect(0, 0, api.W, api.H);
      grid(ctx, api.W, api.H, cell, 'rgba(255,255,255,.035)', offX);

      ctx.save();
      ctx.strokeStyle = hasEffect('ghost') ? api.colors.n3 : api.colors.n1;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.5 + screenPulse * 0.5;
      roundRect(ctx, offX - 3, offY - 3, cols * cell + 6, rows * cell + 6, 8);
      ctx.stroke();
      ctx.restore();

      // Portals
      for (const p of portals) {
        const pulse = 0.6 + Math.sin(api.elapsed * 4 + p.link) * 0.4;
        ring(ctx, gx(p.x), gy(p.y), cell * 0.42 * pulse, `hsl(${p.hue},100%,65%)`, 3, 16);
        ring(ctx, gx(p.x), gy(p.y), cell * 0.22, `hsl(${p.hue},100%,80%)`, 2, 10);
      }

      // Bombs
      for (const b of bombs) {
        const pulse = 0.75 + Math.sin(api.elapsed * 7 + b.x) * 0.25;
        circle(ctx, gx(b.x), gy(b.y), cell * 0.34 * pulse, '#2a2a35');
        circle(ctx, gx(b.x), gy(b.y), cell * 0.2 * pulse, '#ff4d3d', { blur: 16 });
        text(ctx, '💣', gx(b.x), gy(b.y), { size: cell * 0.6 });
      }

      // Powerups
      for (const p of powerups) {
        const bob = Math.sin(api.elapsed * 5 + p.x) * 3;
        const fading = p.life < 3 && Math.floor(p.life * 6) % 2 === 0;
        if (fading) continue;
        circle(ctx, gx(p.x), gy(p.y) + bob, cell * 0.4, p.def.color, { blur: 18 });
        text(ctx, p.def.icon, gx(p.x), gy(p.y) + bob, { size: cell * 0.62 });
      }

      // Food
      for (const f of food) {
        const bob = Math.sin(api.elapsed * 6 + f.x * 2) * 2;
        const r = cell * (f.golden ? 0.4 : 0.32);
        circle(ctx, gx(f.x), gy(f.y) + bob, r, f.golden ? '#ffd166' : '#ff5f9e', { blur: f.golden ? 22 : 14 });
        if (f.golden) text(ctx, '★', gx(f.x), gy(f.y) + bob, { size: cell * 0.5, color: '#fff8dc' });
      }

      // Hunter
      if (hunter) {
        hunter.body.forEach((h, i) => {
          const t = i / hunter.body.length;
          const c = `hsl(${350 - t * 30}, 90%, ${60 - t * 25}%)`;
          glowRect(ctx, offX + h.x * cell + 2, offY + h.y * cell + 2, cell - 4, cell - 4, c, { radius: 5, blur: i === 0 ? 18 : 6 });
        });
        const h = hunter.body[0];
        text(ctx, '👁', gx(h.x), gy(h.y), { size: cell * 0.55 });
      }

      // Snake
      snake.forEach((s, i) => {
        const t = i / Math.max(1, snake.length - 1);
        const color = skinColors.length > 2
          ? skinColors[i % skinColors.length]
          : mixColor(skinColors[0], skinColors[1] || skinColors[0], t);
        const inset = i === 0 ? 1.5 : 2.5 + t * 1.5;
        ctx.globalAlpha = hasEffect('ghost') ? 0.65 : 1;
        glowRect(ctx, offX + s.x * cell + inset, offY + s.y * cell + inset, cell - inset * 2, cell - inset * 2, color, {
          radius: i === 0 ? 7 : 5,
          blur: i === 0 ? 20 : 5,
        });
        ctx.globalAlpha = 1;
      });

      // Eyes
      const head = snake[0];
      if (head) {
        const ex = gx(head.x) + dir[0] * cell * 0.16;
        const ey = gy(head.y) + dir[1] * cell * 0.16;
        const px = -dir[1] * cell * 0.16;
        const py = dir[0] * cell * 0.16;
        circle(ctx, ex + px, ey + py, cell * 0.09, '#04120d');
        circle(ctx, ex - px, ey - py, cell * 0.09, '#04120d');
      }

      // Boost meter
      if (snake.length > 5) {
        const bw = 140;
        ctx.fillStyle = 'rgba(255,255,255,.12)';
        roundRect(ctx, api.W - bw - 18, api.H - 22, bw, 8, 4);
        ctx.fill();
        ctx.fillStyle = boosting ? api.colors.n3 : api.colors.n1;
        roundRect(ctx, api.W - bw - 18, api.H - 22, bw * boostFuel, 8, 4);
        ctx.fill();
        text(ctx, 'BOOST', api.W - bw - 26, api.H - 18, { size: 10, align: 'right', color: api.colors.dim });
      }

      // Active effects
      let ex2 = 18;
      for (const [, eff] of activeEffects) {
        text(ctx, eff.def.icon, ex2, api.H - 18, { size: 20, align: 'left' });
        ctx.fillStyle = eff.def.color;
        ctx.fillRect(ex2 - 8, api.H - 6, 24 * (eff.left / Math.max(1, eff.def.dur)), 3);
        ex2 += 32;
      }
    },
  };
}

function modeOptions(mode) {
  const base = {
    baseStep: 0.13, minStep: 0.055, accel: 0.985,
    wrap: false, bombs: false, powerups: false, portals: false,
    boss: false, giant: false, timeLimit: 0, survival: false,
  };
  switch (mode) {
    case 'powerup': return { ...base, powerups: true, bombs: true };
    case 'portal': return { ...base, portals: true, powerups: true, giant: true };
    case 'endless': return { ...base, wrap: true, powerups: true, accel: 0.99 };
    case 'survival': return { ...base, bombs: true, survival: true, powerups: true, baseStep: 0.115 };
    case 'timeattack': return { ...base, timeLimit: 90, powerups: true, baseStep: 0.1, accel: 0.995 };
    case 'boss': return { ...base, boss: true, powerups: true, giant: true, baseStep: 0.115 };
    default: return base;
  }
}

function mixColor(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `rgb(${r},${g},${bl})`;
}
