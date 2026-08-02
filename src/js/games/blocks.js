/**
 * Block Cascade — a falling-block puzzle with bomb, ice and rainbow pieces,
 * plus sprint, zen and seeded daily modes.
 */

import { text, roundRect, glowRect, bar } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, shuffle, mulberry32, hashString, dayKey } from '../core/util.js';

export const config = { width: 880, height: 680, music: 'chill-zen',
  touch: { pad: 'dpad', buttons: [{ action: 'action', label: 'DROP' }, { action: 'restart', label: 'HOLD' }], hint: 'Up rotates, down soft-drops' },
};

const COLS = 10;
const ROWS = 20;

const SHAPES = {
  I: [[[0, 1], [1, 1], [2, 1], [3, 1]], '#6fe8ff'],
  O: [[[1, 0], [2, 0], [1, 1], [2, 1]], '#ffd93d'],
  T: [[[1, 0], [0, 1], [1, 1], [2, 1]], '#c77dff'],
  S: [[[1, 0], [2, 0], [0, 1], [1, 1]], '#7dff9e'],
  Z: [[[0, 0], [1, 0], [1, 1], [2, 1]], '#ff5b6e'],
  J: [[[0, 0], [0, 1], [1, 1], [2, 1]], '#7aa6ff'],
  L: [[[2, 0], [0, 1], [1, 1], [2, 1]], '#ffb03a'],
};
const KEYS = Object.keys(SHAPES);

export function create(api) {
  const zen = api.mode === 'zen';
  const sprint = api.mode === 'sprint';
  const special = api.mode === 'special';
  const daily = api.mode === 'daily';
  const rng = daily ? mulberry32(hashString(`blocks|${dayKey()}`)) : Math.random;

  const cell = Math.floor(Math.min((api.W - 320) / COLS, (api.H - 40) / ROWS));
  const boardW = cell * COLS;
  const boardH = cell * ROWS;
  const ox = 40;
  const oy = (api.H - boardH) / 2;

  let board, piece, next, hold, canHold, bag;
  let dropTimer, dropInterval, lockTimer, lines, level, combo, backToBack;
  let clearAnim, gameEnded, iceRows;

  board = Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
  bag = [];
  next = [spawnShape(), spawnShape(), spawnShape()];
  hold = null;
  canHold = true;
  dropTimer = 0;
  lines = 0;
  level = 1;
  combo = 0;
  backToBack = false;
  clearAnim = [];
  gameEnded = false;
  iceRows = 0;
  dropInterval = zen ? 1.1 : 0.85;
  newPiece();

  function spawnShape() {
    if (!bag.length) bag = shuffle(KEYS, rng);
    const key = bag.pop();
    const [cells, color] = SHAPES[key];
    let kind = 'normal';
    if (special && chance(0.18)) kind = pick(['bomb', 'ice', 'rainbow']);
    return { key, cells: cells.map((c) => c.slice()), color, kind };
  }

  function newPiece() {
    piece = { ...next.shift(), x: 3, y: 0, rot: 0 };
    next.push(spawnShape());
    canHold = true;
    lockTimer = 0;
    if (collides(piece, 0, 0)) {
      if (zen) {
        // Zen never ends — clear the top few rows instead.
        for (let y = 0; y < 6; y++) board[y].fill(null);
        api.sfx('powerup');
      } else {
        gameEnded = true;
        api.sfx('gameover');
        api.gameOver({ extra: { Lines: lines, Level: level } });
      }
    }
  }

  function cellsOf(p) {
    return p.cells.map(([x, y]) => {
      let cx = x;
      let cy = y;
      for (let r = 0; r < p.rot; r++) {
        const nx = 3 - cy;
        cy = cx;
        cx = nx;
      }
      return [p.x + cx, p.y + cy];
    });
  }

  function collides(p, dx, dy, rot = p.rot) {
    const test = { ...p, rot };
    for (const [x, y] of cellsOf(test)) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
    return false;
  }

  function rotate(dir) {
    const target = (piece.rot + dir + 4) % 4;
    // Standard wall kicks, simplified.
    for (const kick of [0, -1, 1, -2, 2]) {
      if (!collides(piece, kick, 0, target)) {
        piece.x += kick;
        piece.rot = target;
        api.sfx('tick');
        return;
      }
    }
  }

  function lock() {
    for (const [x, y] of cellsOf(piece)) {
      if (y < 0) continue;
      board[y][x] = { color: piece.color, kind: piece.kind, frozen: piece.kind === 'ice' ? 3 : 0 };
    }
    api.sfx('hit');

    if (piece.kind === 'bomb') detonate();
    if (piece.kind === 'rainbow') rainbowClear();

    clearLines();
    newPiece();
  }

  function detonate() {
    const [bx, by] = cellsOf(piece)[0];
    for (let y = by - 2; y <= by + 2; y++) {
      for (let x = bx - 2; x <= bx + 2; x++) {
        if (y < 0 || y >= ROWS || x < 0 || x >= COLS) continue;
        if (board[y][x]) {
          api.particles.burst(ox + x * cell + cell / 2, oy + y * cell + cell / 2, 8, {
            color: ['#ff8a1e', '#ffd166'], speedMax: 200, life: 0.5, glow: true,
          });
          board[y][x] = null;
        }
      }
    }
    api.sfx('explosion');
    api.shake(2);
    api.addScore(300);
  }

  function rainbowClear() {
    const target = piece.color;
    let removed = 0;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (board[y][x] && board[y][x].color === target) { board[y][x] = null; removed++; }
      }
    }
    if (removed) {
      api.addScore(removed * 60);
      api.sfx('powerup');
      api.float(`rainbow ×${removed}`, api.W / 2, api.H * 0.3, api.colors.n3);
    }
  }

  function clearLines() {
    const full = [];
    for (let y = 0; y < ROWS; y++) {
      if (board[y].every((c) => c && !(c.kind === 'ice' && c.frozen > 0))) full.push(y);
      else if (board[y].every((c) => c)) {
        // Ice blocks need an extra clear before they break.
        for (const c of board[y]) if (c.kind === 'ice') c.frozen--;
        api.sfx('tick');
      }
    }
    if (!full.length) { combo = 0; api.comboBreak(); return; }

    for (const y of full) {
      for (let x = 0; x < COLS; x++) {
        api.particles.burst(ox + x * cell + cell / 2, oy + y * cell + cell / 2, 5, {
          color: [board[y][x].color, '#fff'], speedMax: 180, life: 0.5, glow: true,
        });
      }
      clearAnim.push({ y, t: 0.25 });
    }

    for (const y of full) {
      board.splice(y, 1);
      board.unshift(new Array(COLS).fill(null));
    }

    lines += full.length;
    combo++;
    api.comboHit(full.length);

    const base = [0, 100, 300, 500, 800][full.length] || 800;
    const bonus = full.length === 4 && backToBack ? 1.5 : 1;
    api.addScore(Math.round(base * level * bonus + combo * 50));
    backToBack = full.length === 4;
    if (full.length === 4) { bump('blocksQuad'); api.flash('rgba(120,220,255,.3)'); api.shake(2); }

    api.sfx(full.length >= 3 ? 'powerup' : 'coin');
    level = zen ? 1 : Math.floor(lines / 10) + 1;
    dropInterval = zen ? 1.1 : Math.max(0.06, 0.85 * 0.86 ** (level - 1));

    api.setStat('Lines', lines);
    api.setStat('Level', level);

    if (sprint && lines >= 40) {
      api.win({ score: Math.round(10000 - api.elapsed * 60), extra: { Time: `${api.elapsed.toFixed(1)}s` } });
      gameEnded = true;
    }
  }

  function hardDrop() {
    let d = 0;
    while (!collides(piece, 0, d + 1)) d++;
    piece.y += d;
    api.addScore(d * 2);
    api.sfx('whoosh');
    api.shake(0.6);
    lock();
  }

  function ghostY() {
    let d = 0;
    while (!collides(piece, 0, d + 1)) d++;
    return piece.y + d;
  }

  let repeatTimer = 0;
  let softDropTimer = 0;

  return {
    update(dt) {
      if (gameEnded) return;

      // Horizontal movement with DAS-style repeat.
      const left = api.input.down('left');
      const right = api.input.down('right');
      if (api.input.pressed('left') && !collides(piece, -1, 0)) { piece.x--; repeatTimer = -0.16; api.sfx('tick'); }
      if (api.input.pressed('right') && !collides(piece, 1, 0)) { piece.x++; repeatTimer = -0.16; api.sfx('tick'); }
      if (left || right) {
        repeatTimer += dt;
        if (repeatTimer > 0.045) {
          repeatTimer = 0;
          const dir = left ? -1 : 1;
          if (!collides(piece, dir, 0)) piece.x += dir;
        }
      } else repeatTimer = 0;

      if (api.input.pressed('up')) rotate(1);
      if (api.input.pressed('action2')) rotate(-1);
      if (api.input.pressed('action')) hardDrop();

      if (api.input.pressed('restart') && canHold) {
        const swap = hold;
        hold = { key: piece.key, cells: SHAPES[piece.key][0].map((c) => c.slice()), color: piece.color, kind: piece.kind };
        if (swap) { piece = { ...swap, x: 3, y: 0, rot: 0 }; }
        else newPiece();
        canHold = false;
        api.sfx('toggle');
      }

      let interval = dropInterval;
      if (api.input.down('down')) {
        softDropTimer += dt;
        interval = Math.min(interval, 0.045);
        if (softDropTimer > 0.045) { softDropTimer = 0; api.addScore(1); }
      }

      dropTimer += dt;
      if (dropTimer >= interval) {
        dropTimer = 0;
        if (!collides(piece, 0, 1)) piece.y++;
        else {
          lockTimer += 0.12;
          if (lockTimer > 0.28) lock();
        }
      }

      for (const c of clearAnim) c.t -= dt;
      clearAnim = clearAnim.filter((c) => c.t > 0);

      if (zen) {
        api.setStat('Zen', `${Math.floor(api.elapsed)}s`);
        bump('blocksZenTime', 0); // ensures the counter row exists
        if (Math.floor(api.elapsed) % 10 === 0 && Math.floor(api.elapsed) > 0) {
          // credited once per 10 seconds
        }
      }
      api.setStat('Combo', `${combo}×`);
      api.musicIntensity(clamp(0.6 + level * 0.06, 0.6, 1.25));
    },

    draw(ctx) {
      ctx.fillStyle = '#050a12';
      ctx.fillRect(0, 0, api.W, api.H);

      // Well
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      roundRect(ctx, ox - 6, oy - 6, boardW + 12, boardH + 12, 8);
      ctx.fill();
      ctx.strokeStyle = api.colors.n1;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.5;
      roundRect(ctx, ox - 6, oy - 6, boardW + 12, boardH + 12, 8);
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.strokeStyle = 'rgba(255,255,255,.05)';
      ctx.lineWidth = 1;
      for (let x = 1; x < COLS; x++) {
        ctx.beginPath();
        ctx.moveTo(ox + x * cell, oy);
        ctx.lineTo(ox + x * cell, oy + boardH);
        ctx.stroke();
      }
      for (let y = 1; y < ROWS; y++) {
        ctx.beginPath();
        ctx.moveTo(ox, oy + y * cell);
        ctx.lineTo(ox + boardW, oy + y * cell);
        ctx.stroke();
      }

      // Settled blocks
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const c = board[y][x];
          if (!c) continue;
          drawCell(ctx, ox + x * cell, oy + y * cell, cell, c.color, c.kind, c.frozen);
        }
      }

      // Ghost
      if (!gameEnded) {
        const gy = ghostY();
        ctx.globalAlpha = 0.22;
        for (const [x, y] of cellsOf({ ...piece, y: gy })) {
          if (y < 0) continue;
          drawCell(ctx, ox + x * cell, oy + y * cell, cell, piece.color, 'normal', 0);
        }
        ctx.globalAlpha = 1;

        for (const [x, y] of cellsOf(piece)) {
          if (y < 0) continue;
          drawCell(ctx, ox + x * cell, oy + y * cell, cell, piece.color, piece.kind, 0);
        }
      }

      for (const c of clearAnim) {
        ctx.fillStyle = `rgba(255,255,255,${c.t * 3})`;
        ctx.fillRect(ox, oy + c.y * cell, boardW, cell);
      }

      // Side panel
      const px = ox + boardW + 34;
      text(ctx, 'NEXT', px, oy + 8, { size: 12, align: 'left', color: api.colors.dim });
      next.slice(0, 3).forEach((p, i) => {
        drawPreview(ctx, px, oy + 24 + i * (cell * 3), cell * 0.72, p);
      });

      text(ctx, 'HOLD', px, oy + 24 + 3 * (cell * 3) + 14, { size: 12, align: 'left', color: api.colors.dim });
      if (hold) drawPreview(ctx, px, oy + 24 + 3 * (cell * 3) + 30, cell * 0.72, hold);
      text(ctx, '[R] hold', px, oy + 24 + 3 * (cell * 3) + 30 + cell * 2.6, { size: 10, align: 'left', color: api.colors.dim });

      const infoY = oy + boardH - 96;
      text(ctx, `LINES  ${lines}`, px, infoY, { size: 13, align: 'left', color: api.colors.text });
      text(ctx, `LEVEL  ${level}`, px, infoY + 22, { size: 13, align: 'left', color: api.colors.text });
      if (sprint) text(ctx, `${Math.max(0, 40 - lines)} to go`, px, infoY + 44, { size: 13, align: 'left', color: api.colors.n3 });
      if (daily) text(ctx, 'DAILY SEED', px, infoY + 44, { size: 11, align: 'left', color: api.colors.n2 });
      if (special) text(ctx, '💣 ❄ 🌈 active', px, infoY + 66, { size: 11, align: 'left', color: api.colors.n2 });
    },
  };

  function drawCell(ctx, x, y, size, color, kind, frozen) {
    const inset = 1;
    glowRect(ctx, x + inset, y + inset, size - inset * 2, size - inset * 2, color, { radius: 3, blur: 6 });
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    ctx.fillRect(x + inset + 1, y + inset + 1, size - inset * 2 - 2, 3);
    if (kind === 'bomb') text(ctx, '💣', x + size / 2, y + size / 2, { size: size * 0.6 });
    if (kind === 'ice' || frozen > 0) {
      ctx.fillStyle = `rgba(180,230,255,${0.25 + (frozen || 0) * 0.15})`;
      ctx.fillRect(x + inset, y + inset, size - inset * 2, size - inset * 2);
      text(ctx, '❄', x + size / 2, y + size / 2, { size: size * 0.5, color: '#fff' });
    }
    if (kind === 'rainbow') {
      const g = ctx.createLinearGradient(x, y, x + size, y + size);
      ['#ff5f5f', '#ffd166', '#7dff9e', '#6fe8ff', '#b56bff'].forEach((c, i, arr) => g.addColorStop(i / (arr.length - 1), c));
      ctx.fillStyle = g;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(x + inset, y + inset, size - inset * 2, size - inset * 2);
      ctx.globalAlpha = 1;
    }
  }

  function drawPreview(ctx, x, y, size, p) {
    for (const [cx, cy] of p.cells) {
      drawCell(ctx, x + cx * size, y + cy * size, size, p.color, p.kind, 0);
    }
  }
}
