/**
 * Mine Grid — classic minesweeper plus a hexagonal variant, a giant board and
 * a race against a ghost clock.
 */

import { text, roundRect, glowRect, circle } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, randInt, shuffle, TAU, formatTime } from '../core/util.js';

export const config = { width: 960, height: 660, music: 'chill-zen', lowerIsBetter: true,
  touch: { buttons: [{ action: 'action2', label: 'FLAG' }], hint: 'Tap to reveal, FLAG to mark' },
};

const PRESETS = {
  easy: { w: 9, h: 9, mines: 10 },
  medium: { w: 16, h: 16, mines: 40 },
  hard: { w: 24, h: 16, mines: 99 },
  hex: { w: 16, h: 14, mines: 42, hex: true },
  giant: { w: 40, h: 24, mines: 220 },
  race: { w: 16, h: 16, mines: 40, ghost: 95 },
};

const NUM_COLORS = ['', '#6fb8ff', '#7dff9e', '#ff8a8a', '#c77dff', '#ffd166', '#7dfce0', '#ffffff', '#c0c8e8'];

export function create(api) {
  const preset = PRESETS[api.mode] || PRESETS.medium;
  const { w: COLS, h: ROWS, mines: MINE_COUNT, hex, ghost } = preset;

  const cell = Math.floor(Math.min((api.W - 40) / (COLS + (hex ? 0.5 : 0)), (api.H - 80) / (ROWS * (hex ? 0.86 : 1))));
  const boardW = COLS * cell + (hex ? cell / 2 : 0);
  const boardH = ROWS * cell * (hex ? 0.86 : 1);
  const ox = (api.W - boardW) / 2;
  const oy = (api.H - boardH) / 2 + 16;

  let grid, started, finished, flags, revealed, elapsed, cursor, usedFlag;

  grid = Array.from({ length: ROWS }, (_, y) =>
    Array.from({ length: COLS }, (_, x) => ({ x, y, mine: false, near: 0, state: 'hidden', anim: 0 })));
  started = false;
  finished = false;
  flags = 0;
  revealed = 0;
  elapsed = 0;
  usedFlag = false;
  cursor = { x: 0, y: 0 };

  api.setStat('Mines', MINE_COUNT);

  /** Hex layout offsets every other row by half a cell. */
  function cellPos(x, y) {
    const px = ox + x * cell + (hex && y % 2 ? cell / 2 : 0);
    const py = oy + y * cell * (hex ? 0.86 : 1);
    return { px, py };
  }

  function neighbours(x, y) {
    if (!hex) {
      const out = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          out.push(grid[ny][nx]);
        }
      }
      return out;
    }
    const odd = y % 2 === 1;
    const deltas = odd
      ? [[-1, 0], [1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]
      : [[-1, 0], [1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]];
    return deltas
      .map(([dx, dy]) => ({ nx: x + dx, ny: y + dy }))
      .filter(({ nx, ny }) => nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS)
      .map(({ nx, ny }) => grid[ny][nx]);
  }

  function placeMines(safeX, safeY) {
    const safe = new Set([`${safeX},${safeY}`, ...neighbours(safeX, safeY).map((c) => `${c.x},${c.y}`)]);
    const spots = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) if (!safe.has(`${x},${y}`)) spots.push([x, y]);
    }
    for (const [x, y] of shuffle(spots).slice(0, MINE_COUNT)) grid[y][x].mine = true;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        grid[y][x].near = neighbours(x, y).filter((c) => c.mine).length;
      }
    }
    started = true;
  }

  function reveal(cellRef) {
    if (finished || cellRef.state !== 'hidden') return;
    if (!started) placeMines(cellRef.x, cellRef.y);

    cellRef.state = 'open';
    cellRef.anim = 1;
    revealed++;

    if (cellRef.mine) { lose(cellRef); return; }
    api.sfx('tick');

    if (cellRef.near === 0) {
      // Flood fill without recursion so giant boards can't blow the stack.
      const queue = neighbours(cellRef.x, cellRef.y);
      while (queue.length) {
        const n = queue.pop();
        if (n.state !== 'hidden' || n.mine) continue;
        n.state = 'open';
        n.anim = 1;
        revealed++;
        if (n.near === 0) queue.push(...neighbours(n.x, n.y));
      }
    }
    checkWin();
  }

  /** Chord: clicking a satisfied number opens its unflagged neighbours. */
  function chord(cellRef) {
    if (cellRef.state !== 'open' || cellRef.near === 0) return;
    const ns = neighbours(cellRef.x, cellRef.y);
    const flagged = ns.filter((n) => n.state === 'flag').length;
    if (flagged !== cellRef.near) return;
    for (const n of ns) if (n.state === 'hidden') reveal(n);
  }

  function toggleFlag(cellRef) {
    if (finished || cellRef.state === 'open') return;
    if (cellRef.state === 'flag') { cellRef.state = 'hidden'; flags--; }
    else { cellRef.state = 'flag'; flags++; usedFlag = true; }
    api.sfx('toggle');
    api.setStat('Flags', `${flags}/${MINE_COUNT}`);
  }

  function lose(hit) {
    finished = true;
    api.tookDamage();
    api.sfx('explosion');
    api.shake(3);
    api.flash('rgba(255,80,90,.35)');
    for (const row of grid) for (const c of row) if (c.mine) c.state = 'open';
    const { px, py } = cellPos(hit.x, hit.y);
    api.particles.burst(px + cell / 2, py + cell / 2, 40, {
      color: ['#ff4d3d', '#ffd166'], speedMax: 300, life: 0.9, glow: true, gravity: 200,
    });
    api.gameOver({ score: Math.round(elapsed), extra: { 'Revealed': `${revealed}/${COLS * ROWS - MINE_COUNT}` } });
  }

  function checkWin() {
    const needed = COLS * ROWS - MINE_COUNT;
    const open = grid.flat().filter((c) => c.state === 'open' && !c.mine).length;
    if (open < needed) return;
    finished = true;
    api.sfx('win');
    api.particles.burst(api.W / 2, api.H / 2, 70, { color: [api.colors.n3, '#fff'], speedMax: 380, glow: true, life: 1 });
    if (api.mode === 'hard' && !usedFlag) bump('minesNoFlag');
    api.win({ score: Math.round(elapsed), extra: { Time: formatTime(elapsed, true), Board: `${COLS}×${ROWS}` } });
  }

  function cellAt(mx, my) {
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const { px, py } = cellPos(x, y);
        if (mx >= px && mx < px + cell && my >= py && my < py + cell * (hex ? 0.9 : 1)) return grid[y][x];
      }
    }
    return null;
  }

  let rightWasDown = false;
  let flagMode = false;

  return {
    update(dt) {
      if (finished) return;
      if (started) {
        elapsed += dt;
        api.setStat('Time', formatTime(elapsed, true));
        if (ghost) {
          const left = ghost - elapsed;
          api.setStat('Ghost', `${Math.max(0, left).toFixed(1)}s`);
          if (left <= 0) { finished = true; api.gameOver({ score: Math.round(elapsed), extra: { Result: 'Ghost won' } }); return; }
        }
      }

      for (const row of grid) for (const c of row) c.anim = Math.max(0, c.anim - dt * 4);

      // On touch there is no second button and no way to hold a modifier while
      // tapping, so the FLAG control toggles a sticky mode instead.
      if (api.input.pressed('action2') && api.touch) flagMode = !flagMode;
      api.setStat('Mode', flagMode ? '🚩 Flag' : '⛏ Dig');

      const mouse = api.input.mouse;
      if (mouse.justDown && mouse.inside) {
        const c = cellAt(mouse.x, mouse.y);
        if (c) {
          if (flagMode) toggleFlag(c);
          else if (c.state === 'open') chord(c);
          else reveal(c);
        }
      }

      // Right-click / Shift flagging for mouse and keyboard players.
      const rightDown = api.input.keyDown('ShiftLeft') || (!api.touch && api.input.down('action2'));
      if (rightDown && !rightWasDown && mouse.inside) {
        const c = cellAt(mouse.x, mouse.y);
        if (c) toggleFlag(c);
      }
      rightWasDown = rightDown;

      if (api.input.pressed('left')) cursor.x = Math.max(0, cursor.x - 1);
      if (api.input.pressed('right')) cursor.x = Math.min(COLS - 1, cursor.x + 1);
      if (api.input.pressed('up')) cursor.y = Math.max(0, cursor.y - 1);
      if (api.input.pressed('down')) cursor.y = Math.min(ROWS - 1, cursor.y + 1);
      if (api.input.pressed('action')) {
        const c = grid[cursor.y][cursor.x];
        if (c.state === 'open') chord(c); else reveal(c);
      }
    },

    draw(ctx) {
      ctx.fillStyle = '#0d0d14';
      ctx.fillRect(0, 0, api.W, api.H);

      const mouse = api.input.mouse;
      const hovered = mouse.inside ? cellAt(mouse.x, mouse.y) : null;

      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const c = grid[y][x];
          const { px, py } = cellPos(x, y);
          const size = cell - 2;
          const isCursor = cursor.x === x && cursor.y === y;

          if (c.state === 'open') {
            ctx.fillStyle = c.mine ? 'rgba(255,77,61,.35)' : 'rgba(255,255,255,.05)';
            roundRect(ctx, px + 1, py + 1, size, size * (hex ? 0.9 : 1), hex ? size / 2 : 3);
            ctx.fill();
            if (c.mine) {
              text(ctx, '💣', px + cell / 2, py + cell / 2, { size: cell * 0.62 });
            } else if (c.near > 0) {
              text(ctx, String(c.near), px + cell / 2, py + cell / 2, {
                size: cell * 0.56, color: NUM_COLORS[c.near] || '#fff', weight: 800,
              });
            }
          } else {
            const lift = hovered === c || isCursor ? 2 : 0;
            const grad = ctx.createLinearGradient(px, py - lift, px, py + size);
            grad.addColorStop(0, '#2e2e4a');
            grad.addColorStop(1, '#1c1c30');
            ctx.fillStyle = grad;
            roundRect(ctx, px + 1, py + 1 - lift, size, size * (hex ? 0.9 : 1), hex ? size / 2 : 3);
            ctx.fill();
            ctx.strokeStyle = isCursor ? api.colors.n1 : 'rgba(255,255,255,.08)';
            ctx.lineWidth = isCursor ? 2 : 1;
            ctx.stroke();
            if (c.state === 'flag') text(ctx, '🚩', px + cell / 2, py + cell / 2 - lift, { size: cell * 0.58 });
          }

          if (c.anim > 0) {
            ctx.fillStyle = `rgba(255,255,255,${c.anim * 0.3})`;
            roundRect(ctx, px + 1, py + 1, size, size, 3);
            ctx.fill();
          }
        }
      }

      text(ctx, `${COLS}×${ROWS} · ${MINE_COUNT} mines`, api.W / 2, 22, { size: 13, color: api.colors.dim });
      text(ctx, started ? formatTime(elapsed, true) : 'click to start', api.W / 2, api.H - 20, {
        size: 13, color: api.colors.n1,
      });
      text(ctx, api.touch ? (flagMode ? 'FLAG MODE — tap to mark' : 'DIG MODE — tap to reveal') : 'Shift / K = flag',
        20, api.H - 20, { size: 11, align: 'left', color: flagMode ? api.colors.gold : api.colors.dim });
      if (ghost) {
        const pct = clamp(1 - elapsed / ghost, 0, 1);
        ctx.fillStyle = 'rgba(255,255,255,.12)';
        ctx.fillRect(api.W / 2 - 120, api.H - 40, 240, 5);
        ctx.fillStyle = pct < 0.25 ? api.colors.danger : api.colors.n3;
        ctx.fillRect(api.W / 2 - 120, api.H - 40, 240 * pct, 5);
      }
    },
  };
}
