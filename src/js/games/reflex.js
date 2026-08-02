/**
 * Colour Reflex — match the prompt before the bar empties. Includes a Stroop
 * variant and a shape-based colour-blind-safe mode.
 */

import { text, roundRect, circle, bar, glowRect } from '../engine/draw.js';
import { clamp, rand, randInt, shuffle, pick, TAU } from '../core/util.js';

export const config = { width: 820, height: 600, music: 'arcade-fever',
  touch: { hint: 'Tap the matching colour', landscape: false },
};

const SWATCHES = [
  { name: 'RED', color: '#ff4d5e', shape: 'circle' },
  { name: 'BLUE', color: '#4dd2ff', shape: 'square' },
  { name: 'GREEN', color: '#7dff9e', shape: 'triangle' },
  { name: 'YELLOW', color: '#ffd93d', shape: 'diamond' },
  { name: 'PURPLE', color: '#c77dff', shape: 'hex' },
  { name: 'ORANGE', color: '#ff9f45', shape: 'star' },
];

export function create(api) {
  const stroop = api.mode === 'stroop';
  const shapes = api.mode === 'shapes';

  let round, options, answer, prompt, timeLimit, timeLeft, lives, streak, shownAt, reactionSum, reactionCount;

  round = 0;
  lives = 3;
  streak = 0;
  reactionSum = 0;
  reactionCount = 0;
  nextRound();

  function nextRound() {
    round++;
    const count = clamp(3 + Math.floor(round / 6), 3, 6);
    options = shuffle(SWATCHES).slice(0, count);
    answer = randInt(options.length);
    timeLimit = clamp(2.4 - round * 0.05, 0.55, 2.4) * (1 + api.assist * 0.2);
    timeLeft = timeLimit;
    shownAt = performance.now();

    if (stroop) {
      // The word says one colour, but it is printed in another; the ink wins.
      const wordIndex = randInt(options.length);
      prompt = { word: options[wordIndex].name, ink: options[answer].color };
    } else {
      prompt = { word: shapes ? options[answer].shape.toUpperCase() : options[answer].name, ink: shapes ? '#ffffff' : options[answer].color };
    }
    api.setStat('Round', round);
  }

  function answerWith(index) {
    const reaction = performance.now() - shownAt;
    if (index === answer) {
      reactionSum += reaction;
      reactionCount++;
      streak++;
      const combo = api.comboHit();
      const speedBonus = Math.round(clamp(1 - reaction / (timeLimit * 1000), 0, 1) * 200);
      const points = Math.round((100 + speedBonus) * (1 + combo * 0.05));
      api.addScore(points);
      api.sfx('coin');
      api.float(`+${points}  ${Math.round(reaction)}ms`, api.W / 2, api.H * 0.32, api.colors.n3);
      api.particles.burst(api.W / 2, api.H * 0.38, 16, { color: options[answer].color, speedMax: 220, glow: true });
      nextRound();
    } else {
      miss();
    }
  }

  function miss() {
    lives--;
    streak = 0;
    api.tookDamage();
    api.comboBreak();
    api.sfx('wrong');
    api.shake(2);
    api.flash('rgba(255,80,90,.25)');
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    if (lives <= 0) {
      const avg = reactionCount ? reactionSum / reactionCount : 0;
      api.gameOver({
        reaction: avg || undefined,
        extra: { Round: round, 'Avg reaction': `${Math.round(avg)}ms` },
      });
    } else nextRound();
  }

  const buttonRects = () => {
    const count = options.length;
    const w = Math.min(180, (api.W - 80) / count - 14);
    const h = 110;
    const totalW = count * w + (count - 1) * 14;
    const startX = (api.W - totalW) / 2;
    return options.map((o, i) => ({ o, i, x: startX + i * (w + 14), y: api.H - 170, w, h }));
  };

  return {
    update(dt) {
      timeLeft -= dt;
      if (timeLeft <= 0) { miss(); return; }

      const mouse = api.input.mouse;
      if (mouse.justDown && mouse.inside) {
        for (const r of buttonRects()) {
          if (mouse.x >= r.x && mouse.x <= r.x + r.w && mouse.y >= r.y && mouse.y <= r.y + r.h) {
            answerWith(r.i);
            break;
          }
        }
      }
      for (let i = 0; i < options.length; i++) {
        if (api.input.keyPressed(`Digit${i + 1}`)) { answerWith(i); break; }
      }
      if (api.input.pressed('left')) { /* cursor-free; keys 1-6 and mouse only */ }

      api.setStat('Streak', streak);
      api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    },

    draw(ctx) {
      ctx.fillStyle = '#04121c';
      ctx.fillRect(0, 0, api.W, api.H);

      // Prompt
      const promptY = api.H * 0.32;
      text(ctx, stroop ? 'MATCH THE INK COLOUR' : shapes ? 'MATCH THE SHAPE' : 'MATCH THE COLOUR',
        api.W / 2, promptY - 70, { size: 13, color: api.colors.dim });
      text(ctx, prompt.word, api.W / 2, promptY, { size: 66, color: prompt.ink, blur: 26, weight: 800 });

      // Timer
      const pct = clamp(timeLeft / timeLimit, 0, 1);
      ctx.fillStyle = 'rgba(255,255,255,.12)';
      roundRect(ctx, api.W / 2 - 200, promptY + 56, 400, 10, 5);
      ctx.fill();
      ctx.fillStyle = pct < 0.3 ? api.colors.danger : api.colors.n1;
      roundRect(ctx, api.W / 2 - 200, promptY + 56, 400 * pct, 10, 5);
      ctx.fill();

      // Options
      for (const r of buttonRects()) {
        const mouse = api.input.mouse;
        const hovered = mouse.inside && mouse.x >= r.x && mouse.x <= r.x + r.w && mouse.y >= r.y && mouse.y <= r.y + r.h;
        const lift = hovered ? -5 : 0;
        glowRect(ctx, r.x, r.y + lift, r.w, r.h, r.o.color, { radius: 12, blur: hovered ? 26 : 12 });
        if (shapes) {
          ctx.fillStyle = 'rgba(0,0,0,.55)';
          drawShape(ctx, r.x + r.w / 2, r.y + r.h / 2 + lift, 30, r.o.shape);
        }
        text(ctx, String(r.i + 1), r.x + r.w / 2, r.y + r.h - 16 + lift, { size: 13, color: 'rgba(0,0,0,.6)' });
      }

      text(ctx, `Streak ${streak}  ·  Combo ${api.combo}×`, api.W / 2, api.H - 34, { size: 12, color: api.colors.dim });
    },
  };
}

function drawShape(ctx, x, y, r, shape) {
  ctx.beginPath();
  switch (shape) {
    case 'square': ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6); break;
    case 'triangle':
      ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.9, y + r * 0.7); ctx.lineTo(x - r * 0.9, y + r * 0.7); ctx.closePath();
      break;
    case 'diamond':
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      break;
    case 'hex':
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU - Math.PI / 2;
        const rad = i % 2 ? r * 0.48 : r;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
    default: ctx.arc(x, y, r, 0, TAU);
  }
  ctx.fill();
}
