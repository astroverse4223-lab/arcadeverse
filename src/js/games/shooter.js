/**
 * Star Lancer — vertical shooter with an upgradeable ship, many enemy
 * archetypes, missiles, asteroids and multi-phase bosses.
 */

import { text, circle, poly, bar, makeStars, starfield, line, roundRect } from '../engine/draw.js';
import { getItem } from '../data/items.js';
import { bump, best } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU, dist } from '../core/util.js';

export const config = { width: 820, height: 660, music: 'midnight-run',
  touch: { pad: 'stick', buttons: [{ action: 'action', label: 'FIRE' }, { action: 'action2', label: 'MSL' }], hint: 'Stick to fly, FIRE to shoot' },
};

/** Enemy archetypes — combined with tints and modifiers this yields a very
 *  large roster without hand-authoring hundreds of near-identical entries. */
const ARCHETYPES = [
  { id: 'grunt', hp: 1, speed: 90, score: 100, fire: 0, size: 16, move: 'straight' },
  { id: 'weaver', hp: 2, speed: 110, score: 150, fire: 2.4, size: 17, move: 'sine' },
  { id: 'diver', hp: 2, speed: 190, score: 200, fire: 0, size: 15, move: 'dive' },
  { id: 'gunner', hp: 3, speed: 60, score: 250, fire: 1.6, size: 20, move: 'hover' },
  { id: 'tank', hp: 8, speed: 45, score: 500, fire: 2.0, size: 26, move: 'straight' },
  { id: 'spinner', hp: 3, speed: 80, score: 300, fire: 1.2, size: 19, move: 'orbit' },
  { id: 'splitter', hp: 4, speed: 70, score: 350, fire: 0, size: 22, move: 'sine', splits: true },
  { id: 'sniper', hp: 2, speed: 50, score: 320, fire: 2.8, size: 18, move: 'hover', aimed: true },
  { id: 'swarmer', hp: 1, speed: 210, score: 80, fire: 0, size: 11, move: 'homing' },
  { id: 'shielder', hp: 6, speed: 55, score: 600, fire: 1.9, size: 24, move: 'hover', shield: true },
];

const TINTS = ['#ff4d6d', '#b4ff39', '#7aa6ff', '#ffb03a', '#c77dff', '#7dfce0', '#ff8a1e', '#ff2fd0'];

const UPGRADES = [
  { id: 'damage', name: 'Damage', max: 5, cost: (l) => 800 * (l + 1) },
  { id: 'rate', name: 'Fire rate', max: 5, cost: (l) => 900 * (l + 1) },
  { id: 'spread', name: 'Extra guns', max: 3, cost: (l) => 1600 * (l + 1) },
  { id: 'shield', name: 'Shields', max: 3, cost: (l) => 1400 * (l + 1) },
  { id: 'missiles', name: 'Missiles', max: 3, cost: (l) => 1200 * (l + 1) },
];

export function create(api) {
  const saved = api.load({ upgrades: {} });
  const up = { damage: 0, rate: 0, spread: 0, shield: 0, missiles: 0, ...saved.upgrades };

  const shipItem = getItem(api.equipped.ship);
  const shipColor = shipItem?.color || '#7aa6ff';

  const stars = makeStars(160, api.W, api.H);
  const endless = api.mode === 'endless';
  const bossRush = api.mode === 'boss';
  const asteroidRun = api.mode === 'asteroid';

  let ship, bullets, enemyBullets, enemies, rocks, pickups, boss;
  let wave, waveTimer, spawnQueue, shotCd, missileCd, invuln, shieldHp, shots, hits, waveShots, waveHits;

  ship = {
    x: api.W / 2, y: api.H - 90, r: 13,
    speed: 330 + up.rate * 8, hp: 3 + up.shield, maxHp: 3 + up.shield,
  };
  bullets = [];
  enemyBullets = [];
  enemies = [];
  rocks = [];
  pickups = [];
  boss = null;
  wave = 0;
  waveTimer = 0;
  spawnQueue = [];
  shotCd = 0;
  missileCd = 0;
  invuln = 1.5;
  shieldHp = up.shield;
  shots = hits = waveShots = waveHits = 0;

  nextWave();

  function nextWave() {
    wave++;
    api.setStat('Wave', wave);
    waveShots = waveHits = 0;

    if (bossRush || (wave % 5 === 0 && !asteroidRun)) {
      spawnBoss();
      return;
    }

    const count = clamp(4 + wave * 2, 4, 26);
    spawnQueue = [];
    for (let i = 0; i < count; i++) {
      const pool = ARCHETYPES.slice(0, clamp(2 + Math.floor(wave / 2), 2, ARCHETYPES.length));
      spawnQueue.push({ arch: pick(pool), delay: i * rand(0.16, 0.42), x: rand(60, api.W - 60) });
    }
    waveTimer = 0;
  }

  function spawnBoss() {
    const tier = Math.floor(wave / 5) + 1;
    boss = {
      x: api.W / 2, y: -90, targetY: 120,
      hp: 120 * tier + wave * 20, maxHp: 120 * tier + wave * 20,
      r: 62, phase: 0, timer: 0, attack: 0, dir: 1, tier,
      color: TINTS[tier % TINTS.length],
    };
    api.sfx('boss');
    api.duck(0.5, 1500);
    api.float('WARNING — CAPITAL SHIP', api.W / 2, api.H * 0.3, api.colors.danger);
  }

  function spawnEnemy(arch, x) {
    enemies.push({
      arch,
      x, y: -30,
      hp: arch.hp + Math.floor(wave / 3),
      maxHp: arch.hp + Math.floor(wave / 3),
      t: rand(TAU),
      fireT: rand(0.5, 2),
      color: TINTS[(ARCHETYPES.indexOf(arch) + Math.floor(wave / 4)) % TINTS.length],
      vx: 0, vy: arch.speed,
      size: arch.size,
      shieldT: 0,
    });
  }

  function spawnRock(big = true) {
    rocks.push({
      x: rand(40, api.W - 40), y: -40,
      vx: rand(-40, 40), vy: rand(60, 150),
      r: big ? rand(22, 38) : rand(10, 18),
      hp: big ? 5 : 2, rot: rand(TAU), vrot: rand(-2, 2),
      points: Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * TAU, d: rand(0.7, 1.25) })),
    });
  }

  function fire() {
    const rate = 0.24 - up.rate * 0.028;
    if (shotCd > 0) return;
    shotCd = rate;
    const damage = 1 + up.damage * 0.6;
    const guns = 1 + up.spread;
    for (let i = 0; i < guns; i++) {
      const spread = guns === 1 ? 0 : (i / (guns - 1) - 0.5) * 0.34;
      bullets.push({
        x: ship.x + spread * 30, y: ship.y - 16,
        vx: Math.sin(spread) * 260, vy: -760,
        r: 4, dmg: damage, kind: 'shot',
      });
    }
    shots += guns;
    waveShots += guns;
    api.sfx('laser');
  }

  function fireMissile() {
    if (up.missiles <= 0 || missileCd > 0) return;
    missileCd = 1.6 - up.missiles * 0.25;
    for (let i = 0; i < up.missiles; i++) {
      bullets.push({
        x: ship.x + (i - (up.missiles - 1) / 2) * 18, y: ship.y,
        vx: rand(-60, 60), vy: -300, r: 5, dmg: 6, kind: 'missile', life: 4, target: null,
      });
    }
    api.sfx('missile');
  }

  function damageShip(amount = 1) {
    if (invuln > 0) return;
    if (shieldHp > 0) {
      shieldHp--;
      invuln = 0.8;
      api.sfx('hit');
      api.shake(1);
      api.particles.burst(ship.x, ship.y, 20, { color: '#7dd3fc', speedMax: 200, glow: true });
      return;
    }
    ship.hp -= amount;
    invuln = 1.6;
    api.tookDamage();
    api.comboBreak();
    api.sfx('hurt');
    api.shake(2);
    api.flash('rgba(255,80,90,.4)');
    api.particles.burst(ship.x, ship.y, 30, { color: ['#ff4d6d', '#ffd166'], speedMax: 260, glow: true });
    if (ship.hp <= 0) endGame();
  }

  function endGame() {
    api.particles.burst(ship.x, ship.y, 70, { color: ['#ff4d6d', '#ffd166', '#fff'], speedMax: 420, life: 1.1, glow: true });
    api.sfx('bigExplosion');
    api.shake(3);
    api.save({ upgrades: up });
    api.gameOver({
      accuracy: { hits, shots },
      extra: { Wave: wave, Accuracy: `${shots ? Math.round((hits / shots) * 100) : 0}%` },
    });
  }

  function killEnemy(e, index) {
    const score = e.arch.score * (1 + api.combo * 0.03);
    api.addScore(score);
    api.comboHit();
    hits++;
    waveHits++;
    api.particles.burst(e.x, e.y, 18, { color: [e.color, '#fff'], speedMax: 260, life: 0.6, glow: true });
    api.sfx('explosion');

    if (e.arch.splits && e.size > 12) {
      for (let i = 0; i < 2; i++) {
        enemies.push({ ...e, size: e.size * 0.6, hp: 1, maxHp: 1, x: e.x + (i ? 18 : -18), vx: (i ? 60 : -60), arch: { ...e.arch, splits: false, score: 60 } });
      }
    }
    if (chance(0.12)) {
      pickups.push({ x: e.x, y: e.y, vy: 90, kind: chance(0.5) ? 'heal' : 'shield' });
    }
    enemies.splice(index, 1);
  }

  return {
    update(dt) {
      // --- ship ---
      const ax = api.input.axis();
      ship.x = clamp(ship.x + ax.x * ship.speed * dt, 20, api.W - 20);
      ship.y = clamp(ship.y + ax.y * ship.speed * dt, 60, api.H - 30);
      const mouse = api.input.mouse;
      if (mouse.inside && mouse.down) {
        ship.x += clamp(mouse.x - ship.x, -ship.speed * dt, ship.speed * dt);
        ship.y += clamp(mouse.y - ship.y, -ship.speed * dt, ship.speed * dt);
      }

      shotCd -= dt;
      missileCd -= dt;
      invuln -= dt;
      if (api.input.down('action') || mouse.down) fire();
      if (api.input.pressed('action2')) fireMissile();

      api.particles.trail(ship.x, ship.y + 14, { color: [shipColor, '#fff'], size: 3, life: 0.3, vy: 120 });

      // --- spawning ---
      waveTimer += dt;
      while (spawnQueue.length && spawnQueue[0].delay <= waveTimer) {
        const s = spawnQueue.shift();
        spawnEnemy(s.arch, s.x);
      }
      if (asteroidRun && chance(dt * (1.2 + wave * 0.1))) spawnRock();
      else if (!asteroidRun && wave > 3 && chance(dt * 0.25)) spawnRock();

      if (!boss && spawnQueue.length === 0 && enemies.length === 0 && (!asteroidRun || rocks.length === 0)) {
        if (waveShots > 0 && waveHits > 0 && waveHits >= waveShots * 0.99) bump('shooterPerfectWave');
        nextWave();
      }

      // --- bullets ---
      for (const b of bullets) {
        if (b.kind === 'missile') {
          b.life -= dt;
          if (!b.target || b.target.dead) {
            b.target = enemies[0] || boss || null;
          }
          if (b.target) {
            const a = Math.atan2(b.target.y - b.y, b.target.x - b.x);
            b.vx += Math.cos(a) * 900 * dt;
            b.vy += Math.sin(a) * 900 * dt;
            const sp = Math.hypot(b.vx, b.vy);
            if (sp > 620) { b.vx = (b.vx / sp) * 620; b.vy = (b.vy / sp) * 620; }
          }
          api.particles.trail(b.x, b.y, { color: ['#ffb03a', '#ff4d3d'], size: 2.6, life: 0.28 });
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      bullets = bullets.filter((b) => b.y > -40 && b.y < api.H + 40 && b.x > -40 && b.x < api.W + 40 && (b.life ?? 1) > 0);

      for (const b of enemyBullets) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      enemyBullets = enemyBullets.filter((b) => b.y > -30 && b.y < api.H + 30 && b.x > -30 && b.x < api.W + 30);

      // --- enemies ---
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        e.t += dt;
        switch (e.arch.move) {
          case 'sine':
            e.x += Math.sin(e.t * 2.2) * 120 * dt;
            e.y += e.arch.speed * dt;
            break;
          case 'dive':
            e.y += e.arch.speed * dt * (1 + e.t * 0.4);
            break;
          case 'hover':
            e.y += e.y < 160 ? e.arch.speed * dt : 0;
            e.x += Math.sin(e.t * 1.4) * 90 * dt;
            break;
          case 'orbit':
            e.x += Math.cos(e.t * 2) * 130 * dt;
            e.y += Math.abs(Math.sin(e.t * 1.5)) * e.arch.speed * dt;
            break;
          case 'homing': {
            const a = Math.atan2(ship.y - e.y, ship.x - e.x);
            e.x += Math.cos(a) * e.arch.speed * dt;
            e.y += Math.sin(a) * e.arch.speed * dt;
            break;
          }
          default:
            e.y += e.arch.speed * dt;
            e.x += e.vx * dt;
        }

        if (e.arch.fire) {
          e.fireT -= dt;
          if (e.fireT <= 0 && e.y > 0 && e.y < api.H * 0.8) {
            e.fireT = e.arch.fire * rand(0.8, 1.3);
            const a = e.arch.aimed ? Math.atan2(ship.y - e.y, ship.x - e.x) : Math.PI / 2;
            enemyBullets.push({ x: e.x, y: e.y + 12, vx: Math.cos(a) * 240, vy: Math.sin(a) * 240, r: 5, color: e.color });
            api.sfx('blip');
          }
        }

        if (e.y > api.H + 40) { enemies.splice(i, 1); api.comboBreak(); continue; }

        // hit by player bullets
        for (let j = bullets.length - 1; j >= 0; j--) {
          const b = bullets[j];
          if (dist(b.x, b.y, e.x, e.y) > e.size + b.r) continue;
          bullets.splice(j, 1);
          if (e.arch.shield && e.shieldT <= 0) {
            e.shieldT = 0.6;
            api.sfx('tick');
            continue;
          }
          e.hp -= b.dmg;
          api.particles.burst(b.x, b.y, 5, { color: '#fff', speedMax: 120, life: 0.25 });
          if (e.hp <= 0) { killEnemy(e, i); break; }
        }
        e.shieldT = Math.max(0, e.shieldT - dt);

        if (enemies[i] && dist(ship.x, ship.y, e.x, e.y) < e.size + ship.r) {
          damageShip();
          enemies.splice(i, 1);
        }
      }

      // --- rocks ---
      for (let i = rocks.length - 1; i >= 0; i--) {
        const r = rocks[i];
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.rot += r.vrot * dt;
        if (r.x < r.r || r.x > api.W - r.r) r.vx *= -1;
        if (r.y > api.H + 60) { rocks.splice(i, 1); continue; }

        for (let j = bullets.length - 1; j >= 0; j--) {
          const b = bullets[j];
          if (dist(b.x, b.y, r.x, r.y) > r.r + b.r) continue;
          bullets.splice(j, 1);
          r.hp -= b.dmg;
          api.particles.burst(b.x, b.y, 6, { color: '#c0c8e8', speedMax: 140, life: 0.3 });
          if (r.hp <= 0) {
            api.addScore(120);
            api.comboHit();
            hits++;
            api.sfx('explosion');
            api.particles.burst(r.x, r.y, 22, { color: ['#c0c8e8', '#fff'], speedMax: 240, life: 0.6 });
            if (r.r > 20) for (let k = 0; k < 2; k++) {
              rocks.push({ ...r, r: r.r * 0.5, hp: 2, vx: rand(-90, 90), vy: rand(60, 160), x: r.x + rand(-10, 10) });
            }
            rocks.splice(i, 1);
            break;
          }
        }
        if (rocks[i] && dist(ship.x, ship.y, r.x, r.y) < r.r + ship.r) {
          damageShip();
          rocks.splice(i, 1);
        }
      }

      // --- boss ---
      if (boss) {
        boss.timer += dt;
        if (boss.y < boss.targetY) boss.y += 90 * dt;
        else {
          boss.x += boss.dir * (70 + boss.tier * 12) * dt;
          if (boss.x < 90 || boss.x > api.W - 90) boss.dir *= -1;
        }

        const hpPct = boss.hp / boss.maxHp;
        boss.phase = hpPct > 0.66 ? 0 : hpPct > 0.33 ? 1 : 2;
        boss.attack -= dt;
        if (boss.attack <= 0 && boss.y >= boss.targetY - 4) {
          boss.attack = [1.5, 1.1, 0.7][boss.phase];
          const patterns = [
            () => { // spread
              for (let i = -3; i <= 3; i++) {
                enemyBullets.push({ x: boss.x, y: boss.y + 40, vx: i * 70, vy: 250, r: 6, color: boss.color });
              }
            },
            () => { // aimed burst
              const a = Math.atan2(ship.y - boss.y, ship.x - boss.x);
              for (let i = -1; i <= 1; i++) {
                enemyBullets.push({ x: boss.x, y: boss.y + 40, vx: Math.cos(a + i * 0.2) * 330, vy: Math.sin(a + i * 0.2) * 330, r: 6, color: '#fff' });
              }
            },
            () => { // ring
              for (let i = 0; i < 14; i++) {
                const a = (i / 14) * TAU + boss.timer;
                enemyBullets.push({ x: boss.x, y: boss.y, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, r: 5, color: boss.color });
              }
            },
            () => { // minion drop
              spawnEnemy(pick(ARCHETYPES.slice(0, 4)), boss.x + rand(-60, 60));
            },
          ];
          pick(patterns.slice(0, boss.phase + 2))();
          api.sfx('laser');
        }

        for (let j = bullets.length - 1; j >= 0; j--) {
          const b = bullets[j];
          if (dist(b.x, b.y, boss.x, boss.y) > boss.r + b.r) continue;
          bullets.splice(j, 1);
          boss.hp -= b.dmg;
          hits++;
          api.particles.burst(b.x, b.y, 5, { color: boss.color, speedMax: 140, life: 0.3 });
          if (boss.hp <= 0) {
            api.addScore(5000 * boss.tier);
            api.sfx('bigExplosion');
            api.shake(3);
            api.flash('#fff');
            for (let k = 0; k < 5; k++) {
              setTimeout(() => api.particles.burst(boss ? boss.x + rand(-50, 50) : api.W / 2, boss ? boss.y + rand(-40, 40) : 100, 40, {
                color: [boss?.color || '#fff', '#ffd166', '#fff'], speedMax: 380, life: 1, glow: true,
              }), k * 110);
            }
            boss = null;
            pickups.push({ x: api.W / 2, y: 140, vy: 70, kind: 'heal' });
            if (bossRush) nextWave();
            break;
          }
        }
        if (boss && dist(ship.x, ship.y, boss.x, boss.y) < boss.r + ship.r) damageShip(2);
      }

      // --- enemy bullets vs ship ---
      for (let i = enemyBullets.length - 1; i >= 0; i--) {
        const b = enemyBullets[i];
        if (dist(b.x, b.y, ship.x, ship.y) < b.r + ship.r * 0.7) {
          enemyBullets.splice(i, 1);
          damageShip();
        }
      }

      // --- pickups ---
      for (let i = pickups.length - 1; i >= 0; i--) {
        const p = pickups[i];
        p.y += p.vy * dt;
        if (dist(p.x, p.y, ship.x, ship.y) < 24) {
          if (p.kind === 'heal') ship.hp = Math.min(ship.maxHp, ship.hp + 1);
          else shieldHp = Math.min(up.shield + 2, shieldHp + 1);
          api.sfx('powerup');
          pickups.splice(i, 1);
          continue;
        }
        if (p.y > api.H + 20) pickups.splice(i, 1);
      }

      api.setStat('HP', '♥'.repeat(Math.max(0, ship.hp)));
      api.setStat('Combo', `${api.combo}×`);
      api.musicIntensity(boss ? 1.35 : clamp(0.75 + wave * 0.04, 0.75, 1.2));
    },

    draw(ctx) {
      ctx.fillStyle = '#03040e';
      ctx.fillRect(0, 0, api.W, api.H);
      starfield(ctx, stars, api.W, api.H, 1 / 60, 1 + Math.min(2, wave * 0.06));

      for (const r of rocks) {
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.rotate(r.rot);
        ctx.fillStyle = '#4a4f66';
        ctx.strokeStyle = '#8a90ad';
        ctx.lineWidth = 2;
        ctx.beginPath();
        r.points.forEach((p, i) => {
          const px = Math.cos(p.a) * r.r * p.d;
          const py = Math.sin(p.a) * r.r * p.d;
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      for (const p of pickups) {
        circle(ctx, p.x, p.y, 11, p.kind === 'heal' ? '#ff4d6d' : '#7dd3fc', { blur: 16 });
        text(ctx, p.kind === 'heal' ? '♥' : '⬡', p.x, p.y, { size: 13, color: '#fff' });
      }

      for (const e of enemies) {
        drawEnemy(ctx, e, api.elapsed);
        if (e.maxHp > 3) bar(ctx, e.x - e.size, e.y - e.size - 8, e.size * 2, 3, e.hp / e.maxHp, e.color);
      }

      if (boss) drawBoss(ctx, boss, api.elapsed, api);

      for (const b of enemyBullets) circle(ctx, b.x, b.y, b.r, b.color || '#ff4d6d', { blur: 12 });
      for (const b of bullets) {
        if (b.kind === 'missile') {
          circle(ctx, b.x, b.y, b.r, '#ffb03a', { blur: 14 });
        } else {
          ctx.fillStyle = '#dff6ff';
          ctx.shadowColor = api.colors.n1;
          ctx.shadowBlur = 12;
          ctx.fillRect(b.x - 2, b.y - 8, 4, 14);
          ctx.shadowBlur = 0;
        }
      }

      // Ship
      if (invuln <= 0 || Math.floor(api.elapsed * 12) % 2 === 0) {
        ctx.save();
        ctx.translate(ship.x, ship.y);
        poly(ctx, [[0, -18], [13, 12], [0, 5], [-13, 12]], shipColor, { blur: 18 });
        poly(ctx, [[0, -10], [5, 6], [-5, 6]], '#ffffff');
        ctx.restore();
      }
      if (shieldHp > 0) {
        ctx.strokeStyle = `rgba(125,211,252,${0.35 + Math.sin(api.elapsed * 5) * 0.15})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ship.x, ship.y, ship.r + 12, 0, TAU);
        ctx.stroke();
      }

      // HUD strip
      text(ctx, `WAVE ${wave}`, 14, 22, { size: 13, align: 'left', color: api.colors.dim });
      const acc = shots ? Math.round((hits / shots) * 100) : 100;
      text(ctx, `ACC ${acc}%`, api.W - 14, 22, { size: 13, align: 'right', color: api.colors.dim });
      if (up.missiles) {
        text(ctx, missileCd > 0 ? 'MISSILES…' : (api.touch ? 'MISSILES — MSL' : 'MISSILES [K]'), api.W / 2, api.H - 14, {
          size: 11, color: missileCd > 0 ? api.colors.dim : api.colors.n3,
        });
      }
    },
  };
}

function drawEnemy(ctx, e, t) {
  ctx.save();
  ctx.translate(e.x, e.y);
  const s = e.size;
  if (e.arch.shield && e.shieldT > 0) {
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, s + 7, 0, TAU);
    ctx.stroke();
  }
  ctx.rotate(e.arch.move === 'orbit' ? t * 2 : 0);
  poly(ctx, [[0, s], [s * 0.9, -s * 0.6], [0, -s * 0.2], [-s * 0.9, -s * 0.6]], e.color, { blur: 10 });
  ctx.fillStyle = '#04030c';
  ctx.beginPath();
  ctx.arc(0, s * 0.1, s * 0.22, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBoss(ctx, boss, t, api) {
  ctx.save();
  ctx.translate(boss.x, boss.y);
  const r = boss.r;
  poly(ctx, [[-r, 0], [-r * 0.6, -r * 0.7], [r * 0.6, -r * 0.7], [r, 0], [r * 0.7, r * 0.55], [-r * 0.7, r * 0.55]], boss.color, { blur: 26 });
  ctx.fillStyle = '#0a0618';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.arc(i * r * 0.32, r * 0.15, r * 0.11, 0, TAU);
    ctx.fill();
  }
  const eye = 0.5 + Math.sin(t * 4) * 0.5;
  circle(ctx, 0, -r * 0.25, r * 0.2, `rgba(255,${80 + eye * 120},${80 + eye * 60},1)`, { blur: 22 });
  ctx.restore();

  bar(ctx, api.W / 2 - 200, 22, 400, 10, boss.hp / boss.maxHp, boss.color);
  text(ctx, `CAPITAL SHIP MK ${boss.tier}`, api.W / 2, 12, { size: 11, color: '#fff' });
}
