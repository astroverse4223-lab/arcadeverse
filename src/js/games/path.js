/** Memory Path — watch the glowing route light up, then walk it from memory. */

import { text, roundRect, glowRect, circle, bar } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 820, height: 660, music: 'chill-zen',
  touch: { pad: 'dpad', hint: 'Tap tiles or use the pad', landscape: false },
};

export function create(api) {
  const blind = api.mode === 'blind';
  const timed = api.mode === 'timed';

  let level, cols, rows, cell, ox, oy, route, showIndex, phase, timer, cursor, step, lives, ended, wrongFlash;

  level = 1;
  lives = 3;
  ended = false;
  wrongFlash = 0;
  buildLevel();

  function buildLevel() {
    cols = clamp(4 + Math.floor(level / 3), 4, 8);
    rows = clamp(4 + Math.floor(level / 4), 4, 7);
    cell = Math.floor(Math.min((api.W - 120) / cols, (api.H - 200) / rows));
    ox = (api.W - cols * cell) / 2;
    oy = (api.H - rows * cell) / 2 + 20;

    route = generateRoute();
    showIndex = 0;
    step = 0;
    phase = 'show';
    timer = 0.7;
    cursor = { x: route[0].x, y: route[0].y };
    api.setStat('Level', level);
    api.setStat('Steps', route.length);
  }

  /** Random self-avoiding walk from the bottom row to the top row. */
  function generateRoute() {
    const length = clamp(3 + level, 3, cols * rows - 2);
    for (let attempt = 0; attempt < 60; attempt++) {
      const start = { x: randInt(cols), y: rows - 1 };
      const cells = [start];
      const seen = new Set([`${start.x},${start.y}`]);
      let cur = start;
      let ok = true;
      for (let i = 1; i < length; i++) {
        const options = [[1, 0], [-1, 0], [0, -1], [0, 1]]
          .map(([dx, dy]) => ({ x: cur.x + dx, y: cur.y + dy }))
          .filter((p) => p.x >= 0 && p.y >= 0 && p.x < cols && p.y < rows && !seen.has(`${p.x},${p.y}`));
        if (!options.length) { ok = false; break; }
        // Bias upward so routes travel across the board.
        const weighted = options.flatMap((p) => (p.y < cur.y ? [p, p, p] : [p]));
        cur = pick(weighted);
        seen.add(`${cur.x},${cur.y}`);
        cells.push(cur);
      }
      if (ok) return cells;
    }
    return [{ x: 0, y: rows - 1 }, { x: 0, y: rows - 2 }];
  }

  const tileX = (x) => ox + x * cell;
  const tileY = (y) => oy + y * cell;

  function tryStep(nx, ny) {
    if (phase !== 'input' || ended) return;
    const expected = route[step + 1];
    if (!expected) return;

    if (expected.x === nx && expected.y === ny) {
      step++;
      cursor = { x: nx, y: ny };
      api.comboHit();
      api.addScore(30 * level);
      api.sfx('blip');
      api.particles.burst(tileX(nx) + cell / 2, tileY(ny) + cell / 2, 8, {
        color: api.colors.n3, speedMax: 140, life: 0.4, glow: true,
      });
      if (step >= route.length - 1) complete();
    } else {
      wrong();
    }
  }

  function complete() {
    phase = 'done';
    timer = 0.9;
    api.addScore(400 + level * 120);
    api.sfx('win');
    api.particles.burst(api.W / 2, api.H / 2, 40, { color: [api.colors.n1, api.colors.n3], speedMax: 300, glow: true });
    if (blind && level >= 10) bump('pathBlind10');
  }

  function wrong() {
    lives--;
    wrongFlash = 0.4;
    api.tookDamage();
    api.comboBreak();
    api.sfx('wrong');
    api.shake(2);
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    if (lives <= 0) {
      ended = true;
      api.gameOver({ score: level - 1, extra: { Level: level, 'Route length': route.length } });
    } else {
      phase = 'show';
      showIndex = 0;
      step = 0;
      cursor = { x: route[0].x, y: route[0].y };
      timer = 0.8;
    }
  }

  return {
    update(dt) {
      if (ended) return;
      wrongFlash = Math.max(0, wrongFlash - dt);

      if (phase === 'show') {
        timer -= dt;
        if (timer <= 0) {
          if (showIndex < route.length) {
            api.sfx('tick');
            showIndex++;
            timer = clamp(0.42 - level * 0.008, 0.16, 0.42);
          } else {
            phase = 'input';
            timer = timed ? clamp(12 - level * 0.3, 4, 12) : 0;
          }
        }
        return;
      }

      if (phase === 'done') {
        timer -= dt;
        if (timer <= 0) { level++; buildLevel(); }
        return;
      }

      if (timed) {
        timer -= dt;
        api.setStat('Time', `${Math.max(0, timer).toFixed(1)}s`);
        if (timer <= 0) { wrong(); return; }
      }

      if (api.input.pressed('up')) tryStep(cursor.x, cursor.y - 1);
      else if (api.input.pressed('down')) tryStep(cursor.x, cursor.y + 1);
      else if (api.input.pressed('left')) tryStep(cursor.x - 1, cursor.y);
      else if (api.input.pressed('right')) tryStep(cursor.x + 1, cursor.y);

      const mouse = api.input.mouse;
      if (mouse.justDown && mouse.inside) {
        const gx = Math.floor((mouse.x - ox) / cell);
        const gy = Math.floor((mouse.y - oy) / cell);
        if (gx >= 0 && gy >= 0 && gx < cols && gy < rows) tryStep(gx, gy);
      }

      api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    },

    draw(ctx) {
      ctx.fillStyle = '#0c0a1c';
      ctx.fillRect(0, 0, api.W, api.H);

      const revealed = new Set(route.slice(0, showIndex).map((p) => `${p.x},${p.y}`));
      const walked = new Set(route.slice(0, step + 1).map((p) => `${p.x},${p.y}`));

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const key = `${x},${y}`;
          const px = tileX(x) + 3;
          const py = tileY(y) + 3;
          const size = cell - 6;

          let color = 'rgba(255,255,255,.05)';
          let blur = 0;
          if (phase === 'show' && revealed.has(key)) { color = api.colors.n1; blur = 20; }
          else if (phase !== 'show' && !blind && walked.has(key)) { color = api.colors.n3; blur = 16; }
          else if (phase === 'done' && route.some((p) => p.x === x && p.y === y)) { color = api.colors.n3; blur = 18; }

          if (blur) glowRect(ctx, px, py, size, size, color, { radius: 8, blur });
          else {
            roundRect(ctx, px, py, size, size, 8);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,.06)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }

      // Start marker
      const start = route[0];
      circle(ctx, tileX(start.x) + cell / 2, tileY(start.y) + cell / 2, cell * 0.16, api.colors.gold, { blur: 14 });

      // Cursor
      if (phase === 'input' || phase === 'done') {
        const cx = tileX(cursor.x) + cell / 2;
        const cy = tileY(cursor.y) + cell / 2;
        const pulse = 0.8 + Math.sin(api.elapsed * 6) * 0.2;
        circle(ctx, cx, cy, cell * 0.24 * pulse, '#fff', { blur: 20 });
      }

      if (wrongFlash > 0) {
        ctx.fillStyle = `rgba(255,60,80,${wrongFlash * 0.4})`;
        ctx.fillRect(0, 0, api.W, api.H);
      }

      const label = phase === 'show' ? 'MEMORISE THE ROUTE'
        : phase === 'input' ? `WALK IT  ${step}/${route.length - 1}`
          : 'PERFECT';
      text(ctx, label, api.W / 2, 44, { size: 20, color: phase === 'input' ? api.colors.n3 : api.colors.n1, blur: 14 });
      text(ctx, `Level ${level}${blind ? ' · blind' : ''}${timed ? ' · timed' : ''}`, api.W / 2, 70, { size: 12, color: api.colors.dim });

      if (phase === 'input' && timed) {
        bar(ctx, api.W / 2 - 150, 84, 300, 5, clamp(timer / clamp(12 - level * 0.3, 4, 12), 0, 1), api.colors.n1);
      }
      text(ctx, api.touch ? 'Tap the next tile in the route' : 'Arrows / WASD or click adjacent tiles', api.W / 2, api.H - 20, { size: 11, color: api.colors.dim });
    },
  };
}
