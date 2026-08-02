/** Signal Sequence — pattern repetition with music, shapes and expert modes. */

import { text, circle, roundRect, poly, ring } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { comboTone } from '../core/audio.js';
import { clamp, randInt, TAU } from '../core/util.js';

/** Semitone offsets so Music Mode plays a pentatonic scale rather than beeps. */
const SCALE_STEPS = [0, 3, 5, 7, 10, 12];

export const config = { width: 760, height: 640, music: 'chill-zen',
  touch: { hint: 'Tap the pads in order', landscape: false },
};

const PADS = [
  { color: '#34e5a1', lit: '#a8ffdc', note: 329.63, shape: 'circle', label: '1' },
  { color: '#ff4d6d', lit: '#ffb3c0', note: 261.63, shape: 'square', label: '2' },
  { color: '#ffd93d', lit: '#fff3b0', note: 392.00, shape: 'triangle', label: '3' },
  { color: '#4dd2ff', lit: '#c0eeff', note: 220.00, shape: 'diamond', label: '4' },
  { color: '#c77dff', lit: '#e6c8ff', note: 493.88, shape: 'hex', label: '5' },
  { color: '#ffb03a', lit: '#ffdca8', note: 174.61, shape: 'star', label: '6' },
];

export function create(api) {
  const expert = api.mode === 'expert';
  const shapes = api.mode === 'colorblind';
  const music = api.mode === 'music';
  const padCount = expert ? 6 : 4;
  const pads = PADS.slice(0, padCount);

  let sequence, playIndex, inputIndex, phase, timer, litPad, round, speed, mistake;

  sequence = [];
  playIndex = 0;
  inputIndex = 0;
  phase = 'idle';   // idle | playing | input | fail
  timer = 0.8;
  litPad = -1;
  round = 0;
  speed = 0.62;
  mistake = false;

  layout();

  function layout() {
    const radius = Math.min(api.W, api.H) * 0.3;
    const cx = api.W / 2;
    const cy = api.H / 2 + 10;
    pads.forEach((p, i) => {
      const a = (i / padCount) * TAU - Math.PI / 2;
      p.x = cx + Math.cos(a) * radius;
      p.y = cy + Math.sin(a) * radius;
      p.r = radius * (padCount > 4 ? 0.42 : 0.52);
      p.glow = 0;
    });
  }

  function nextRound() {
    round++;
    sequence.push(randInt(padCount));
    playIndex = 0;
    inputIndex = 0;
    phase = 'playing';
    timer = 0.55;
    speed = clamp(0.62 - round * 0.018, 0.16, 0.62) * (1 + api.assist * 0.12);
    api.setStat('Round', round);
    api.setScore(Math.max(0, round - 1));
  }

  function playPad(index, forInput) {
    const pad = pads[index];
    pad.glow = 1;
    litPad = index;
    if (music) {
      // Music mode walks a pentatonic scale, and climbs an octave as rounds build.
      comboTone(SCALE_STEPS[index % SCALE_STEPS.length] + Math.min(12, Math.floor(round / 8) * 12));
    } else {
      comboTone(SCALE_STEPS[index % SCALE_STEPS.length]);
      api.sfx('blip');
    }
    api.particles.burst(pad.x, pad.y, 10, { color: pad.lit, speedMax: 140, life: 0.4, glow: true });
  }

  function fail() {
    phase = 'fail';
    mistake = true;
    api.tookDamage();
    api.sfx('wrong');
    api.shake(2);
    api.flash('rgba(255,80,90,.3)');
    if (music && round >= 20) bump('simonMusic20');
    api.gameOver({ score: round - 1, extra: { Round: round, Mode: api.mode } });
  }

  function submit(index) {
    if (phase !== 'input') return;
    playPad(index, true);
    if (sequence[inputIndex] !== index) { fail(); return; }
    inputIndex++;
    api.comboHit();
    api.addScore(25 * round);

    if (inputIndex >= sequence.length) {
      phase = 'idle';
      timer = 0.7;
      api.sfx('confirm');
      api.particles.burst(api.W / 2, api.H / 2, 24, { color: api.colors.n3, speedMax: 240, glow: true });
      if (music && round >= 20) bump('simonMusic20');
    }
  }

  return {
    update(dt) {
      for (const p of pads) p.glow = Math.max(0, p.glow - dt * 3.2);

      if (phase === 'idle') {
        timer -= dt;
        if (timer <= 0) nextRound();
        return;
      }

      if (phase === 'playing') {
        timer -= dt;
        if (timer <= 0) {
          if (playIndex < sequence.length) {
            playPad(sequence[playIndex]);
            playIndex++;
            timer = speed;
          } else {
            phase = 'input';
            litPad = -1;
            timer = 5 + sequence.length * 0.4;
          }
        }
        return;
      }

      if (phase === 'input') {
        timer -= dt;
        if (timer <= 0) { fail(); return; }

        const mouse = api.input.mouse;
        if (mouse.justDown && mouse.inside) {
          const hit = pads.findIndex((p) => Math.hypot(mouse.x - p.x, mouse.y - p.y) < p.r);
          if (hit >= 0) submit(hit);
        }
        for (let i = 0; i < padCount; i++) {
          if (api.input.keyPressed(`Digit${i + 1}`)) submit(i);
        }
        if (api.input.pressed('up')) submit(0);
        else if (api.input.pressed('right')) submit(1 % padCount);
        else if (api.input.pressed('down')) submit(2 % padCount);
        else if (api.input.pressed('left')) submit(3 % padCount);
      }
    },

    draw(ctx) {
      ctx.fillStyle = '#04160f';
      ctx.fillRect(0, 0, api.W, api.H);

      // Centre hub
      const cx = api.W / 2;
      const cy = api.H / 2 + 10;
      circle(ctx, cx, cy, 62, 'rgba(0,0,0,.55)');
      ring(ctx, cx, cy, 62, api.colors.n1, 2, 14);
      text(ctx, String(round), cx, cy - 8, { size: 34, color: '#fff', blur: 14 });
      text(ctx, 'ROUND', cx, cy + 18, { size: 10, color: api.colors.dim });

      for (let i = 0; i < padCount; i++) {
        const p = pads[i];
        const active = p.glow > 0.02;
        const color = active ? p.lit : p.color;
        ctx.save();
        ctx.globalAlpha = active ? 1 : 0.72;
        if (active) {
          ctx.shadowColor = p.lit;
          ctx.shadowBlur = 34;
        }
        ctx.fillStyle = color;
        drawShape(ctx, p.x, p.y, p.r * (1 + p.glow * 0.09), shapes ? p.shape : 'circle');
        ctx.restore();

        if (shapes) {
          text(ctx, p.label, p.x, p.y, { size: p.r * 0.5, color: '#0a0a12' });
        }
      }

      const hint = phase === 'input' ? 'YOUR TURN' : phase === 'playing' ? 'WATCH' : 'GET READY';
      text(ctx, hint, api.W / 2, 40, { size: 18, color: phase === 'input' ? api.colors.n3 : api.colors.dim, blur: 12 });

      if (phase === 'input') {
        const pct = clamp(timer / (5 + sequence.length * 0.4), 0, 1);
        ctx.fillStyle = 'rgba(255,255,255,.12)';
        ctx.fillRect(api.W / 2 - 140, 56, 280, 6);
        ctx.fillStyle = pct < 0.3 ? api.colors.danger : api.colors.n1;
        ctx.fillRect(api.W / 2 - 140, 56, 280 * pct, 6);
        text(ctx, `${inputIndex}/${sequence.length}`, api.W / 2, 78, { size: 12, color: api.colors.dim });
      }

      text(ctx, shapes ? 'Shapes + numbers — no colour needed' : music ? 'Music mode' : expert ? 'Six pads' : 'Classic',
        api.W / 2, api.H - 18, { size: 11, color: api.colors.dim });
    },
  };
}

function drawShape(ctx, x, y, r, shape) {
  ctx.beginPath();
  switch (shape) {
    case 'square':
      ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
      break;
    case 'triangle':
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r * 0.9, y + r * 0.7);
      ctx.lineTo(x - r * 0.9, y + r * 0.7);
      ctx.closePath();
      break;
    case 'diamond':
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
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
        const rad = i % 2 ? r * 0.5 : r;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
    default:
      ctx.arc(x, y, r, 0, TAU);
  }
  ctx.fill();
}
