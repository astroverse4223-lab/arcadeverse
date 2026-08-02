/** Mole Mayhem — combo whacking with special moles, powerups and a boss mole. */

import { text, circle, roundRect, bar, ring } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 860, height: 620, music: 'arcade-fever',
  touch: { hint: 'Tap the moles' },
};

const MOLE_TYPES = [
  { id: 'normal', glyph: '🐹', score: 100, life: 1.4, weight: 60 },
  { id: 'fast', glyph: '🐭', score: 250, life: 0.75, weight: 20 },
  { id: 'gold', glyph: '🐹', score: 600, life: 0.9, weight: 8, gold: true },
  { id: 'bomb', glyph: '💣', score: -400, life: 1.5, weight: 12, bad: true },
  { id: 'heal', glyph: '💚', score: 0, life: 1.4, weight: 4, heal: true },
];

export function create(api) {
  const frenzy = api.mode === 'frenzy';
  const bossMode = api.mode === 'boss';

  const COLS = 4;
  const ROWS = 3;
  const holeW = 150;
  const holeH = 110;
  const ox = (api.W - COLS * holeW) / 2;
  const oy = (api.H - ROWS * holeH) / 2 + 20;

  let holes, timeLeft, spawnTimer, misses, hits, boss, hammer, slowTimer, lives;

  holes = Array.from({ length: COLS * ROWS }, (_, i) => ({
    col: i % COLS,
    row: Math.floor(i / COLS),
    mole: null,
    pop: 0,
    hitAnim: 0,
  }));
  timeLeft = frenzy ? 45 : 60;
  spawnTimer = 0;
  misses = 0;
  hits = 0;
  lives = 3;
  slowTimer = 0;
  hammer = { x: api.W / 2, y: api.H / 2, swing: 0 };
  boss = bossMode ? { hp: 30, maxHp: 30, hole: 0, timer: 2, state: 'hidden', attack: 0 } : null;

  api.setStat('Time', Math.ceil(timeLeft));

  const holeX = (h) => ox + h.col * holeW + holeW / 2;
  const holeY = (h) => oy + h.row * holeH + holeH / 2;

  function pickType() {
    const pool = MOLE_TYPES.filter((t) => !(bossMode && t.id === 'gold'));
    const total = pool.reduce((s, t) => s + t.weight, 0);
    let roll = rand(total);
    for (const t of pool) {
      roll -= t.weight;
      if (roll <= 0) return t;
    }
    return pool[0];
  }

  function spawn() {
    const free = holes.filter((h) => !h.mole);
    if (!free.length) return;
    const hole = pick(free);
    const type = pickType();
    const difficulty = clamp(1 - timeLeft / 60, 0, 1);
    hole.mole = {
      type,
      life: type.life * (frenzy ? 0.72 : 1) * (1 - difficulty * 0.3) * (1 + api.assist * 0.15),
      maxLife: type.life,
      hit: false,
    };
    hole.pop = 0;
  }

  function whack(hole) {
    hammer.swing = 0.22;
    api.sfx('whoosh');
    if (!hole || !hole.mole || hole.mole.hit) {
      misses++;
      api.comboBreak();
      return;
    }
    const mole = hole.mole;
    mole.hit = true;
    hole.hitAnim = 0.3;

    if (mole.type.bad) {
      lives--;
      api.tookDamage();
      api.comboBreak();
      api.addScore(mole.type.score);
      api.sfx('explosion');
      api.shake(2);
      api.flash('rgba(255,90,80,.3)');
      api.particles.burst(holeX(hole), holeY(hole), 30, { color: ['#ff4d3d', '#ffd166'], speedMax: 280, glow: true });
      api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
      if (lives <= 0) end();
      return;
    }

    if (mole.type.heal) {
      lives = Math.min(5, lives + 1);
      slowTimer = 4;
      api.sfx('powerup');
      api.setStat('Lives', '♥'.repeat(lives));
      api.float('slow motion!', holeX(hole), holeY(hole) - 40, api.colors.n3);
      return;
    }

    hits++;
    const combo = api.comboHit();
    const points = Math.round(mole.type.score * (1 + combo * 0.08));
    api.addScore(points);
    api.sfx(mole.type.gold ? 'gem' : 'hit');
    api.float(`+${points}`, holeX(hole), holeY(hole) - 30, mole.type.gold ? api.colors.gold : api.colors.n3);
    api.particles.burst(holeX(hole), holeY(hole), mole.type.gold ? 26 : 14, {
      color: mole.type.gold ? ['#ffd166', '#fff'] : ['#c9a06a', '#fff'], speedMax: 220, life: 0.5, glow: true,
    });
    if (combo % 10 === 0) {
      api.float(`${combo}× COMBO!`, api.W / 2, 120, api.colors.n2);
      api.sfx('powerup');
    }
  }

  function whackBoss() {
    if (!boss || boss.state !== 'up') return;
    boss.hp -= 1;
    api.addScore(300);
    api.comboHit();
    api.sfx('hit');
    api.shake(1);
    const hole = holes[boss.hole];
    api.particles.burst(holeX(hole), holeY(hole), 18, { color: [api.colors.n2, '#fff'], speedMax: 240, glow: true });
    if (boss.hp <= 0) {
      bump('whackBoss');
      api.addScore(5000);
      api.sfx('bigExplosion');
      api.shake(3);
      api.particles.burst(api.W / 2, api.H / 2, 70, { color: [api.colors.n2, '#ffd166', '#fff'], speedMax: 400, glow: true, life: 1 });
      boss = null;
      api.win({ extra: { Hits: hits, Accuracy: `${hits + misses ? Math.round((hits / (hits + misses)) * 100) : 0}%` } });
    }
  }

  function end() {
    const accuracy = hits + misses ? Math.round((hits / (hits + misses)) * 100) : 0;
    api.gameOver({
      accuracy: { hits, shots: hits + misses },
      extra: { Hits: hits, Misses: misses, Accuracy: `${accuracy}%` },
    });
  }

  return {
    update(dt) {
      const scale = slowTimer > 0 ? 0.45 : 1;
      slowTimer = Math.max(0, slowTimer - dt);

      timeLeft -= dt;
      api.setStat('Time', Math.max(0, Math.ceil(timeLeft)));
      if (timeLeft <= 0 && !bossMode) { end(); return; }

      const mouse = api.input.mouse;
      hammer.x = mouse.x;
      hammer.y = mouse.y;
      hammer.swing = Math.max(0, hammer.swing - dt);

      if (mouse.justDown && mouse.inside) {
        const hole = holes.find((h) => Math.abs(mouse.x - holeX(h)) < holeW / 2.4 && Math.abs(mouse.y - holeY(h)) < holeH / 2.4);
        if (boss && boss.state === 'up' && holes[boss.hole] === hole) whackBoss();
        else whack(hole);
      }
      for (let i = 0; i < 9; i++) {
        if (api.input.keyPressed(`Digit${i + 1}`) && holes[i]) whack(holes[i]);
      }

      spawnTimer -= dt * scale;
      if (spawnTimer <= 0) {
        const rate = frenzy ? rand(0.16, 0.4) : rand(0.35, 0.8);
        spawnTimer = rate * (1 + api.assist * 0.2);
        spawn();
        if (frenzy && chance(0.4)) spawn();
      }

      for (const hole of holes) {
        hole.hitAnim = Math.max(0, hole.hitAnim - dt * 3);
        if (!hole.mole) { hole.pop = Math.max(0, hole.pop - dt * 6); continue; }
        hole.pop = Math.min(1, hole.pop + dt * 8);
        hole.mole.life -= dt * scale;
        if (hole.mole.hit && hole.hitAnim <= 0) hole.mole = null;
        else if (hole.mole && hole.mole.life <= 0) {
          if (!hole.mole.hit && !hole.mole.type.bad && !hole.mole.type.heal) {
            api.comboBreak();
            misses++;
          }
          hole.mole = null;
        }
      }

      if (boss) {
        boss.timer -= dt * scale;
        if (boss.timer <= 0) {
          if (boss.state === 'up') {
            boss.state = 'hidden';
            boss.timer = rand(0.7, 1.5);
            boss.attack++;
            if (boss.attack % 3 === 0) {
              lives--;
              api.tookDamage();
              api.sfx('hurt');
              api.shake(2);
              api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
              if (lives <= 0) { end(); return; }
            }
          } else {
            boss.state = 'up';
            boss.hole = randInt(holes.length);
            boss.timer = clamp(1.6 - (1 - boss.hp / boss.maxHp) * 0.9, 0.5, 1.6);
            api.sfx('boss');
          }
        }
      }

      api.setStat('Combo', `${api.combo}×`);
      api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
      api.musicIntensity(clamp(0.8 + api.combo * 0.02, 0.8, 1.3));
    },

    draw(ctx) {
      ctx.fillStyle = '#2a1c0d';
      ctx.fillRect(0, 0, api.W, api.H);
      // Dirt texture
      ctx.fillStyle = 'rgba(0,0,0,.12)';
      for (let i = 0; i < 120; i++) {
        const x = (i * 137) % api.W;
        const y = (i * 211) % api.H;
        ctx.fillRect(x, y, 3, 2);
      }

      for (const hole of holes) {
        const hx = holeX(hole);
        const hy = holeY(hole);
        // Hole
        ctx.fillStyle = '#160d05';
        ctx.beginPath();
        ctx.ellipse(hx, hy + 18, holeW * 0.34, holeH * 0.2, 0, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.5)';
        ctx.lineWidth = 4;
        ctx.stroke();

        if (hole.mole) {
          const rise = hole.pop * 46;
          const squash = hole.hitAnim > 0 ? 1 + hole.hitAnim : 1;
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(hx, hy + 18, holeW * 0.34, holeH * 0.4, 0, Math.PI, 0);
          ctx.rect(hx - holeW * 0.34, hy - 80, holeW * 0.68, 98);
          ctx.clip();
          ctx.translate(hx, hy + 18 - rise);
          ctx.scale(1 / squash, squash);
          text(ctx, hole.mole.type.glyph, 0, 0, { size: 54 });
          if (hole.mole.type.gold) {
            ring(ctx, 0, 0, 34, api.colors.gold, 3, 18);
          }
          ctx.restore();

          if (!hole.mole.hit && !hole.mole.type.bad) {
            bar(ctx, hx - 26, hy + 34, 52, 3, hole.mole.life / hole.mole.maxLife, api.colors.n3);
          }
        }

        if (hole.hitAnim > 0) {
          text(ctx, '💥', hx, hy - 10, { size: 40 * (1 + hole.hitAnim) });
        }
      }

      if (boss && boss.state === 'up') {
        const hole = holes[boss.hole];
        text(ctx, '👹', holeX(hole), holeY(hole) - 14, { size: 74 });
        bar(ctx, api.W / 2 - 150, 26, 300, 8, boss.hp / boss.maxHp, api.colors.danger);
        text(ctx, 'BOSS MOLE', api.W / 2, 16, { size: 11, color: '#fff' });
      } else if (boss) {
        bar(ctx, api.W / 2 - 150, 26, 300, 8, boss.hp / boss.maxHp, api.colors.danger);
      }

      // Hammer cursor
      ctx.save();
      ctx.translate(hammer.x, hammer.y);
      ctx.rotate(-0.5 + hammer.swing * 4);
      text(ctx, '🔨', 0, 0, { size: 44 });
      ctx.restore();

      if (slowTimer > 0) {
        ctx.fillStyle = 'rgba(80,180,255,.1)';
        ctx.fillRect(0, 0, api.W, api.H);
        text(ctx, 'SLOW MOTION', api.W / 2, api.H - 24, { size: 14, color: api.colors.n1, blur: 12 });
      }
    },
  };
}
