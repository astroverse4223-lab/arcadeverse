/** Tank Battle — top-down armour combat on randomly generated battlefields. */

import { text, circle, roundRect, glowRect, bar, line } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU, dist, rectsOverlap } from '../core/util.js';

export const config = { width: 940, height: 640, music: 'boss-battle',
  touch: { pad: 'stick', buttons: [{ action: 'action', label: 'FIRE' }, { action: 'action2', label: 'BUY' }], hint: 'Stick to drive, tap to aim, FIRE to shoot' },
};

const ENEMY_KINDS = [
  { id: 'light', hp: 2, speed: 95, fire: 1.8, color: '#a8d94a', score: 200, shell: 260 },
  { id: 'medium', hp: 4, speed: 70, fire: 1.4, color: '#ffb03a', score: 350, shell: 300 },
  { id: 'heavy', hp: 8, speed: 45, fire: 2.2, color: '#ff5b6e', score: 600, shell: 340 },
  { id: 'scout', hp: 2, speed: 150, fire: 2.4, color: '#4dd2ff', score: 300, shell: 280 },
  { id: 'artillery', hp: 5, speed: 35, fire: 3.0, color: '#c77dff', score: 700, shell: 380, splash: true },
];

const UPGRADES = [
  { id: 'armor', name: 'Armour', cost: 400 },
  { id: 'damage', name: 'Damage', cost: 500 },
  { id: 'reload', name: 'Reload', cost: 450 },
  { id: 'speed', name: 'Engine', cost: 350 },
];

export function create(api) {
  const campaign = api.mode === 'upgrade';
  const duel = api.mode === 'duel';
  const saved = api.load({ upgrades: {} });
  const up = { armor: 0, damage: 0, reload: 0, speed: 0, ...saved.upgrades };

  let walls, player, enemies, shells, pickups, wave, spawnTimer, scrap, ended;

  walls = [];
  shells = [];
  pickups = [];
  enemies = [];
  wave = 0;
  scrap = 0;
  ended = false;

  buildMap();
  player = {
    x: api.W / 2, y: api.H - 90, a: -Math.PI / 2, turret: -Math.PI / 2,
    hp: 6 + up.armor * 2, maxHp: 6 + up.armor * 2, r: 17,
    reload: 0, speed: 150 + up.speed * 25,
  };
  nextWave();

  function buildMap() {
    walls = [];
    const count = randInt(8, 16);
    for (let i = 0; i < count; i++) {
      const w = rand(50, 160);
      const h = rand(28, 120);
      const x = rand(60, api.W - w - 60);
      const y = rand(60, api.H - h - 60);
      // Keep the player's corner clear.
      if (y > api.H - 180 && x < api.W / 2 + 120 && x + w > api.W / 2 - 120) continue;
      walls.push({ x, y, w, h, hp: chance(0.35) ? 3 : Infinity });
    }
  }

  function nextWave() {
    wave++;
    api.setStat('Wave', wave);
    const count = duel ? 1 : clamp(2 + Math.floor(wave * 0.8), 2, 9);
    for (let i = 0; i < count; i++) {
      const pool = duel
        ? [ENEMY_KINDS[Math.min(ENEMY_KINDS.length - 1, Math.floor(wave / 2))]]
        : ENEMY_KINDS.slice(0, clamp(1 + Math.floor(wave / 2), 1, ENEMY_KINDS.length));
      spawnEnemy(pick(pool));
    }
    api.sfx('boss');
  }

  function spawnEnemy(kind) {
    let x;
    let y;
    let guard = 0;
    do {
      x = rand(60, api.W - 60);
      y = rand(60, api.H * 0.5);
      guard++;
    } while (guard < 40 && walls.some((w) => rectsOverlap({ x: x - 20, y: y - 20, w: 40, h: 40 }, w)));

    enemies.push({
      ...kind,
      x, y, a: rand(TAU), turret: rand(TAU),
      hp: kind.hp + Math.floor(wave / 3),
      maxHp: kind.hp + Math.floor(wave / 3),
      r: kind.id === 'heavy' ? 21 : 16,
      fireT: rand(1, 3),
      wander: rand(TAU),
      wanderT: 0,
    });
  }

  function blocked(x, y, r) {
    if (x < r || y < r || x > api.W - r || y > api.H - r) return true;
    return walls.some((w) => x + r > w.x && x - r < w.x + w.w && y + r > w.y && y - r < w.y + w.h);
  }

  function lineOfSight(a, b) {
    const steps = Math.ceil(dist(a.x, a.y, b.x, b.y) / 14);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      if (walls.some((w) => x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h)) return false;
    }
    return true;
  }

  function fire(from, angle, speed, damage, owner, splash = false) {
    shells.push({
      x: from.x + Math.cos(angle) * (from.r + 6),
      y: from.y + Math.sin(angle) * (from.r + 6),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      damage, owner, splash, life: 3, bounces: owner === 'player' ? 1 : 0,
    });
    api.sfx('missile');
  }

  function explode(x, y, radius, damage, owner) {
    api.particles.burst(x, y, 24, { color: ['#ffb03a', '#ff4d3d', '#fff'], speedMax: 260, life: 0.6, glow: true });
    api.sfx('explosion');
    if (owner === 'player') {
      let killed = 0;
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        if (dist(e.x, e.y, x, y) > radius) continue;
        e.hp -= damage;
        if (e.hp <= 0) { killEnemy(i); killed++; }
      }
      if (killed >= 2) bump('tankDouble');
    } else if (dist(player.x, player.y, x, y) < radius) {
      damagePlayer(damage);
    }
    for (const w of walls) {
      if (w.hp === Infinity) continue;
      if (dist(w.x + w.w / 2, w.y + w.h / 2, x, y) < radius + 20) w.hp -= damage;
    }
    walls = walls.filter((w) => w.hp > 0);
  }

  function killEnemy(index) {
    const e = enemies[index];
    api.addScore(e.score);
    api.comboHit();
    scrap += Math.round(e.score / 4);
    api.particles.burst(e.x, e.y, 30, { color: [e.color, '#ffd166', '#fff'], speedMax: 300, life: 0.8, glow: true });
    api.sfx('bigExplosion');
    api.shake(1.5);
    if (chance(0.25)) pickups.push({ x: e.x, y: e.y, kind: chance(0.6) ? 'repair' : 'ammo', t: 0 });
    enemies.splice(index, 1);
  }

  function damagePlayer(amount) {
    player.hp -= amount;
    api.tookDamage();
    api.comboBreak();
    api.sfx('hurt');
    api.shake(2);
    api.flash('rgba(255,80,90,.3)');
    api.setStat('HP', `${Math.max(0, player.hp)}/${player.maxHp}`);
    if (player.hp <= 0 && !ended) {
      ended = true;
      api.save({ upgrades: up });
      api.gameOver({ score: wave, extra: { Wave: wave, Scrap: scrap } });
    }
  }

  function buyUpgrade() {
    const affordable = UPGRADES.filter((u) => scrap >= u.cost * (up[u.id] + 1));
    if (!affordable.length) { api.sfx('error'); return; }
    const u = affordable[0];
    scrap -= u.cost * (up[u.id] + 1);
    up[u.id]++;
    if (u.id === 'armor') { player.maxHp += 2; player.hp += 2; }
    if (u.id === 'speed') player.speed += 25;
    api.sfx('unlock');
    api.float(`${u.name} ${up[u.id]}`, api.W / 2, api.H * 0.3, api.colors.n3);
  }

  return {
    update(dt) {
      if (ended) return;

      // Movement — tank-style, WASD drives in screen space.
      const ax = (api.input.down('right') ? 1 : 0) - (api.input.down('left') ? 1 : 0);
      const ay = (api.input.down('down') ? 1 : 0) - (api.input.down('up') ? 1 : 0);
      if (ax || ay) {
        const len = Math.hypot(ax, ay);
        const nx = player.x + (ax / len) * player.speed * dt;
        const ny = player.y + (ay / len) * player.speed * dt;
        if (!blocked(nx, player.y, player.r)) player.x = nx;
        if (!blocked(player.x, ny, player.r)) player.y = ny;
        player.a = Math.atan2(ay, ax);
        api.particles.trail(player.x - Math.cos(player.a) * 14, player.y - Math.sin(player.a) * 14, {
          color: '#6a5a3a', size: 2.4, life: 0.5,
        });
      }

      const mouse = api.input.mouse;
      player.turret = Math.atan2(mouse.y - player.y, mouse.x - player.x);
      player.reload -= dt;
      if ((mouse.down || api.input.down('action')) && player.reload <= 0) {
        player.reload = Math.max(0.25, 0.85 - up.reload * 0.12);
        fire(player, player.turret, 480, 2 + up.damage, 'player');
      }

      // Enemies
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        const sees = lineOfSight(e, player);
        e.wanderT -= dt;
        if (e.wanderT <= 0) { e.wanderT = rand(0.8, 2.2); e.wander = rand(TAU); }

        const targetA = sees ? Math.atan2(player.y - e.y, player.x - e.x) : e.wander;
        const d = dist(e.x, e.y, player.x, player.y);
        const approach = sees && d > 200 ? 1 : sees && d < 130 ? -0.6 : 0.25;
        const nx = e.x + Math.cos(targetA) * e.speed * approach * dt;
        const ny = e.y + Math.sin(targetA) * e.speed * approach * dt;
        if (!blocked(nx, e.y, e.r)) e.x = nx; else e.wander = rand(TAU);
        if (!blocked(e.x, ny, e.r)) e.y = ny; else e.wander = rand(TAU);
        e.a = targetA;
        e.turret += Math.atan2(Math.sin(Math.atan2(player.y - e.y, player.x - e.x) - e.turret), Math.cos(Math.atan2(player.y - e.y, player.x - e.x) - e.turret)) * 4 * dt;

        e.fireT -= dt;
        if (e.fireT <= 0 && sees) {
          e.fireT = e.fire * rand(0.8, 1.3) * (1 + api.assist * 0.25);
          fire(e, e.turret, e.shell, 1, 'enemy', e.splash);
        }
      }

      // Shells
      for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i];
        s.life -= dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        api.particles.trail(s.x, s.y, { color: s.owner === 'player' ? api.colors.n1 : '#ff8a3a', size: 2, life: 0.2 });

        let removed = false;
        if (s.x < 4 || s.x > api.W - 4) { if (s.bounces-- > 0) s.vx *= -1; else removed = true; }
        if (s.y < 4 || s.y > api.H - 4) { if (s.bounces-- > 0) s.vy *= -1; else removed = true; }

        for (const w of walls) {
          if (s.x > w.x && s.x < w.x + w.w && s.y > w.y && s.y < w.y + w.h) {
            if (w.hp !== Infinity) w.hp -= s.damage;
            if (s.bounces-- > 0) {
              // Reflect off the nearest face.
              const overlapX = Math.min(Math.abs(s.x - w.x), Math.abs(s.x - (w.x + w.w)));
              const overlapY = Math.min(Math.abs(s.y - w.y), Math.abs(s.y - (w.y + w.h)));
              if (overlapX < overlapY) s.vx *= -1; else s.vy *= -1;
            } else removed = true;
            break;
          }
        }
        walls = walls.filter((w) => w.hp > 0);

        if (!removed && s.owner === 'player') {
          for (let j = enemies.length - 1; j >= 0; j--) {
            if (dist(s.x, s.y, enemies[j].x, enemies[j].y) > enemies[j].r) continue;
            enemies[j].hp -= s.damage;
            api.particles.burst(s.x, s.y, 8, { color: '#fff', speedMax: 160, life: 0.3 });
            if (enemies[j].hp <= 0) killEnemy(j);
            removed = true;
            break;
          }
        } else if (!removed && dist(s.x, s.y, player.x, player.y) < player.r) {
          damagePlayer(s.damage);
          removed = true;
        }

        if (removed || s.life <= 0) {
          if (s.splash) explode(s.x, s.y, 70, s.damage, s.owner);
          shells.splice(i, 1);
        }
      }

      // Pickups
      for (let i = pickups.length - 1; i >= 0; i--) {
        const p = pickups[i];
        p.t += dt;
        if (dist(p.x, p.y, player.x, player.y) < 26) {
          api.sfx('powerup');
          if (p.kind === 'repair') { player.hp = Math.min(player.maxHp, player.hp + 3); api.setStat('HP', `${player.hp}/${player.maxHp}`); }
          else player.reload = -1;
          pickups.splice(i, 1);
        }
      }

      if (enemies.length === 0) {
        if (walls.length < 6) buildMap();
        nextWave();
      }

      if (campaign) {
        api.setStat('Scrap', scrap);
        if (api.input.pressed('action2')) buyUpgrade();
      }
      api.setStat('HP', `${Math.max(0, player.hp)}/${player.maxHp}`);
      api.musicIntensity(clamp(0.8 + wave * 0.04, 0.8, 1.3));
    },

    draw(ctx) {
      ctx.fillStyle = '#1a2410';
      ctx.fillRect(0, 0, api.W, api.H);
      ctx.strokeStyle = 'rgba(255,255,255,.04)';
      ctx.lineWidth = 1;
      for (let x = 0; x < api.W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, api.H); ctx.stroke(); }
      for (let y = 0; y < api.H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(api.W, y); ctx.stroke(); }

      for (const w of walls) {
        const destructible = w.hp !== Infinity;
        ctx.fillStyle = destructible ? '#6b5334' : '#3a4048';
        roundRect(ctx, w.x, w.y, w.w, w.h, 3);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.4)';
        ctx.lineWidth = 2;
        ctx.stroke();
        if (destructible) {
          ctx.fillStyle = 'rgba(0,0,0,.3)';
          for (let bx = w.x + 4; bx < w.x + w.w - 6; bx += 14) {
            for (let by = w.y + 4; by < w.y + w.h - 6; by += 10) ctx.fillRect(bx, by, 10, 6);
          }
        }
      }

      for (const p of pickups) {
        const bob = Math.sin(p.t * 5) * 3;
        text(ctx, p.kind === 'repair' ? '🔧' : '🎯', p.x, p.y + bob, { size: 22 });
      }

      for (const e of enemies) {
        drawTank(ctx, e.x, e.y, e.a, e.turret, e.r, e.color);
        bar(ctx, e.x - e.r, e.y - e.r - 10, e.r * 2, 4, e.hp / e.maxHp, e.color);
      }

      drawTank(ctx, player.x, player.y, player.a, player.turret, player.r, api.colors.n1);
      // Aim line
      const mouse = api.input.mouse;
      ctx.save();
      ctx.globalAlpha = 0.22;
      line(ctx, player.x, player.y, mouse.x, mouse.y, api.colors.n1, 1);
      ctx.restore();

      for (const s of shells) {
        circle(ctx, s.x, s.y, s.splash ? 5 : 4, s.owner === 'player' ? '#fff' : '#ff8a3a', { blur: 12 });
      }

      bar(ctx, 16, api.H - 24, 180, 8, player.hp / player.maxHp, player.hp / player.maxHp > 0.35 ? api.colors.ok : api.colors.danger);
      text(ctx, 'HULL', 16, api.H - 34, { size: 10, align: 'left', color: api.colors.dim });
      if (campaign) {
        text(ctx, `SCRAP ${scrap}  ·  ${api.touch ? 'BUY' : '[K]'} buy upgrade`, api.W - 16, api.H - 24, { size: 12, align: 'right', color: api.colors.gold });
        text(ctx, UPGRADES.map((u) => `${u.name} ${up[u.id]}`).join('   '), api.W - 16, api.H - 42, {
          size: 10, align: 'right', color: api.colors.dim,
        });
      }
    },
  };
}

function drawTank(ctx, x, y, bodyA, turretA, r, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bodyA);
  // Tracks
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.fillRect(-r, -r - 2, r * 2, 6);
  ctx.fillRect(-r, r - 4, r * 2, 6);
  // Hull
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  roundRect(ctx, -r * 0.9, -r * 0.75, r * 1.8, r * 1.5, 4);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turretA);
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.fillRect(0, -3, r * 1.5, 6);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.55, 0, TAU);
  ctx.fill();
  ctx.restore();
}
