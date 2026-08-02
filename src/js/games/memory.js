/** Memory Match — card packs, flip animation, combo scoring and a giant board. */

import { text, roundRect, glowRect } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, shuffle, pick, TAU } from '../core/util.js';

export const config = { width: 900, height: 640, music: 'chill-zen',
  touch: { hint: 'Tap cards to flip them', landscape: false },
};

const PACKS = {
  icons: ['★', '♦', '♠', '♥', '♣', '⬟', '⬢', '◆', '▲', '●', '✦', '✧', '⚡', '☀', '☾', '❄'],
  animals: ['🐶', '🐱', '🦊', '🐻', '🐼', '🐨', '🦁', '🐯', '🐮', '🐷', '🐸', '🐵', '🦉', '🦋', '🐢', '🦜'],
  halloween: ['🎃', '👻', '🦇', '🕷️', '🕸️', '💀', '🧟', '🧙', '🍬', '⚰️', '🌕', '🐈‍⬛', '🧛', '🪦', '🕯️', '🔮'],
  christmas: ['🎄', '🎁', '⛄', '❄️', '🔔', '🕯️', '🍪', '🦌', '🎅', '🧦', '⭐', '🍭', '🛷', '🎶', '🥛', '🧑‍🎄'],
  space: ['🚀', '🛸', '🪐', '🌍', '☄️', '🌟', '🌑', '👽', '🔭', '🛰️', '☀️', '🌌', '⚡', '🧑‍🚀', '💫', '🌠'],
  giant: null,
};

export function create(api) {
  const giant = api.mode === 'giant';
  const packName = giant ? 'animals' : (PACKS[api.mode] ? api.mode : 'icons');
  const glyphs = PACKS[packName] || PACKS.icons;

  const cols = giant ? 8 : 6;
  const rows = giant ? 6 : 4;
  const pairs = (cols * rows) / 2;

  const cardW = Math.floor(Math.min((api.W - 80) / cols, (api.H - 110) / rows) * 0.94);
  const cardH = Math.floor(cardW * 1.28);
  const gapX = (api.W - cols * cardW) / (cols + 1);
  const gapY = (api.H - 70 - rows * cardH) / (rows + 1);

  let cards, first, second, lockTimer, matches, moves, mistakes, timeElapsed, cursor;

  const deck = shuffle(glyphs.slice(0, Math.max(pairs, 8)).slice(0, pairs).flatMap((g) => [g, g]));
  cards = deck.map((glyph, i) => ({
    glyph,
    col: i % cols,
    row: Math.floor(i / cols),
    flip: 0,          // 0 = face down, 1 = face up
    state: 'down',
    matchedAt: 0,
  }));

  first = null;
  second = null;
  lockTimer = 0;
  matches = 0;
  moves = 0;
  mistakes = 0;
  timeElapsed = 0;
  cursor = { col: 0, row: 0 };

  api.setStat('Pairs', `0/${pairs}`);

  const cardX = (c) => gapX + c * (cardW + gapX);
  const cardY = (r) => 60 + gapY + r * (cardH + gapY);

  function cardAt(x, y) {
    return cards.find((card) => {
      const cx = cardX(card.col);
      const cy = cardY(card.row);
      return x >= cx && x <= cx + cardW && y >= cy && y <= cy + cardH;
    });
  }

  function flip(card) {
    if (!card || card.state !== 'down' || lockTimer > 0) return;
    card.state = 'up';
    api.sfx('click');

    if (!first) { first = card; return; }
    second = card;
    moves++;

    if (first.glyph === second.glyph) {
      first.state = second.state = 'matched';
      first.matchedAt = second.matchedAt = api.elapsed;
      matches++;
      api.comboHit();
      const points = Math.round(200 * (1 + api.combo * 0.15) + Math.max(0, 60 - timeElapsed) * 2);
      api.addScore(points);
      api.sfx('coin');
      const cx = cardX(card.col) + cardW / 2;
      const cy = cardY(card.row) + cardH / 2;
      api.particles.burst(cx, cy, 16, { color: [api.colors.n3, '#fff'], speedMax: 200, life: 0.6, glow: true });
      api.float(`+${points}`, cx, cy, api.colors.n3);
      api.setStat('Pairs', `${matches}/${pairs}`);
      first = second = null;

      if (matches === pairs) {
        if (mistakes === 0) bump('memoryPerfect');
        const bonus = Math.max(0, 4000 - Math.round(timeElapsed * 40)) + (mistakes === 0 ? 3000 : 0);
        api.addScore(bonus);
        api.win({ extra: { Moves: moves, Mistakes: mistakes, Pack: packName } });
      }
    } else {
      mistakes++;
      api.comboBreak();
      api.sfx('wrong');
      lockTimer = 0.75;
    }
  }

  return {
    update(dt) {
      timeElapsed += dt;
      api.setStat('Time', `${Math.floor(timeElapsed)}s`);
      api.setStat('Moves', moves);

      if (lockTimer > 0) {
        lockTimer -= dt;
        if (lockTimer <= 0) {
          if (first) first.state = 'down';
          if (second) second.state = 'down';
          first = second = null;
        }
      }

      for (const card of cards) {
        const target = card.state === 'down' ? 0 : 1;
        card.flip += (target - card.flip) * Math.min(1, dt * 12);
      }

      const mouse = api.input.mouse;
      if (mouse.justDown && mouse.inside) flip(cardAt(mouse.x, mouse.y));

      // Keyboard / gamepad navigation
      if (api.input.pressed('left')) { cursor.col = (cursor.col + cols - 1) % cols; api.sfx('hover'); }
      if (api.input.pressed('right')) { cursor.col = (cursor.col + 1) % cols; api.sfx('hover'); }
      if (api.input.pressed('up')) { cursor.row = (cursor.row + rows - 1) % rows; api.sfx('hover'); }
      if (api.input.pressed('down')) { cursor.row = (cursor.row + 1) % rows; api.sfx('hover'); }
      if (api.input.pressed('action')) {
        flip(cards.find((c) => c.col === cursor.col && c.row === cursor.row));
      }
    },

    draw(ctx) {
      ctx.fillStyle = '#140b1c';
      ctx.fillRect(0, 0, api.W, api.H);

      const mouse = api.input.mouse;
      const hovered = mouse.inside ? cardAt(mouse.x, mouse.y) : null;

      for (const card of cards) {
        const x = cardX(card.col);
        const y = cardY(card.row);
        const flipT = card.flip;
        const scaleX = Math.abs(Math.cos(flipT * Math.PI));
        const showFace = flipT > 0.5;
        const isCursor = card.col === cursor.col && card.row === cursor.row;
        const lift = (hovered === card || isCursor) && card.state === 'down' ? -4 : 0;

        ctx.save();
        ctx.translate(x + cardW / 2, y + cardH / 2 + lift);
        ctx.scale(Math.max(0.02, scaleX), 1);

        if (card.state === 'matched') {
          const age = api.elapsed - card.matchedAt;
          ctx.globalAlpha = clamp(1 - age * 0.25, 0.4, 1);
        }

        if (showFace) {
          roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 10);
          ctx.fillStyle = card.state === 'matched' ? 'rgba(125,255,158,.22)' : 'rgba(255,255,255,.94)';
          ctx.fill();
          ctx.strokeStyle = card.state === 'matched' ? api.colors.n3 : 'rgba(0,0,0,.2)';
          ctx.lineWidth = 2;
          ctx.stroke();
          text(ctx, card.glyph, 0, 0, { size: cardW * 0.55, color: card.state === 'matched' ? api.colors.n3 : '#1a1030' });
        } else {
          roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 10);
          const g = ctx.createLinearGradient(-cardW / 2, -cardH / 2, cardW / 2, cardH / 2);
          g.addColorStop(0, '#3d2350');
          g.addColorStop(1, '#1c1030');
          ctx.fillStyle = g;
          ctx.fill();
          ctx.strokeStyle = isCursor ? api.colors.n1 : 'rgba(215,155,255,.35)';
          ctx.lineWidth = isCursor ? 3 : 2;
          ctx.stroke();
          // Card back pattern
          ctx.strokeStyle = 'rgba(215,155,255,.22)';
          ctx.lineWidth = 1;
          for (let i = -2; i <= 2; i++) {
            ctx.beginPath();
            ctx.moveTo(-cardW / 2 + 8, i * 12);
            ctx.lineTo(cardW / 2 - 8, i * 12 + 8);
            ctx.stroke();
          }
          text(ctx, '✦', 0, 0, { size: cardW * 0.3, color: 'rgba(215,155,255,.5)' });
        }
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      text(ctx, `${packName.toUpperCase()} PACK`, api.W / 2, 30, { size: 14, color: api.colors.dim });
      text(ctx, `Combo ${api.combo}×`, api.W - 20, 30, { size: 13, align: 'right', color: api.colors.n3 });
      text(ctx, `Mistakes ${mistakes}`, 20, 30, { size: 13, align: 'left', color: mistakes ? api.colors.danger : api.colors.n3 });
    },
  };
}
