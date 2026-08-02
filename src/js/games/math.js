/** Math Rush — fast arithmetic with combo multipliers and a shrinking clock. */

import { text, roundRect, bar, circle } from '../engine/draw.js';
import { best } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, shuffle } from '../core/util.js';

export const config = { width: 860, height: 600, music: 'arcade-fever', textInput: true,
  touch: { keyboard: true, hint: 'Tap an answer, or type it' },
};

export function create(api) {
  const blitz = api.mode === 'blitz';
  const ladder = api.mode === 'ladder';

  let question, answer, options, input, timeLeft, questionTime, lives, solved, streak, bestStreak, ended, level;

  timeLeft = blitz ? 60 : 0;
  lives = 3;
  solved = 0;
  streak = 0;
  bestStreak = 0;
  level = 1;
  ended = false;
  input = '';
  newQuestion();

  function difficultyLevel() {
    if (ladder) return 1 + Math.floor(solved / 10);
    return 1 + Math.floor(solved / 14);
  }

  function newQuestion() {
    level = difficultyLevel();
    const ops = level < 2 ? ['+', '-'] : level < 4 ? ['+', '-', '×'] : ['+', '-', '×', '÷'];
    const op = pick(ops);
    const scale = 6 + level * 6;

    let a;
    let b;
    switch (op) {
      case '+':
        a = randInt(2, scale * 2); b = randInt(2, scale * 2);
        answer = a + b;
        break;
      case '-':
        a = randInt(2, scale * 2); b = randInt(1, a);
        answer = a - b;
        break;
      case '×':
        a = randInt(2, Math.min(15, 3 + level * 2)); b = randInt(2, Math.min(15, 3 + level * 2));
        answer = a * b;
        break;
      default:
        b = randInt(2, Math.min(12, 3 + level));
        answer = randInt(2, Math.min(14, 3 + level * 2));
        a = b * answer;
        break;
    }

    question = `${a} ${op} ${b}`;
    input = '';
    questionTime = clamp(7 - level * 0.4, 2.2, 7) * (1 + api.assist * 0.25);
    if (!blitz) timeLeft = questionTime;

    // Multiple choice as a mouse-friendly alternative to typing.
    const wrong = new Set();
    while (wrong.size < 3) {
      const delta = randInt(1, Math.max(4, Math.abs(answer) * 0.4)) * (chance(0.5) ? 1 : -1);
      const v = answer + delta;
      if (v !== answer && v >= 0) wrong.add(v);
    }
    options = shuffle([answer, ...wrong]);
    api.setStat('Level', level);
  }

  function submit(value) {
    if (ended) return;
    if (value === answer) {
      solved++;
      streak++;
      bestStreak = Math.max(bestStreak, streak);
      const combo = api.comboHit();
      const speedBonus = Math.round(clamp(timeLeft / questionTime, 0, 1) * 120);
      api.addScore(Math.round((100 + speedBonus + level * 20) * (1 + combo * 0.05)));
      api.sfx('coin');
      api.particles.burst(api.W / 2, api.H * 0.34, 16, { color: api.colors.n3, speedMax: 220, glow: true });
      if (streak > 0 && streak % 10 === 0) {
        api.float(`${streak} STREAK!`, api.W / 2, api.H * 0.22, api.colors.gold);
        api.sfx('powerup');
      }
      best('mathStreak', bestStreak);
      if (blitz) timeLeft = Math.min(60, timeLeft + 1.5);
      newQuestion();
    } else {
      miss();
    }
  }

  function miss() {
    streak = 0;
    api.comboBreak();
    api.sfx('wrong');
    api.shake(1.5);
    if (blitz) {
      timeLeft = Math.max(0, timeLeft - 4);
    } else {
      lives--;
      api.tookDamage();
      api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
      if (lives <= 0) { end(); return; }
    }
    newQuestion();
  }

  function end() {
    if (ended) return;
    ended = true;
    api.gameOver({ extra: { Solved: solved, 'Best streak': bestStreak, Level: level } });
  }

  const optionRects = () => options.map((o, i) => ({
    o,
    x: api.W / 2 - 340 + i * 172,
    y: api.H - 170,
    w: 156,
    h: 84,
  }));

  return {
    update(dt) {
      if (ended) return;

      timeLeft -= dt;
      if (timeLeft <= 0) {
        if (blitz) { end(); return; }
        miss();
        return;
      }
      api.setStat('Time', blitz ? Math.ceil(timeLeft) : `${timeLeft.toFixed(1)}s`);
      api.setStat('Streak', streak);

      for (const ch of api.input.typed()) {
        if (ch >= '0' && ch <= '9') { input += ch; api.sfx('type'); }
        else if (ch === '\b') input = input.slice(0, -1);
        else if (ch === '\n' && input) { submit(Number(input)); }
        else if (ch === '-' && !input) input = '-';
      }
      // Auto-submit once the typed value can only be the answer's length.
      if (input && input.length >= String(answer).length) {
        submit(Number(input));
      }

      const mouse = api.input.mouse;
      if (mouse.justDown && mouse.inside) {
        for (const r of optionRects()) {
          if (mouse.x >= r.x && mouse.x <= r.x + r.w && mouse.y >= r.y && mouse.y <= r.y + r.h) {
            submit(r.o);
            break;
          }
        }
      }
      for (let i = 0; i < 4; i++) {
        if (api.input.keyPressed(`Digit${i + 1}`) && !input) { /* digits are for typing; ignore */ }
      }

      api.setStat('Lives', blitz ? '∞' : '♥'.repeat(Math.max(0, lives)));
    },

    draw(ctx) {
      ctx.fillStyle = '#150e06';
      ctx.fillRect(0, 0, api.W, api.H);

      text(ctx, question + ' =', api.W / 2, api.H * 0.3, { size: 62, color: '#fff', blur: 20, weight: 800 });

      // Typed input box
      roundRect(ctx, api.W / 2 - 110, api.H * 0.4, 220, 62, 10);
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fill();
      ctx.strokeStyle = api.colors.gold;
      ctx.lineWidth = 2;
      ctx.stroke();
      text(ctx, input || '?', api.W / 2, api.H * 0.4 + 31, {
        size: 34, color: input ? api.colors.gold : 'rgba(255,255,255,.25)', font: 'Cascadia Mono, monospace',
      });

      // Timer
      const pct = clamp(timeLeft / (blitz ? 60 : questionTime), 0, 1);
      bar(ctx, api.W / 2 - 220, api.H * 0.4 + 78, 440, 8, pct, pct < 0.3 ? api.colors.danger : api.colors.n1);

      // Options
      const mouse = api.input.mouse;
      for (const r of optionRects()) {
        const hovered = mouse.inside && mouse.x >= r.x && mouse.x <= r.x + r.w && mouse.y >= r.y && mouse.y <= r.y + r.h;
        roundRect(ctx, r.x, r.y - (hovered ? 4 : 0), r.w, r.h, 10);
        ctx.fillStyle = hovered ? 'rgba(255,201,60,.22)' : 'rgba(255,255,255,.06)';
        ctx.fill();
        ctx.strokeStyle = hovered ? api.colors.gold : 'rgba(255,255,255,.14)';
        ctx.lineWidth = 2;
        ctx.stroke();
        text(ctx, String(r.o), r.x + r.w / 2, r.y + r.h / 2 - (hovered ? 4 : 0), { size: 28, color: '#fff' });
      }

      text(ctx, api.touch ? 'Tap an answer below' : 'Type the answer and press Enter, or click a choice', api.W / 2, api.H - 44, { size: 12, color: api.colors.dim });
      text(ctx, `Level ${level}  ·  Solved ${solved}  ·  Streak ${streak}`, api.W / 2, api.H - 22, { size: 12, color: api.colors.n3 });
    },
  };
}
