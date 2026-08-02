/**
 * Maze Escape — procedural mazes with fog of war, keys, gates, monsters,
 * teleporters, treasure, moving walls and a descent counter.
 */

import { text, circle, roundRect, ring, glowRect } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, shuffle, TAU, formatTime } from '../core/util.js';

export const config = { width: 940, height: 640, music: 'midnight-run',
  touch: { pad: 'dpad', swipe: true, buttons: [{ action: 'action', label: 'PING' }], hint: 'Swipe or use the pad to move' },
};

const DIFF = {
  easy: { size: 13, fog: 0, monsters: 0, keys: 0, moving: 0, time: 0, treasure: 3 },
  medium: { size: 17, fog: 5.5, monsters: 0, keys: 1, moving: 0, time: 0, treasure: 4 },
  hard: { size: 21, fog: 4.5, monsters: 2, keys: 2, moving: 0, time: 150, treasure: 5 },
  insane: { size: 25, fog: 4, monsters: 3, keys: 2, moving: 6, time: 120, treasure: 6 },
  nightmare: { size: 29, fog: 3.2, monsters: 5, keys: 3, moving: 10, time: 100, treasure: 8 },
  endless: { size: 15, fog: 5, monsters: 1, keys: 1, moving: 2, time: 0, treasure: 3, endless: true },
};

export function create(api) {
  const diff = DIFF[api.mode] || DIFF.medium;
  let level, size, cells, player, exitCell, monsters, keys, gates, teleports, treasures, movers;
  let fog, timeLeft, depth, pingTimer, won, transition, powerups, held;

  depth = 0;
  buildLevel();

  function buildLevel() {
    depth++;
    // Endless mode ramps the size and hazard count with depth.
    const growth = diff.endless ? Math.min(12, Math.floor(depth / 2) * 2) : 0;
    size = diff.size + growth;
    if (size % 2 === 0) size++;

    cells = generateMaze(size, size);
    carveLoops(cells, size, diff.endless ? 0.06 + depth * 0.004 : 0.05);

    player = { x: 1, y: 1, px: 1, py: 1, moveT: 0, dir: 0 };
    exitCell = { x: size - 2, y: size - 2 };
    fog = diff.fog ? diff.fog + (diff.endless ? -Math.min(2, depth * 0.08) : 0) : 0;
    timeLeft = diff.time ? diff.time - (diff.endless ? 0 : 0) : 0;
    pingTimer = 0;
    transition = 0;
    won = false;
    held = { keys: 0 };

    const open = [];
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (!cells[y][x] && !(x <= 2 && y <= 2) && !(x >= size - 3 && y >= size - 3)) open.push({ x, y });
      }
    }
    const spots = shuffle(open);
    let idx = 0;
    const take = () => spots[idx++] || { x: 1, y: 1 };

    const monsterCount = diff.monsters + (diff.endless ? Math.floor(depth / 3) : 0);
    monsters = Array.from({ length: monsterCount }, () => {
      const spot = take();
      return { x: spot.x, y: spot.y, px: spot.x, py: spot.y, t: 0, speed: 0.34 - Math.min(0.14, depth * 0.01), path: [], kind: chance(0.3) ? 'hunter' : 'wanderer' };
    });

    const keyCount = diff.keys + (diff.endless ? Math.floor(depth / 4) : 0);
    keys = Array.from({ length: keyCount }, () => ({ ...take(), taken: false }));
    gates = keyCount ? [{ ...gatePosition() }] : [];

    teleports = [];
    if (diff.moving || diff.endless || api.mode === 'hard') {
      for (let i = 0; i < 2; i++) {
        const a = take(); const b = take();
        teleports.push({ ...a, link: i }, { ...b, link: i });
      }
    }

    treasures = Array.from({ length: diff.treasure }, () => ({ ...take(), taken: false, value: chance(0.25) ? 250 : 80 }));
    powerups = Array.from({ length: diff.fog ? 2 : 0 }, () => ({ ...take(), taken: false, kind: chance(0.5) ? 'light' : 'freeze' }));

    movers = [];
    for (let i = 0; i < diff.moving; i++) {
      const spot = take();
      movers.push({ x: spot.x, y: spot.y, t: rand(0, 3), open: true, period: rand(2.2, 4) });
    }

    api.setStat('Depth', depth);
    api.setStat('Keys', `${held.keys}/${keys.length}`);
    if (diff.time) api.setStat('Time', Math.ceil(timeLeft));
  }

  function gatePosition() {
    // Put the gate on the corridor leading to the exit.
    for (let d = 2; d < size; d++) {
      const x = size - 2 - d;
      if (x > 1 && !cells[size - 2][x]) return { x, y: size - 2, open: false };
    }
    return { x: size - 3, y: size - 2, open: false };
  }

  const isWall = (x, y) => x < 0 || y < 0 || x >= size || y >= size || cells[y][x] === 1;

  function blocked(x, y) {
    if (isWall(x, y)) return true;
    if (gates.some((g) => !g.open && g.x === x && g.y === y)) return true;
    if (movers.some((m) => !m.open && m.x === x && m.y === y)) return true;
    return false;
  }

  function tryMove(dx, dy) {
    const nx = player.x + dx;
    const ny = player.y + dy;
    if (blocked(nx, ny)) {
      api.sfx('tick');
      return;
    }
    player.x = nx;
    player.y = ny;
    player.moveT = 0;
    player.dir = dx > 0 ? 0 : dx < 0 ? Math.PI : dy > 0 ? Math.PI / 2 : -Math.PI / 2;
    api.sfx('step');
    onEnter();
  }

  function onEnter() {
    const k = keys.find((key) => !key.taken && key.x === player.x && key.y === player.y);
    if (k) {
      k.taken = true;
      held.keys++;
      api.sfx('coin');
      api.addScore(50);
      api.setStat('Keys', `${held.keys}/${keys.length}`);
      api.particles.burst(cx(player.x), cy(player.y), 18, { color: ['#ffd166', '#fff'], speedMax: 160, glow: true });
      if (held.keys >= keys.length) {
        for (const g of gates) g.open = true;
        api.float('gate opened', api.W / 2, 70, api.colors.n3);
        api.sfx('unlock');
      }
    }

    const t = treasures.find((tr) => !tr.taken && tr.x === player.x && tr.y === player.y);
    if (t) {
      t.taken = true;
      api.addScore(t.value);
      api.comboHit();
      api.sfx('gem');
      api.float(`+${t.value}`, cx(player.x), cy(player.y), '#ffd166');
      api.particles.burst(cx(player.x), cy(player.y), 20, { color: ['#ffd166', '#b4ff39'], speedMax: 180, glow: true });
    }

    const p = powerups.find((pu) => !pu.taken && pu.x === player.x && pu.y === player.y);
    if (p) {
      p.taken = true;
      api.sfx('powerup');
      if (p.kind === 'light') { fog = fog ? fog * 2.2 : 0; api.float('light burst', api.W / 2, 70, '#ffd166'); }
      else { for (const m of monsters) m.frozen = 4; api.float('monsters frozen', api.W / 2, 70, '#7dfce0'); }
    }

    const tp = teleports.find((z) => z.x === player.x && z.y === player.y);
    if (tp && !player.justTeleported) {
      const exit = teleports.find((z) => z !== tp && z.link === tp.link);
      if (exit) {
        api.sfx('whoosh');
        api.particles.burst(cx(player.x), cy(player.y), 24, { color: '#c77dff', speedMax: 200, glow: true });
        player.x = exit.x;
        player.y = exit.y;
        player.justTeleported = true;
        setTimeout(() => { player.justTeleported = false; }, 260);
      }
    }

    if (player.x === exitCell.x && player.y === exitCell.y) escape();
  }

  function escape() {
    if (won) return;
    won = true;
    const timeBonus = diff.time ? Math.max(0, Math.round(timeLeft * 8)) : 0;
    api.addScore(500 + depth * 100 + timeBonus);
    api.sfx('win');
    api.particles.burst(cx(exitCell.x), cy(exitCell.y), 50, { color: [api.colors.n1, '#fff'], speedMax: 300, glow: true, life: 1 });

    if (api.elapsed < 30) bump('mazeFast');

    if (diff.endless) {
      api.float(`level ${depth} cleared`, api.W / 2, api.H / 2, api.colors.n3);
      transition = 0.9;
    } else {
      api.win({ score: depth, extra: { 'Time': formatTime(api.elapsed), 'Treasure': treasures.filter((t) => t.taken).length } });
    }
  }

  function caught() {
    api.tookDamage();
    api.sfx('hurt');
    api.shake(2);
    api.flash('#ff4d6d');
    api.gameOver({ score: depth, extra: { 'Reached depth': depth } });
  }

  /* ---------------- monster AI ---------------- */

  function stepMonster(m) {
    if (m.frozen > 0) return;
    const options = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !isWall(m.x + dx, m.y + dy));
    if (!options.length) return;

    if (m.kind === 'hunter') {
      // Breadth-first step toward the player, capped so it stays cheap.
      const next = bfsStep(m, player, cells, size);
      if (next) { m.x = next.x; m.y = next.y; return; }
    }
    const seen = Math.hypot(m.x - player.x, m.y - player.y) < 6;
    if (seen) {
      options.sort((a, b) =>
        Math.hypot(m.x + a[0] - player.x, m.y + a[1] - player.y) -
        Math.hypot(m.x + b[0] - player.x, m.y + b[1] - player.y));
      const [dx, dy] = chance(0.75) ? options[0] : pick(options);
      m.x += dx; m.y += dy;
    } else {
      const [dx, dy] = pick(options);
      m.x += dx; m.y += dy;
    }
  }

  const cellSize = () => Math.floor(Math.min((api.W - 40) / size, (api.H - 40) / size));
  const originX = () => (api.W - cellSize() * size) / 2;
  const originY = () => (api.H - cellSize() * size) / 2;
  const cx = (x) => originX() + x * cellSize() + cellSize() / 2;
  const cy = (y) => originY() + y * cellSize() + cellSize() / 2;

  return {
    update(dt) {
      if (won && transition > 0) {
        transition -= dt;
        if (transition <= 0) buildLevel();
        return;
      }
      if (won) return;

      if (diff.time) {
        timeLeft -= dt;
        api.setStat('Time', Math.max(0, Math.ceil(timeLeft)));
        if (timeLeft <= 0) { caught(); return; }
      }

      player.moveT += dt;
      const repeatRate = 0.11;
      if (api.input.pressed('up')) tryMove(0, -1);
      else if (api.input.pressed('down')) tryMove(0, 1);
      else if (api.input.pressed('left')) tryMove(-1, 0);
      else if (api.input.pressed('right')) tryMove(1, 0);
      else if (player.moveT > repeatRate) {
        if (api.input.down('up')) tryMove(0, -1);
        else if (api.input.down('down')) tryMove(0, 1);
        else if (api.input.down('left')) tryMove(-1, 0);
        else if (api.input.down('right')) tryMove(1, 0);
      }

      if (api.input.pressed('action') && pingTimer <= 0) {
        pingTimer = 6;
        api.sfx('reveal');
      }
      pingTimer = Math.max(0, pingTimer - dt);

      // Smooth interpolation for drawing
      player.px += (player.x - player.px) * Math.min(1, dt * 18);
      player.py += (player.y - player.py) * Math.min(1, dt * 18);

      for (const m of monsters) {
        if (m.frozen > 0) m.frozen -= dt;
        m.t += dt;
        while (m.t >= m.speed) {
          m.t -= m.speed;
          stepMonster(m);
        }
        m.px += (m.x - m.px) * Math.min(1, dt * 12);
        m.py += (m.y - m.py) * Math.min(1, dt * 12);
        if (Math.abs(m.px - player.px) < 0.6 && Math.abs(m.py - player.py) < 0.6) { caught(); return; }
      }

      for (const mv of movers) {
        mv.t += dt;
        if (mv.t > mv.period) {
          mv.t = 0;
          mv.open = !mv.open;
          if (mv.x === player.x && mv.y === player.y && !mv.open) { caught(); return; }
        }
      }

      api.setScore(Math.max(api.score, 0));
    },

    draw(ctx) {
      const cs = cellSize();
      const ox = originX();
      const oy = originY();

      ctx.fillStyle = '#06040f';
      ctx.fillRect(0, 0, api.W, api.H);

      const ping = pingTimer > 4;
      const sight = fog ? (ping ? fog * 3 : fog) : Infinity;

      // Walls
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const d = Math.hypot(x - player.px, y - player.py);
          if (d > sight + 1.5) continue;
          const vis = fog ? clamp(1 - (d - sight * 0.55) / (sight * 0.45), 0.06, 1) : 1;
          if (cells[y][x] === 1) {
            ctx.globalAlpha = vis;
            const shade = 26 + ((x * 7 + y * 13) % 18);
            ctx.fillStyle = `rgb(${shade},${shade + 8},${shade + 26})`;
            ctx.fillRect(ox + x * cs, oy + y * cs, cs, cs);
            ctx.strokeStyle = `rgba(140,120,255,${0.14 * vis})`;
            ctx.lineWidth = 1;
            ctx.strokeRect(ox + x * cs + 0.5, oy + y * cs + 0.5, cs - 1, cs - 1);
          } else {
            ctx.globalAlpha = vis * 0.5;
            ctx.fillStyle = '#0d0a20';
            ctx.fillRect(ox + x * cs, oy + y * cs, cs, cs);
          }
        }
      }
      ctx.globalAlpha = 1;

      const visible = (x, y) => !fog || Math.hypot(x - player.px, y - player.py) < sight + 0.6 || ping;

      // Exit
      if (visible(exitCell.x, exitCell.y)) {
        const pulse = 0.7 + Math.sin(api.elapsed * 4) * 0.3;
        glowRect(ctx, ox + exitCell.x * cs + 3, oy + exitCell.y * cs + 3, cs - 6, cs - 6, api.colors.n3, { radius: 4, blur: 22 * pulse });
        text(ctx, '⛩', cx(exitCell.x), cy(exitCell.y), { size: cs * 0.7 });
      }

      // Teleporters
      for (const t of teleports) {
        if (!visible(t.x, t.y)) continue;
        ring(ctx, cx(t.x), cy(t.y), cs * 0.32 * (0.8 + Math.sin(api.elapsed * 5 + t.link) * 0.2), '#c77dff', 3, 14);
      }

      // Movers
      for (const mv of movers) {
        if (!visible(mv.x, mv.y)) continue;
        if (mv.open) {
          ctx.globalAlpha = 0.3;
          ctx.strokeStyle = api.colors.danger;
          ctx.lineWidth = 2;
          ctx.strokeRect(ox + mv.x * cs + 4, oy + mv.y * cs + 4, cs - 8, cs - 8);
          ctx.globalAlpha = 1;
        } else {
          glowRect(ctx, ox + mv.x * cs + 1, oy + mv.y * cs + 1, cs - 2, cs - 2, '#8b3a3a', { radius: 3, blur: 10 });
        }
      }

      // Gates
      for (const g of gates) {
        if (g.open || !visible(g.x, g.y)) continue;
        glowRect(ctx, ox + g.x * cs + 2, oy + g.y * cs + 2, cs - 4, cs - 4, '#ffb03a', { radius: 3, blur: 14 });
        text(ctx, '🔒', cx(g.x), cy(g.y), { size: cs * 0.55 });
      }

      // Pickups
      for (const k of keys) {
        if (k.taken || !visible(k.x, k.y)) continue;
        text(ctx, '🔑', cx(k.x), cy(k.y) + Math.sin(api.elapsed * 4 + k.x) * 2, { size: cs * 0.6 });
      }
      for (const t of treasures) {
        if (t.taken || !visible(t.x, t.y)) continue;
        text(ctx, t.value > 100 ? '💎' : '🪙', cx(t.x), cy(t.y) + Math.sin(api.elapsed * 3 + t.y) * 2, { size: cs * 0.55 });
      }
      for (const p of powerups) {
        if (p.taken || !visible(p.x, p.y)) continue;
        text(ctx, p.kind === 'light' ? '🔦' : '❄️', cx(p.x), cy(p.y), { size: cs * 0.55 });
      }

      // Monsters
      for (const m of monsters) {
        if (!visible(m.x, m.y)) continue;
        const bob = Math.sin(api.elapsed * 6 + m.x) * 2;
        circle(ctx, ox + m.px * cs + cs / 2, oy + m.py * cs + cs / 2 + bob, cs * 0.34, m.frozen > 0 ? '#7dd3fc' : '#ff4d6d', { blur: 16 });
        text(ctx, m.frozen > 0 ? '🥶' : (m.kind === 'hunter' ? '👹' : '👾'), ox + m.px * cs + cs / 2, oy + m.py * cs + cs / 2 + bob, { size: cs * 0.5 });
      }

      // Player
      const pxp = ox + player.px * cs + cs / 2;
      const pyp = oy + player.py * cs + cs / 2;
      circle(ctx, pxp, pyp, cs * 0.3, api.colors.n1, { blur: 20 });
      circle(ctx, pxp, pyp, cs * 0.15, '#fff');

      // Fog mask
      if (fog) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        const r = sight * cs;
        const g = ctx.createRadialGradient(pxp, pyp, r * 0.25, pxp, pyp, r);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.7, 'rgba(90,90,120,1)');
        g.addColorStop(1, 'rgba(6,4,14,1)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, api.W, api.H);
        ctx.restore();
      }

      if (won && transition > 0) {
        ctx.fillStyle = `rgba(4,3,12,${clamp(1 - transition, 0, 1)})`;
        ctx.fillRect(0, 0, api.W, api.H);
      }

      if (pingTimer <= 0) {
        text(ctx, api.touch ? 'PING reveals the maze' : 'SPACE — map ping', 14, api.H - 14, { size: 11, align: 'left', color: api.colors.dim });
      }
    },
  };
}

/* ------------------------------------------------------------------ *
 * Maze generation — iterative randomised DFS on an odd-sized grid     *
 * ------------------------------------------------------------------ */

function generateMaze(w, h) {
  const cells = Array.from({ length: h }, () => new Array(w).fill(1));
  const stack = [{ x: 1, y: 1 }];
  cells[1][1] = 0;

  while (stack.length) {
    const cur = stack[stack.length - 1];
    const dirs = shuffle([[2, 0], [-2, 0], [0, 2], [0, -2]]);
    let moved = false;
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx <= 0 || ny <= 0 || nx >= w - 1 || ny >= h - 1) continue;
      if (cells[ny][nx] === 0) continue;
      cells[ny][nx] = 0;
      cells[cur.y + dy / 2][cur.x + dx / 2] = 0;
      stack.push({ x: nx, y: ny });
      moved = true;
      break;
    }
    if (!moved) stack.pop();
  }

  // Guarantee the exit corner is reachable.
  cells[h - 2][w - 2] = 0;
  cells[h - 2][w - 3] = 0;
  cells[h - 3][w - 2] = 0;
  return cells;
}

/** Knock out extra walls so the maze has loops instead of one true path. */
function carveLoops(cells, size, ratio) {
  const targets = Math.floor(size * size * ratio);
  for (let i = 0; i < targets; i++) {
    const x = randInt(1, size - 2);
    const y = randInt(1, size - 2);
    if (cells[y][x] !== 1) continue;
    // Only remove walls with exactly two open opposite neighbours.
    const h = cells[y][x - 1] === 0 && cells[y][x + 1] === 0;
    const v = cells[y - 1][x] === 0 && cells[y + 1][x] === 0;
    if (h !== v) cells[y][x] = 0;
  }
}

/** One BFS step from `from` toward `to`; bounded so it never stalls a frame. */
function bfsStep(from, to, cells, size) {
  const key = (x, y) => y * size + x;
  const visited = new Set([key(from.x, from.y)]);
  const queue = [{ x: from.x, y: from.y, first: null }];
  let guard = 0;

  while (queue.length && guard++ < 1200) {
    const cur = queue.shift();
    if (cur.x === to.x && cur.y === to.y) return cur.first;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      if (cells[ny][nx] === 1) continue;
      const k = key(nx, ny);
      if (visited.has(k)) continue;
      visited.add(k);
      queue.push({ x: nx, y: ny, first: cur.first || { x: nx, y: ny } });
    }
  }
  return null;
}
