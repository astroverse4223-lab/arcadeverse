/**
 * Gravity Shift — flip gravity to cross rooms that only work upside down.
 * Hand-authored puzzle rooms, an endless survival scroller and a speedrun.
 */

import { text, roundRect, glowRect, circle, bar, vGradient } from '../engine/draw.js';
import { bump, best } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU, formatTime } from '../core/util.js';

export const config = { width: 940, height: 600, music: 'space-drift',
  touch: { pad: 'dpad-h', buttons: [{ action: 'action', label: 'FLIP' }], hint: 'Left/right to move, FLIP to invert gravity' },
};

/**
 * Rooms are strings: '#' wall, '^' spike, 'o' coin, 'E' exit, 'P' start,
 * '-' moving platform, '=' one-way (only solid from the ground side).
 */
const ROOMS = [
  [
    '######################',
    '#P...................#',
    '#....................#',
    '#......######........#',
    '#....................#',
    '#..........o.........#',
    '#....................#',
    '#..............#####.#',
    '#...................E#',
    '######################',
  ],
  [
    '######################',
    '#P....#........o.....#',
    '#.....#..............#',
    '#.....#....#####.....#',
    '#..o..#..............#',
    '#.....#..............#',
    '#^^^^^#.....^^^^.....#',
    '#.....#..............#',
    '#.....#.............E#',
    '######################',
  ],
  [
    '######################',
    '#P..^^^....o....^^^..#',
    '#....................#',
    '#..####....####...####',
    '#....................#',
    '#....o.........o.....#',
    '#..####....####...####',
    '#....................#',
    '#....^^^........^^^.E#',
    '######################',
  ],
  [
    '######################',
    '#P...................#',
    '#..#######..#######..#',
    '#........#..#........#',
    '#..o.....#..#.....o..#',
    '#........#..#........#',
    '#..#######..#######..#',
    '#.......^^^^^^.......#',
    '#...................E#',
    '######################',
  ],
  [
    '######################',
    '#P..o..#......#..o...#',
    '#......#......#......#',
    '####...#..##..#...####',
    '#......#..##..#......#',
    '#...####..##..####...#',
    '#.........##.........#',
    '#^^^^^....##....^^^^^#',
    '#.................o.E#',
    '######################',
  ],
  [
    '######################',
    '#P...................#',
    '#.###.###.###.###.##.#',
    '#....................#',
    '#.##.###.###.###.###.#',
    '#........o...........#',
    '#.###.###.###.###.##.#',
    '#....................#',
    '#..................#E#',
    '######################',
  ],
  [
    '######################',
    '#P.....^^^^^^^^^^....#',
    '#....................#',
    '#....................#',
    '#####............#####',
    '#....................#',
    '#....................#',
    '#......^^^^^^^^^.....#',
    '#...................E#',
    '######################',
  ],
  [
    '######################',
    '#P..#....o....#......#',
    '#...#.........#......#',
    '#...#..#####..#..###.#',
    '#......#...#.........#',
    '#..o...#...#....o....#',
    '#...####...####..###.#',
    '#....................#',
    '#^^^^^^^^^^^^^^^^^^.E#',
    '######################',
  ],
  [
    '######################',
    '#P.........o.........#',
    '#..##.##.##.##.##.##.#',
    '#....................#',
    '#.##.##.##.##.##.##..#',
    '#....................#',
    '#..##.##.##.##.##.##.#',
    '#........^^^^........#',
    '#...................E#',
    '######################',
  ],
  [
    '######################',
    '#P..^^..^^..^^..^^..E#',
    '#....................#',
    '#..################..#',
    '#....................#',
    '#..################..#',
    '#....................#',
    '#..^^..^^..^^..^^....#',
    '#....................#',
    '######################',
  ],
];

export function create(api) {
  const survival = api.mode === 'survival';
  const speedrun = api.mode === 'speed';

  const TILE = 40;
  const GRAV = 2100;

  let roomIndex, map, cols, rows, ox, oy, player, coins, exitCell, flips, roomsDone;
  let ended, gravityDir, scrollX, hazards, timeLeft, roomStart, flipCooldown;

  roomIndex = 0;
  roomsDone = 0;
  flips = 0;
  ended = false;
  gravityDir = 1;
  scrollX = 0;
  timeLeft = speedrun ? 90 : 0;
  flipCooldown = 0;

  if (survival) buildSurvival();
  else loadRoom(0);

  function loadRoom(index) {
    const layout = ROOMS[index % ROOMS.length];
    map = layout.map((r) => r.split(''));
    rows = map.length;
    cols = map[0].length;
    ox = (api.W - cols * TILE) / 2;
    oy = (api.H - rows * TILE) / 2 + 10;

    coins = [];
    let start = { x: 1, y: 1 };
    exitCell = { x: cols - 2, y: rows - 2 };

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const ch = map[y][x];
        if (ch === 'P') { start = { x, y }; map[y][x] = '.'; }
        else if (ch === 'E') { exitCell = { x, y }; }
        else if (ch === 'o') { coins.push({ x, y, taken: false }); map[y][x] = '.'; }
      }
    }

    player = {
      x: ox + start.x * TILE + TILE / 2,
      y: oy + start.y * TILE + TILE / 2,
      vx: 0, vy: 0, w: 22, h: 26, grounded: false, face: 1,
    };
    gravityDir = 1;
    roomStart = api.elapsed;
    api.setStat('Room', `${roomsDone + 1}${speedrun ? '/10' : ''}`);
  }

  function buildSurvival() {
    map = null;
    hazards = [];
    scrollX = 0;
    player = { x: 200, y: api.H / 2, vx: 0, vy: 0, w: 22, h: 26, grounded: false, face: 1 };
    coins = [];
  }

  const solidAt = (px, py) => {
    if (!map) return false;
    const gx = Math.floor((px - ox) / TILE);
    const gy = Math.floor((py - oy) / TILE);
    if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return true;
    return map[gy][gx] === '#';
  };

  const spikeAt = (px, py) => {
    if (!map) return false;
    const gx = Math.floor((px - ox) / TILE);
    const gy = Math.floor((py - oy) / TILE);
    if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return false;
    return map[gy][gx] === '^';
  };

  function flip() {
    if (flipCooldown > 0) return;
    flipCooldown = 0.18;
    gravityDir *= -1;
    flips++;
    best('gravityFlips', flips);
    api.sfx('whoosh');
    api.shake(0.7);
    api.particles.burst(player.x, player.y, 16, {
      color: [api.colors.n1, '#fff'], speedMax: 200, life: 0.5, glow: true,
    });
  }

  function die() {
    if (ended) return;
    ended = true;
    api.tookDamage();
    api.sfx('death');
    api.shake(3);
    api.flash('rgba(255,80,90,.35)');
    api.particles.burst(player.x, player.y, 40, { color: [api.colors.n1, '#fff'], speedMax: 300, life: 0.8 });
    api.gameOver({ score: roomsDone, extra: { Rooms: roomsDone, Flips: flips } });
  }

  function completeRoom() {
    roomsDone++;
    api.addScore(500 + roomsDone * 150);
    api.sfx('win');
    api.particles.burst(player.x, player.y, 40, { color: [api.colors.n3, '#fff'], speedMax: 300, glow: true });

    if (speedrun && roomsDone >= 10) {
      ended = true;
      api.win({ score: roomsDone, extra: { Time: formatTime(api.elapsed, true), Flips: flips } });
      return;
    }
    roomIndex++;
    loadRoom(roomIndex);
  }

  return {
    update(dt) {
      if (ended) return;
      flipCooldown = Math.max(0, flipCooldown - dt);

      if (speedrun) {
        timeLeft -= dt;
        api.setStat('Time', Math.max(0, Math.ceil(timeLeft)));
        if (timeLeft <= 0) { die(); return; }
      }

      if (api.input.pressed('action') || api.input.pressed('up')) flip();

      const ax = (api.input.down('right') ? 1 : 0) - (api.input.down('left') ? 1 : 0);
      player.vx += ax * 2000 * dt;
      player.vx *= 0.85 ** (dt * 60);
      player.vx = clamp(player.vx, -300, 300);
      if (ax) player.face = Math.sign(ax);

      player.vy += GRAV * gravityDir * dt;
      player.vy = clamp(player.vy, -900, 900);

      if (survival) {
        updateSurvival(dt);
        return;
      }

      // Horizontal
      const nx = player.x + player.vx * dt;
      if (!solidAt(nx - player.w / 2, player.y - player.h / 2) && !solidAt(nx + player.w / 2, player.y - player.h / 2)
        && !solidAt(nx - player.w / 2, player.y + player.h / 2) && !solidAt(nx + player.w / 2, player.y + player.h / 2)) {
        player.x = nx;
      } else player.vx = 0;

      // Vertical
      const ny = player.y + player.vy * dt;
      const topY = ny - player.h / 2;
      const botY = ny + player.h / 2;
      const hitsVertical = solidAt(player.x - player.w / 2 + 2, gravityDir > 0 ? botY : topY)
        || solidAt(player.x + player.w / 2 - 2, gravityDir > 0 ? botY : topY);
      if (hitsVertical) {
        player.vy = 0;
        player.grounded = true;
        // Snap flush to the surface.
        const edge = gravityDir > 0 ? botY : topY;
        const gy = Math.floor((edge - oy) / TILE);
        player.y = gravityDir > 0
          ? oy + gy * TILE - player.h / 2 - 0.1
          : oy + (gy + 1) * TILE + player.h / 2 + 0.1;
      } else {
        player.y = ny;
        player.grounded = false;
      }

      // Hazards
      const corners = [
        [player.x - player.w / 2 + 4, player.y - player.h / 2 + 4],
        [player.x + player.w / 2 - 4, player.y - player.h / 2 + 4],
        [player.x - player.w / 2 + 4, player.y + player.h / 2 - 4],
        [player.x + player.w / 2 - 4, player.y + player.h / 2 - 4],
      ];
      if (corners.some(([cx, cy]) => spikeAt(cx, cy))) { die(); return; }
      if (player.y < oy - 60 || player.y > oy + rows * TILE + 60) { die(); return; }

      for (const c of coins) {
        if (c.taken) continue;
        const cx = ox + c.x * TILE + TILE / 2;
        const cy = oy + c.y * TILE + TILE / 2;
        if (Math.hypot(cx - player.x, cy - player.y) < 22) {
          c.taken = true;
          api.addScore(150);
          api.comboHit();
          api.sfx('coin');
          api.particles.burst(cx, cy, 12, { color: api.colors.gold, speedMax: 180, glow: true });
        }
      }

      const ex = ox + exitCell.x * TILE + TILE / 2;
      const ey = oy + exitCell.y * TILE + TILE / 2;
      if (Math.hypot(ex - player.x, ey - player.y) < 26) completeRoom();

      api.setStat('Flips', flips);
      api.setScore(Math.max(api.score, roomsDone));
    },

    draw(ctx) {
      vGradient(ctx, 0, 0, api.W, api.H, '#0d1730', '#050914');

      if (survival) { drawSurvival(ctx); return; }

      // Gravity direction indicator
      ctx.save();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = api.colors.n1;
      for (let i = 0; i < 20; i++) {
        const x = (i / 20) * api.W + ((api.elapsed * 40) % 40);
        const y = gravityDir > 0 ? ((api.elapsed * 90) % api.H) : api.H - ((api.elapsed * 90) % api.H);
        ctx.fillRect(x, y, 2, 14 * gravityDir);
      }
      ctx.restore();

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const ch = map[y][x];
          const px = ox + x * TILE;
          const py = oy + y * TILE;
          if (ch === '#') {
            glowRect(ctx, px, py, TILE, TILE, '#2a3a62', { radius: 3, blur: 0 });
            ctx.strokeStyle = 'rgba(143,214,255,.25)';
            ctx.lineWidth = 1;
            ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
          } else if (ch === '^') {
            ctx.fillStyle = '#ff4d6d';
            ctx.shadowColor = '#ff4d6d';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(px + 3, py + TILE - 3);
            ctx.lineTo(px + TILE / 2, py + 5);
            ctx.lineTo(px + TILE - 3, py + TILE - 3);
            ctx.fill();
            ctx.shadowBlur = 0;
          }
        }
      }

      for (const c of coins) {
        if (c.taken) continue;
        const cx = ox + c.x * TILE + TILE / 2;
        const cy = oy + c.y * TILE + TILE / 2 + Math.sin(api.elapsed * 4 + c.x) * 3;
        circle(ctx, cx, cy, 8, api.colors.gold, { blur: 16 });
      }

      const ex = ox + exitCell.x * TILE + TILE / 2;
      const ey = oy + exitCell.y * TILE + TILE / 2;
      const pulse = 0.75 + Math.sin(api.elapsed * 5) * 0.25;
      circle(ctx, ex, ey, 18 * pulse, api.colors.n3, { blur: 26 });
      text(ctx, '⛩', ex, ey, { size: 24 });

      drawPlayer(ctx);

      text(ctx, `Room ${roomsDone + 1}${speedrun ? ' / 10' : ''}  ·  ${flips} flips`, api.W / 2, 24, { size: 13, color: api.colors.dim });
      text(ctx, api.touch ? 'FLIP inverts gravity' : 'SPACE flips gravity', api.W / 2, api.H - 16, { size: 11, color: api.colors.dim });
    },
  };

  function updateSurvival(dt) {
    scrollX += (240 + api.elapsed * 6) * dt;
    api.setScore(Math.round(scrollX / 20));
    api.setStat('Distance', `${Math.round(scrollX / 20)}m`);

    const ceilingY = 70;
    const floorY = api.H - 70;
    player.x = clamp(player.x + player.vx * dt, 40, api.W * 0.6);
    player.y += player.vy * dt;
    if (player.y > floorY - player.h / 2) { player.y = floorY - player.h / 2; player.vy = 0; player.grounded = true; }
    if (player.y < ceilingY + player.h / 2) { player.y = ceilingY + player.h / 2; player.vy = 0; player.grounded = true; }

    if (!hazards) hazards = [];
    if (chance(dt * (1.6 + api.elapsed * 0.02))) {
      const fromTop = chance(0.5);
      hazards.push({
        x: api.W + 40,
        y: fromTop ? ceilingY : floorY,
        h: rand(50, 150),
        w: rand(24, 46),
        fromTop,
      });
    }
    if (chance(dt * 0.7)) {
      coins.push({ px: api.W + 30, py: rand(ceilingY + 40, floorY - 40), taken: false });
    }

    const speed = 240 + api.elapsed * 6;
    for (const h of hazards) h.x -= speed * dt;
    hazards = hazards.filter((h) => h.x > -80);
    for (const c of coins) c.px -= speed * dt;
    coins = coins.filter((c) => c.px > -40 && !c.taken);

    for (const h of hazards) {
      const hy = h.fromTop ? h.y : h.y - h.h;
      if (player.x + player.w / 2 > h.x && player.x - player.w / 2 < h.x + h.w
        && player.y + player.h / 2 > hy && player.y - player.h / 2 < hy + h.h) {
        die();
        return;
      }
    }
    for (const c of coins) {
      if (Math.hypot(c.px - player.x, c.py - player.y) < 22) {
        c.taken = true;
        api.addScore(120);
        api.comboHit();
        api.sfx('coin');
      }
    }
    api.setStat('Flips', flips);
  }

  function drawSurvival(ctx) {
    const ceilingY = 70;
    const floorY = api.H - 70;
    ctx.fillStyle = '#1a2440';
    ctx.fillRect(0, 0, api.W, ceilingY);
    ctx.fillRect(0, floorY, api.W, api.H - floorY);
    ctx.fillStyle = api.colors.n1;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(0, ceilingY - 3, api.W, 3);
    ctx.fillRect(0, floorY, api.W, 3);
    ctx.globalAlpha = 1;

    for (const h of (hazards || [])) {
      const hy = h.fromTop ? h.y : h.y - h.h;
      glowRect(ctx, h.x, hy, h.w, h.h, '#ff4d6d', { radius: 3, blur: 14 });
    }
    for (const c of coins) {
      if (c.taken) continue;
      circle(ctx, c.px, c.py, 8, api.colors.gold, { blur: 14 });
    }
    drawPlayer(ctx);
    text(ctx, `${Math.round(scrollX / 20)} m  ·  ${flips} flips`, api.W / 2, 32, { size: 20, color: '#fff', blur: 12 });
  }

  function drawPlayer(ctx) {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.scale(player.face, gravityDir);
    roundRect(ctx, -player.w / 2, -player.h / 2, player.w, player.h, 5);
    ctx.fillStyle = api.colors.n1;
    ctx.shadowColor = api.colors.n1;
    ctx.shadowBlur = 18;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#04070f';
    ctx.beginPath();
    ctx.arc(4, -3, 3, 0, TAU);
    ctx.fill();
    ctx.restore();
    // Gravity arrow above the player
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    text(ctx, gravityDir > 0 ? '↓' : '↑', player.x, player.y - gravityDir * 30, { size: 16, color: 'rgba(255,255,255,.5)' });
  }
}
