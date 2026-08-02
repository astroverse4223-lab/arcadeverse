/**
 * Volt Pong — CPU, local two-player, a four-round tournament and a modifier
 * mode with gravity, curve and fireballs.
 */

import { text, circle, roundRect, glowRect, line } from '../engine/draw.js';
import { getItem } from '../data/items.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, chance, pick, TAU } from '../core/util.js';

export const config = { width: 880, height: 560, music: 'arcade-fever',
  touch: { hint: 'Drag on your half to move the paddle' },
};

const TOURNAMENT = [
  { name: 'Rookie Circuit', skill: 0.55, target: 5 },
  { name: 'Amateur Cup', skill: 0.7, target: 7 },
  { name: 'Pro League', skill: 0.85, target: 7 },
  { name: 'Grand Final', skill: 0.97, target: 9 },
];

export function create(api) {
  const twoPlayer = api.mode === 'local';
  const tournament = api.mode === 'tournament';
  const crazy = api.mode === 'crazy';

  const paddleItem = getItem(api.equipped.paddle);
  const paddleColor = paddleItem?.color || '#ffffff';

  let left, right, ball, scoreL, scoreR, round, target, cpuSkill;
  let serveTimer, mods, trail, matchOver, rallyCount, bestRally;

  round = 0;
  scoreL = 0;
  scoreR = 0;
  bestRally = 0;
  matchOver = false;
  setupRound();

  function setupRound() {
    const cfg = tournament ? TOURNAMENT[round] : { name: 'Match', skill: 0.78, target: 7 };
    target = cfg.target;
    cpuSkill = clamp(cfg.skill - api.assist * 0.12, 0.35, 1);
    scoreL = 0;
    scoreR = 0;
    left = { x: 34, y: api.H / 2, w: 13, h: 92, v: 0, curve: 0 };
    right = { x: api.W - 34, y: api.H / 2, w: 13, h: 92, v: 0, curve: 0 };
    mods = crazy ? rollMods() : { gravity: 0, curve: false, fire: false, shrink: false };
    trail = [];
    rallyCount = 0;
    resetBall(chance(0.5) ? 1 : -1);
    api.setStat('Round', tournament ? `${round + 1}/4` : '—');
    api.setStat('Score', `${scoreL} : ${scoreR}`);
    if (tournament) api.float(cfg.name, api.W / 2, api.H * 0.3, api.colors.n3);
  }

  function rollMods() {
    return {
      gravity: chance(0.5) ? rand(120, 320) * (chance(0.5) ? 1 : -1) : 0,
      curve: chance(0.6),
      fire: chance(0.5),
      shrink: chance(0.4),
    };
  }

  function resetBall(dir) {
    ball = {
      x: api.W / 2, y: api.H / 2,
      vx: dir * 340, vy: rand(-180, 180),
      r: 9, spin: 0, hot: 0,
    };
    serveTimer = 0.9;
    rallyCount = 0;
    trail = [];
  }

  function point(side) {
    if (side === 'left') scoreL++; else scoreR++;
    api.setStat('Score', `${scoreL} : ${scoreR}`);
    api.sfx(side === 'left' ? 'coin' : 'wrong');
    api.shake(1.5);
    api.flash(side === 'left' ? 'rgba(120,255,180,.25)' : 'rgba(255,90,110,.25)');
    api.particles.burst(side === 'left' ? api.W - 20 : 20, ball.y, 30, {
      color: side === 'left' ? api.colors.n3 : api.colors.danger, speedMax: 280, glow: true,
    });
    bestRally = Math.max(bestRally, rallyCount);

    if (scoreL >= target || scoreR >= target) endMatch();
    else resetBall(side === 'left' ? -1 : 1);
  }

  function endMatch() {
    const won = scoreL > scoreR;
    if (won && scoreR === 0) bump('pongShutout');
    api.addScore(won ? 1000 + scoreL * 100 : scoreL * 60);

    if (tournament && won && round < TOURNAMENT.length - 1) {
      round++;
      api.sfx('win');
      api.float('round won!', api.W / 2, api.H / 2, api.colors.n3);
      setTimeout(() => setupRound(), 100);
      return;
    }
    matchOver = true;
    const finalScore = tournament ? round + (won ? 1 : 0) : scoreL;
    if (won) api.win({ score: finalScore, extra: { 'Final': `${scoreL}–${scoreR}`, 'Best rally': bestRally } });
    else api.gameOver({ score: finalScore, extra: { 'Final': `${scoreL}–${scoreR}`, 'Best rally': bestRally } });
  }

  function movePaddle(p, dir, dt) {
    const speed = 520;
    p.v = dir * speed;
    p.y = clamp(p.y + p.v * dt, p.h / 2, api.H - p.h / 2);
  }

  function bounce(p, isLeft) {
    const offset = (ball.y - p.y) / (p.h / 2);
    const angle = offset * 0.9;
    const speed = clamp(Math.hypot(ball.vx, ball.vy) * 1.06, 340, 1000);
    ball.vx = (isLeft ? 1 : -1) * Math.cos(angle) * speed;
    ball.vy = Math.sin(angle) * speed + p.v * 0.18;
    ball.x = isLeft ? p.x + p.w / 2 + ball.r : p.x - p.w / 2 - ball.r;
    if (mods.curve) ball.spin = p.v * 0.004 + offset * 1.2;
    if (mods.fire) ball.hot = clamp(ball.hot + 0.25, 0, 1);
    rallyCount++;
    api.comboHit();
    api.sfx('bounce');
    api.particles.burst(ball.x, ball.y, 10, { color: paddleColor, speedMax: 160, life: 0.35, glow: true });
    if (mods.shrink) p.h = Math.max(46, p.h - 3);
  }

  return {
    update(dt) {
      if (matchOver) return;

      if (serveTimer > 0) {
        serveTimer -= dt;
        ball.x = api.W / 2;
        ball.y = api.H / 2;
        return;
      }

      // Left paddle — player
      const upL = api.input.keyDown('KeyW') || api.input.down('up');
      const downL = api.input.keyDown('KeyS') || api.input.down('down');
      const mouse = api.input.mouse;
      if (mouse.inside && mouse.x < api.W / 2) {
        left.v = (mouse.y - left.y) * 8;
        left.y = clamp(mouse.y, left.h / 2, api.H - left.h / 2);
      } else {
        movePaddle(left, (downL ? 1 : 0) - (upL ? 1 : 0), dt);
      }

      // Right paddle — player two or CPU
      if (twoPlayer) {
        const upR = api.input.keyDown('ArrowUp');
        const downR = api.input.keyDown('ArrowDown');
        movePaddle(right, (downR ? 1 : 0) - (upR ? 1 : 0), dt);
      } else {
        // Predict where the ball crosses the CPU's plane, with skill-scaled error.
        let targetY = api.H / 2;
        if (ball.vx > 0) {
          const t = (right.x - ball.x) / Math.max(1, ball.vx);
          targetY = ball.y + ball.vy * t;
          const bounces = Math.floor(Math.abs(targetY) / api.H);
          targetY = Math.abs(targetY % (api.H * 2));
          if (targetY > api.H) targetY = api.H * 2 - targetY;
          targetY += (1 - cpuSkill) * rand(-110, 110);
        }
        const diff = targetY - right.y;
        const maxSpeed = 300 + cpuSkill * 380;
        right.v = clamp(diff * 6, -maxSpeed, maxSpeed);
        right.y = clamp(right.y + right.v * dt, right.h / 2, api.H - right.h / 2);
      }

      // Ball
      if (mods.gravity) ball.vy += mods.gravity * dt;
      if (ball.spin) {
        ball.vy += ball.spin * 60 * dt;
        ball.spin *= 0.985;
      }
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.hot = Math.max(0, ball.hot - dt * 0.15);

      trail.push({ x: ball.x, y: ball.y });
      if (trail.length > 14) trail.shift();

      if (ball.y - ball.r < 0) { ball.y = ball.r; ball.vy = Math.abs(ball.vy); api.sfx('tick'); }
      if (ball.y + ball.r > api.H) { ball.y = api.H - ball.r; ball.vy = -Math.abs(ball.vy); api.sfx('tick'); }

      if (ball.vx < 0 && ball.x - ball.r < left.x + left.w / 2 && ball.x > left.x - 20 && Math.abs(ball.y - left.y) < left.h / 2 + ball.r) {
        bounce(left, true);
      }
      if (ball.vx > 0 && ball.x + ball.r > right.x - right.w / 2 && ball.x < right.x + 20 && Math.abs(ball.y - right.y) < right.h / 2 + ball.r) {
        bounce(right, false);
      }

      if (ball.x < -30) { api.comboBreak(); point('right'); }
      if (ball.x > api.W + 30) point('left');

      if (ball.hot > 0.3) {
        api.particles.trail(ball.x, ball.y, { color: ['#ff8a1e', '#ffd166'], size: ball.r * 0.5, life: 0.3 });
      }

      api.setStat('Rally', rallyCount);
      api.musicIntensity(clamp(0.7 + rallyCount * 0.03, 0.7, 1.3));
    },

    draw(ctx) {
      ctx.fillStyle = '#04120f';
      ctx.fillRect(0, 0, api.W, api.H);

      // Centre line
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.16)';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 14]);
      ctx.beginPath();
      ctx.moveTo(api.W / 2, 0);
      ctx.lineTo(api.W / 2, api.H);
      ctx.stroke();
      ctx.restore();

      // Score
      text(ctx, String(scoreL), api.W / 2 - 70, 52, { size: 54, color: 'rgba(255,255,255,.35)' });
      text(ctx, String(scoreR), api.W / 2 + 70, 52, { size: 54, color: 'rgba(255,255,255,.35)' });

      // Trail
      trail.forEach((t, i) => {
        const a = i / trail.length;
        ctx.globalAlpha = a * 0.4;
        circle(ctx, t.x, t.y, ball.r * a, ball.hot > 0.3 ? '#ff8a1e' : api.colors.n1);
      });
      ctx.globalAlpha = 1;

      // Paddles
      const lc = mods.curve ? api.colors.n3 : paddleColor;
      drawPaddle(ctx, left, lc, mods.curve);
      drawPaddle(ctx, right, twoPlayer ? api.colors.n2 : api.colors.danger, mods.curve);

      // Ball
      const bc = ball.hot > 0.3 ? '#ff8a1e' : '#ffffff';
      circle(ctx, ball.x, ball.y, ball.r, bc, { blur: 22 });

      if (serveTimer > 0) {
        text(ctx, serveTimer > 0.45 ? 'READY' : 'GO', api.W / 2, api.H / 2 - 60, { size: 28, color: api.colors.n3, blur: 16 });
      }

      // Mods readout
      if (crazy) {
        const active = [
          mods.gravity ? `gravity ${mods.gravity > 0 ? '↓' : '↑'}` : null,
          mods.curve ? 'curve' : null,
          mods.fire ? 'fireball' : null,
          mods.shrink ? 'shrinking paddles' : null,
        ].filter(Boolean);
        text(ctx, active.join('  ·  ') || 'no mods', api.W / 2, api.H - 16, { size: 12, color: api.colors.n2 });
      }
      if (twoPlayer) {
        text(ctx, 'W / S', 34, api.H - 16, { size: 11, align: 'left', color: api.colors.dim });
        text(ctx, '↑ / ↓', api.W - 34, api.H - 16, { size: 11, align: 'right', color: api.colors.dim });
      }
      text(ctx, `First to ${target}`, api.W / 2, api.H - 34, { size: 11, color: api.colors.dim });
    },
  };

  function drawPaddle(ctx, p, color, curved) {
    if (curved) {
      ctx.save();
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      const bend = p === left ? 1 : -1;
      ctx.moveTo(p.x - p.w / 2, p.y - p.h / 2);
      ctx.quadraticCurveTo(p.x + bend * p.w * 1.6, p.y, p.x - p.w / 2, p.y + p.h / 2);
      ctx.lineTo(p.x + p.w / 2, p.y + p.h / 2);
      ctx.quadraticCurveTo(p.x + bend * p.w * 2.2, p.y, p.x + p.w / 2, p.y - p.h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      glowRect(ctx, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, color, { radius: 6, blur: 18 });
    }
  }
}
