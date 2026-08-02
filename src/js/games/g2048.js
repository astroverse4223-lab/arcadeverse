/** 2048 Fusion — classic, a 5×5 insane board with blockers, timed and daily. */

import { text, roundRect, glowRect } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, randInt, mulberry32, hashString, dayKey, chance } from '../core/util.js';

export const config = { width: 760, height: 700, music: 'chill-zen',
  touch: { swipe: true, hint: 'Swipe to slide the board', landscape: false },
};

const TILE_COLORS = {
  2: ['#3d3a52', '#e8e4f5'], 4: ['#4a4468', '#e8e4f5'], 8: ['#7a5cc4', '#fff'],
  16: ['#9b5cd4', '#fff'], 32: ['#c95ca8', '#fff'], 64: ['#e85c7a', '#fff'],
  128: ['#ff8a3a', '#fff'], 256: ['#ffb03a', '#2a1a00'], 512: ['#ffd93d', '#2a1a00'],
  1024: ['#b4ff39', '#0a2000'], 2048: ['#4dffb0', '#00200f'], 4096: ['#4dd2ff', '#001a2a'],
  8192: ['#c77dff', '#1a0030'],
};

export function create(api) {
  const insane = api.mode === 'insane';
  const timed = api.mode === 'timed';
  const daily = api.mode === 'daily';
  const SIZE = insane ? 5 : 4;
  const rng = daily ? mulberry32(hashString(`2048|${dayKey()}`)) : Math.random;

  const boardPx = Math.min(api.W - 80, api.H - 140);
  const gap = 10;
  const tile = (boardPx - gap * (SIZE + 1)) / SIZE;
  const ox = (api.W - boardPx) / 2;
  const oy = (api.H - boardPx) / 2 + 20;

  let grid, moves, timeLeft, over, reached2048, animations;

  grid = Array.from({ length: SIZE }, () => new Array(SIZE).fill(0));
  moves = 0;
  timeLeft = timed ? 180 : 0;
  over = false;
  reached2048 = false;
  animations = [];

  if (insane) {
    // Blockers occupy cells permanently.
    for (let i = 0; i < 2; i++) {
      const x = Math.floor(rng() * SIZE);
      const y = Math.floor(rng() * SIZE);
      grid[y][x] = -1;
    }
  }
  addTile();
  addTile();

  function emptyCells() {
    const out = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (grid[y][x] === 0) out.push({ x, y });
    return out;
  }

  function addTile() {
    const cells = emptyCells();
    if (!cells.length) return null;
    const spot = cells[Math.floor(rng() * cells.length)];
    grid[spot.y][spot.x] = rng() < 0.9 ? 2 : 4;
    animations.push({ x: spot.x, y: spot.y, t: 0.25, kind: 'spawn' });
    return spot;
  }

  /** Slide + merge one line; returns the new line and points scored. */
  function collapse(line) {
    const values = line.filter((v) => v > 0);
    const blockers = line.map((v, i) => (v === -1 ? i : -1)).filter((i) => i >= 0);
    let points = 0;
    const merged = [];

    for (let i = 0; i < values.length; i++) {
      if (i + 1 < values.length && values[i] === values[i + 1]) {
        const value = values[i] * 2;
        merged.push(value);
        points += value;
        if (value === 2048 && !reached2048) { reached2048 = true; bump('tile2048'); }
        if (value === 4096) bump('tile4096');
        i++;
      } else merged.push(values[i]);
    }

    while (merged.length < line.length - blockers.length) merged.push(0);
    // Re-insert blockers at their original indices.
    const out = merged.slice();
    for (const idx of blockers) out.splice(idx, 0, -1);
    return { line: out.slice(0, line.length), points };
  }

  function move(dir) {
    if (over) return false;
    const before = JSON.stringify(grid);
    let points = 0;

    for (let i = 0; i < SIZE; i++) {
      let line = [];
      for (let j = 0; j < SIZE; j++) {
        if (dir === 'left') line.push(grid[i][j]);
        else if (dir === 'right') line.push(grid[i][SIZE - 1 - j]);
        else if (dir === 'up') line.push(grid[j][i]);
        else line.push(grid[SIZE - 1 - j][i]);
      }
      const result = collapse(line);
      points += result.points;
      for (let j = 0; j < SIZE; j++) {
        const v = result.line[j];
        if (dir === 'left') grid[i][j] = v;
        else if (dir === 'right') grid[i][SIZE - 1 - j] = v;
        else if (dir === 'up') grid[j][i] = v;
        else grid[SIZE - 1 - j][i] = v;
      }
    }

    if (JSON.stringify(grid) === before) return false;

    moves++;
    if (points) {
      api.addScore(points);
      api.comboHit();
      api.sfx('coin');
      api.float(`+${points}`, api.W / 2, oy - 12, api.colors.n3);
    } else api.sfx('tick');

    const spawned = addTile();
    if (spawned && insane && chance(0.06)) grid[spawned.y][spawned.x] = 0;
    api.setStat('Moves', moves);
    checkOver();
    return true;
  }

  function canMove() {
    if (emptyCells().length) return true;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const v = grid[y][x];
        if (v <= 0) continue;
        if (x + 1 < SIZE && grid[y][x + 1] === v) return true;
        if (y + 1 < SIZE && grid[y + 1][x] === v) return true;
      }
    }
    return false;
  }

  function checkOver() {
    if (canMove()) return;
    over = true;
    api.sfx('gameover');
    api.gameOver({ extra: { Moves: moves, Best: Math.max(...grid.flat()) } });
  }

  return {
    update(dt) {
      if (over) return;

      if (timed) {
        timeLeft -= dt;
        api.setStat('Time', Math.max(0, Math.ceil(timeLeft)));
        if (timeLeft <= 0) {
          over = true;
          api.gameOver({ extra: { Moves: moves, Best: Math.max(...grid.flat()) } });
          return;
        }
      }

      if (api.input.pressed('left')) move('left');
      else if (api.input.pressed('right')) move('right');
      else if (api.input.pressed('up')) move('up');
      else if (api.input.pressed('down')) move('down');

      for (const a of animations) a.t -= dt;
      animations = animations.filter((a) => a.t > 0);

      api.setStat('Max', Math.max(...grid.flat().filter((v) => v > 0), 0));
    },

    draw(ctx) {
      ctx.fillStyle = '#1c150a';
      ctx.fillRect(0, 0, api.W, api.H);

      roundRect(ctx, ox, oy, boardPx, boardPx, 12);
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fill();
      ctx.strokeStyle = api.colors.gold;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;

      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const px = ox + gap + x * (tile + gap);
          const py = oy + gap + y * (tile + gap);
          const v = grid[y][x];

          roundRect(ctx, px, py, tile, tile, 8);
          ctx.fillStyle = 'rgba(255,255,255,.05)';
          ctx.fill();

          if (v === -1) {
            roundRect(ctx, px, py, tile, tile, 8);
            ctx.fillStyle = '#3a3a45';
            ctx.fill();
            text(ctx, '⛓', px + tile / 2, py + tile / 2, { size: tile * 0.4, color: '#8a8a9a' });
            continue;
          }
          if (v === 0) continue;

          const anim = animations.find((a) => a.x === x && a.y === y);
          const scale = anim ? 0.6 + (1 - anim.t / 0.25) * 0.4 : 1;
          const [bg, fg] = TILE_COLORS[v] || ['#ffffff', '#000000'];

          ctx.save();
          ctx.translate(px + tile / 2, py + tile / 2);
          ctx.scale(scale, scale);
          roundRect(ctx, -tile / 2, -tile / 2, tile, tile, 8);
          ctx.fillStyle = bg;
          if (v >= 128) { ctx.shadowColor = bg; ctx.shadowBlur = 22; }
          ctx.fill();
          ctx.shadowBlur = 0;
          const digits = String(v).length;
          text(ctx, String(v), 0, 0, { size: tile * (digits > 3 ? 0.3 : digits > 2 ? 0.36 : 0.44), color: fg, weight: 800 });
          ctx.restore();
        }
      }

      text(ctx, insane ? '5×5 INSANE' : timed ? 'TIMED' : daily ? 'DAILY SEED' : 'CLASSIC',
        api.W / 2, 28, { size: 13, color: api.colors.dim });
      text(ctx, api.touch ? 'Swipe to slide' : 'Arrows / WASD to slide', api.W / 2, api.H - 20, { size: 12, color: api.colors.dim });
    },
  };
}
