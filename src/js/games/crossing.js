/**
 * Frog Crossing — lanes of traffic, a river of logs and turtles, wildlife,
 * weather and five homes to fill.
 */

import { text, circle, roundRect, vGradient, glowRect } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 900, height: 660, music: 'retro-quest',
  touch: { pad: 'dpad', swipe: true, hint: 'Swipe or use the pad to hop' },
};

const CARS = ['🚗', '🚙', '🚚', '🚕', '🏎️', '🚛'];

export function create(api) {
  const night = api.mode === 'night' || api.mode === 'halloween';
  const spooky = api.mode === 'halloween';
  const storm = api.mode === 'storm';
  const endless = api.mode === 'endless';

  const ROWS = 15;
  const rowH = Math.floor((api.H - 40) / ROWS);
  const cellW = 60;
  const cols = Math.floor(api.W / cellW);

  let frog, lanes, homes, lives, level, timeLeft, wind, hopAnim, deathTimer, scrollOffset;

  lives = 3;
  level = 1;
  scrollOffset = 0;
  buildLevel();
  resetFrog();

  function buildLevel() {
    lanes = [];
    // Row 0 = homes, rows 1-5 = river, row 6 = median, rows 7-13 = road, row 14 = start.
    for (let r = 0; r < ROWS; r++) {
      if (r === 0) { lanes.push({ type: 'home' }); continue; }
      if (r >= 1 && r <= 5) {
        const dir = r % 2 === 0 ? 1 : -1;
        const speed = (40 + level * 8 + rand(0, 30)) * dir;
        const kind = chance(0.35) ? 'turtle' : 'log';
        lanes.push({ type: 'river', dir, speed, items: makeItems(kind, speed), kind });
        continue;
      }
      if (r === 6 || r === ROWS - 1) { lanes.push({ type: 'safe' }); continue; }
      const dir = r % 2 === 0 ? 1 : -1;
      const speed = (70 + level * 12 + rand(0, 60)) * dir;
      lanes.push({ type: 'road', dir, speed, items: makeItems('car', speed) });
    }

    homes = Array.from({ length: 5 }, (_, i) => ({ x: 60 + i * ((api.W - 120) / 4), filled: false, gator: false }));
    timeLeft = 45 + api.assist * 10;
    api.setStat('Level', level);
    api.setStat('Lives', '♥'.repeat(lives));
  }

  function makeItems(kind, speed) {
    const items = [];
    const count = kind === 'car' ? randInt(2, 4) : randInt(2, 3);
    const spacing = api.W / count;
    for (let i = 0; i < count; i++) {
      const width = kind === 'car' ? rand(46, 74) : rand(100, 170);
      items.push({
        x: i * spacing + rand(0, spacing * 0.4),
        w: width,
        glyph: kind === 'car' ? pick(CARS) : null,
        dive: kind === 'turtle' ? rand(0, 6) : -1,
        kind,
      });
    }
    return items;
  }

  function resetFrog() {
    frog = { col: Math.floor(cols / 2), row: ROWS - 1, px: 0, py: 0, riding: null, dir: 0 };
    frog.px = frog.col * cellW + cellW / 2;
    frog.py = frog.row * rowH + rowH / 2 + 20;
    hopAnim = 0;
    deathTimer = 0;
  }

  const rowY = (r) => r * rowH + 20;

  function hop(dx, dy) {
    if (deathTimer > 0) return;
    const nr = clamp(frog.row + dy, 0, ROWS - 1);
    frog.px += dx * cellW;
    frog.px = clamp(frog.px, 12, api.W - 12);
    if (dy !== 0 && nr !== frog.row) {
      if (dy < 0) api.addScore(10);
      frog.row = nr;
    }
    frog.dir = dx > 0 ? 0 : dx < 0 ? Math.PI : dy < 0 ? -Math.PI / 2 : Math.PI / 2;
    frog.riding = null;
    hopAnim = 0.18;
    api.sfx('jump');
    checkArrival();
  }

  function checkArrival() {
    if (frog.row !== 0) return;
    const home = homes.find((h) => !h.filled && Math.abs(h.x - frog.px) < 42);
    if (!home) { die('missed the lily pad'); return; }
    home.filled = true;
    api.addScore(200 + Math.round(timeLeft * 8));
    api.comboHit();
    api.sfx('win');
    api.particles.burst(home.x, rowY(0) + rowH / 2, 30, { color: ['#7dff9e', '#fff'], speedMax: 240, glow: true });
    if (homes.every((h) => h.filled)) {
      bump('crossingFull');
      level++;
      api.addScore(1000);
      api.float(`level ${level}`, api.W / 2, api.H / 2, api.colors.n3);
      buildLevel();
    }
    resetFrog();
  }

  function die(reason) {
    if (deathTimer > 0) return;
    lives--;
    api.tookDamage();
    api.comboBreak();
    api.sfx('splat');
    api.shake(2);
    api.particles.burst(frog.px, frog.py, 24, { color: ['#7dff9e', '#4a8f3f'], speedMax: 200, life: 0.7, gravity: 400 });
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    if (lives <= 0) {
      api.gameOver({ extra: { Level: level, Homes: homes.filter((h) => h.filled).length } });
    } else {
      deathTimer = 0.9;
    }
  }

  return {
    update(dt) {
      if (deathTimer > 0) {
        deathTimer -= dt;
        if (deathTimer <= 0) resetFrog();
        return;
      }

      timeLeft -= dt;
      api.setStat('Time', Math.max(0, Math.ceil(timeLeft)));
      if (timeLeft <= 0) { die('time'); timeLeft = 45; return; }

      if (api.input.pressed('up')) hop(0, -1);
      else if (api.input.pressed('down')) hop(0, 1);
      else if (api.input.pressed('left')) hop(-1, 0);
      else if (api.input.pressed('right')) hop(1, 0);

      hopAnim = Math.max(0, hopAnim - dt);

      if (storm) {
        wind = Math.sin(api.elapsed * 0.7) * 40 + Math.sin(api.elapsed * 2.3) * 18;
        frog.px += wind * dt;
        frog.px = clamp(frog.px, 12, api.W - 12);
      }

      // Move lane traffic
      for (const lane of lanes) {
        if (!lane.items) continue;
        for (const item of lane.items) {
          item.x += lane.speed * dt;
          if (lane.speed > 0 && item.x > api.W + item.w) item.x = -item.w - rand(0, 120);
          if (lane.speed < 0 && item.x < -item.w) item.x = api.W + rand(0, 120);
          if (item.dive >= 0) {
            item.dive -= dt;
            if (item.dive < -1.6) item.dive = rand(4, 9);
          }
        }
      }

      // Interact with the frog's row
      const lane = lanes[frog.row];
      frog.py = rowY(frog.row) + rowH / 2;

      if (lane?.type === 'road') {
        for (const car of lane.items) {
          if (frog.px > car.x - car.w / 2 && frog.px < car.x + car.w / 2) { die('car'); return; }
        }
      } else if (lane?.type === 'river') {
        let riding = null;
        for (const item of lane.items) {
          const submerged = item.dive >= 0 && item.dive < 0;
          if (submerged) continue;
          if (frog.px > item.x - item.w / 2 && frog.px < item.x + item.w / 2) { riding = item; break; }
        }
        if (!riding) { die('water'); return; }
        frog.px += lane.speed * dt;
        if (frog.px < -10 || frog.px > api.W + 10) { die('washed away'); return; }
      }

      api.setScore(api.score);
      api.musicIntensity(clamp(0.7 + level * 0.06, 0.7, 1.2));
    },

    draw(ctx) {
      // Background bands
      for (let r = 0; r < ROWS; r++) {
        const lane = lanes[r];
        const y = rowY(r);
        let color = '#1d4a22';
        if (lane.type === 'river') color = night ? '#0a2038' : '#123a5e';
        else if (lane.type === 'road') color = night ? '#131318' : '#26262e';
        else if (lane.type === 'home') color = night ? '#0a2a12' : '#14401d';
        ctx.fillStyle = color;
        ctx.fillRect(0, y, api.W, rowH);

        if (lane.type === 'road') {
          ctx.fillStyle = 'rgba(255,255,255,.22)';
          for (let x = 0; x < api.W; x += 46) ctx.fillRect(x, y + rowH / 2 - 1.5, 24, 3);
        }
      }

      // Homes
      for (const h of homes) {
        const y = rowY(0) + rowH / 2;
        roundRect(ctx, h.x - 34, rowY(0) + 4, 68, rowH - 8, 8);
        ctx.fillStyle = h.filled ? 'rgba(125,255,158,.3)' : 'rgba(0,0,0,.45)';
        ctx.fill();
        ctx.strokeStyle = h.filled ? '#7dff9e' : 'rgba(255,255,255,.3)';
        ctx.lineWidth = 2;
        ctx.stroke();
        text(ctx, h.filled ? '🐸' : (spooky ? '🕸️' : '🪷'), h.x, y, { size: rowH * 0.6 });
      }

      // Lane contents
      for (let r = 0; r < ROWS; r++) {
        const lane = lanes[r];
        if (!lane.items) continue;
        const y = rowY(r);
        for (const item of lane.items) {
          if (lane.type === 'road') {
            text(ctx, spooky && chance(0.0008) ? '👻' : item.glyph, item.x, y + rowH / 2, {
              size: rowH * 0.75,
            });
            if (night) {
              // Headlight cone
              const dir = Math.sign(lane.speed);
              const g = ctx.createLinearGradient(item.x, y, item.x + dir * 120, y);
              g.addColorStop(0, 'rgba(255,240,180,.4)');
              g.addColorStop(1, 'rgba(255,240,180,0)');
              ctx.fillStyle = g;
              ctx.beginPath();
              ctx.moveTo(item.x + dir * item.w * 0.4, y + rowH * 0.3);
              ctx.lineTo(item.x + dir * 130, y);
              ctx.lineTo(item.x + dir * 130, y + rowH);
              ctx.lineTo(item.x + dir * item.w * 0.4, y + rowH * 0.7);
              ctx.fill();
            }
          } else if (item.kind === 'log') {
            roundRect(ctx, item.x - item.w / 2, y + 6, item.w, rowH - 12, 8);
            ctx.fillStyle = '#6b4423';
            ctx.fill();
            ctx.strokeStyle = '#4a2f18';
            ctx.lineWidth = 2;
            ctx.stroke();
          } else {
            const submerged = item.dive < 0;
            ctx.globalAlpha = submerged ? 0.25 : 1;
            const n = Math.max(1, Math.round(item.w / 44));
            for (let i = 0; i < n; i++) {
              text(ctx, '🐢', item.x - item.w / 2 + 22 + i * 44, y + rowH / 2, { size: rowH * 0.7 });
            }
            ctx.globalAlpha = 1;
          }
        }
      }

      // Frog
      if (deathTimer <= 0) {
        const squash = 1 + hopAnim * 1.4;
        ctx.save();
        ctx.translate(frog.px, frog.py);
        ctx.scale(1 / squash, squash);
        text(ctx, spooky ? '🐸' : '🐸', 0, 0, { size: rowH * 0.8 });
        ctx.restore();
      } else {
        text(ctx, '💥', frog.px, frog.py, { size: rowH * 0.8 });
      }

      // Night / storm overlays
      if (night) {
        ctx.fillStyle = 'rgba(4,6,20,.45)';
        ctx.fillRect(0, 0, api.W, api.H);
        const g = ctx.createRadialGradient(frog.px, frog.py, 20, frog.px, frog.py, 190);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(2,3,12,.75)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, api.W, api.H);
      }
      if (storm) {
        ctx.strokeStyle = 'rgba(180,220,255,.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < 70; i++) {
          const x = (i * 137 + api.elapsed * 700) % api.W;
          const y = (i * 91 + api.elapsed * 900) % api.H;
          ctx.moveTo(x, y);
          ctx.lineTo(x - 6, y + 14);
        }
        ctx.stroke();
      }

      // Timer bar
      ctx.fillStyle = 'rgba(255,255,255,.15)';
      ctx.fillRect(0, api.H - 8, api.W, 8);
      ctx.fillStyle = timeLeft < 10 ? api.colors.danger : api.colors.n3;
      ctx.fillRect(0, api.H - 8, api.W * clamp(timeLeft / 45, 0, 1), 8);
    },
  };
}
