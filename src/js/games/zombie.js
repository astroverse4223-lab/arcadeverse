/**
 * Zombie Survival — pixel-art wave defence with four weapons, purchasable
 * upgrades between waves and boss zombies.
 */

import { text, circle, roundRect, bar, glowRect, pixelFigure } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU, dist } from '../core/util.js';

export const config = { width: 940, height: 640, music: 'boss-battle', pixel: true,
  touch: { pad: 'stick', buttons: [{ action: 'action', label: 'FIRE' }, { action: 'restart', label: 'RELOAD' }], hint: 'Stick to move, tap to aim, FIRE to shoot' },
};

const WEAPONS = [
  { id: 'pistol', name: 'Pistol', dmg: 2, rate: 0.28, mag: 12, reload: 1.1, spread: 0.03, pellets: 1, speed: 620, cost: 0 },
  { id: 'smg', name: 'SMG', dmg: 1.4, rate: 0.08, mag: 32, reload: 1.5, spread: 0.11, pellets: 1, speed: 640, cost: 900 },
  { id: 'shotgun', name: 'Shotgun', dmg: 1.6, rate: 0.75, mag: 6, reload: 1.9, spread: 0.26, pellets: 7, speed: 560, cost: 1400 },
  { id: 'rifle', name: 'Rifle', dmg: 7, rate: 0.9, mag: 8, reload: 1.8, spread: 0.01, pellets: 1, speed: 900, cost: 2200, pierce: 3 },
];

const ZOMBIE_KINDS = [
  { id: 'walker', hp: 4, speed: 42, dmg: 1, score: 100, color: '#7a9e5a', size: 14 },
  { id: 'runner', hp: 3, speed: 96, dmg: 1, score: 160, color: '#9ed36a', size: 12 },
  { id: 'brute', hp: 22, speed: 30, dmg: 3, score: 400, color: '#5a7a3a', size: 22 },
  { id: 'spitter', hp: 6, speed: 46, dmg: 2, score: 300, color: '#c7ff6a', size: 14, ranged: true },
  { id: 'crawler', hp: 2, speed: 120, dmg: 1, score: 140, color: '#8a6a4a', size: 10 },
];

export function create(api) {
  const horde = api.mode === 'horde';
  const halloween = api.mode === 'halloween';
  const saved = api.load({ owned: ['pistol'] });

  let player, zombies, bullets, spits, pickups, wave, waveTimer, spawnQueue;
  let cash, owned, weaponIndex, ammo, reloading, fireCd, ended, boss, intermission, upgrades;

  player = { x: api.W / 2, y: api.H / 2, r: 12, hp: 10, maxHp: 10, speed: 190, frame: 0, face: 1, invuln: 0 };
  zombies = [];
  bullets = [];
  spits = [];
  pickups = [];
  wave = 0;
  waveTimer = 0;
  spawnQueue = [];
  cash = 0;
  owned = new Set(saved.owned || ['pistol']);
  weaponIndex = 0;
  ammo = WEAPONS[0].mag;
  reloading = 0;
  fireCd = 0;
  ended = false;
  boss = null;
  intermission = 3;
  upgrades = { damage: 0, health: 0, speed: 0 };

  api.setStat('Wave', 0);
  api.setStat('HP', `${player.hp}/${player.maxHp}`);

  const weapon = () => WEAPONS[weaponIndex];

  function startWave() {
    wave++;
    api.setStat('Wave', wave);
    const count = Math.round((5 + wave * 2.4) * (horde ? 2 : 1));
    spawnQueue = [];
    for (let i = 0; i < count; i++) {
      const pool = ZOMBIE_KINDS.slice(0, clamp(1 + Math.floor(wave / 2), 1, ZOMBIE_KINDS.length));
      spawnQueue.push({ kind: pick(pool), delay: i * rand(0.15, 0.5) });
    }
    waveTimer = 0;
    if (wave % 5 === 0) spawnBoss();
    api.sfx('boss');
  }

  function spawnBoss() {
    const tier = Math.floor(wave / 5);
    boss = {
      x: api.W / 2, y: -40, r: 34,
      hp: 120 * tier + wave * 20, maxHp: 120 * tier + wave * 20,
      speed: 46 + tier * 4, dmg: 4, slam: 3, tier,
    };
    api.float(`BOSS ZOMBIE — TIER ${tier}`, api.W / 2, api.H * 0.3, api.colors.danger);
  }

  function edgeSpawn() {
    const side = randInt(4);
    if (side === 0) return { x: rand(api.W), y: -25 };
    if (side === 1) return { x: rand(api.W), y: api.H + 25 };
    if (side === 2) return { x: -25, y: rand(api.H) };
    return { x: api.W + 25, y: rand(api.H) };
  }

  function spawnZombie(kind) {
    const spot = edgeSpawn();
    zombies.push({
      ...kind,
      x: spot.x, y: spot.y,
      hp: kind.hp + wave * 1.4,
      maxHp: kind.hp + wave * 1.4,
      speed: kind.speed + wave * 1.6,
      frame: rand(TAU),
      fireT: rand(1, 3),
      hurt: 0,
    });
  }

  function fire() {
    const w = weapon();
    if (reloading > 0 || fireCd > 0) return;
    if (ammo <= 0) { reload(); return; }
    fireCd = w.rate;
    ammo--;

    const mouse = api.input.mouse;
    const base = Math.atan2(mouse.y - player.y, mouse.x - player.x);
    for (let i = 0; i < w.pellets; i++) {
      const a = base + rand(-w.spread, w.spread);
      bullets.push({
        x: player.x + Math.cos(a) * 14,
        y: player.y + Math.sin(a) * 14,
        vx: Math.cos(a) * w.speed,
        vy: Math.sin(a) * w.speed,
        dmg: w.dmg + upgrades.damage * 1.2,
        pierce: w.pierce || 0,
        life: 1.2,
      });
    }
    player.face = Math.cos(base) >= 0 ? 1 : -1;
    api.sfx(w.id === 'shotgun' ? 'explosion' : 'laser');
    api.shake(w.id === 'rifle' ? 1 : 0.4);
    api.setStat('Ammo', `${ammo}/${w.mag}`);
  }

  function reload() {
    if (reloading > 0 || ammo === weapon().mag) return;
    reloading = weapon().reload;
    api.sfx('tick');
  }

  function damagePlayer(amount) {
    if (player.invuln > 0) return;
    player.hp -= amount;
    player.invuln = 0.6;
    api.tookDamage();
    api.comboBreak();
    api.sfx('hurt');
    api.shake(2);
    api.flash('rgba(255,60,60,.28)');
    api.setStat('HP', `${Math.max(0, Math.round(player.hp))}/${player.maxHp}`);
    if (player.hp <= 0 && !ended) {
      ended = true;
      api.save({ owned: [...owned] });
      api.gameOver({ score: wave, extra: { Wave: wave, Cash: cash } });
    }
  }

  function killZombie(index) {
    const z = zombies[index];
    api.addScore(z.score);
    api.comboHit();
    cash += Math.round(z.score / 3);
    api.particles.burst(z.x, z.y, 16, { color: [z.color, '#8b2020'], speedMax: 220, life: 0.6, gravity: 200 });
    api.sfx('splat');
    if (chance(0.12)) pickups.push({ x: z.x, y: z.y, kind: chance(0.5) ? 'health' : 'ammo', t: 0 });
    zombies.splice(index, 1);
  }

  function buy(id) {
    const w = WEAPONS.find((x) => x.id === id);
    if (!w || owned.has(id) || cash < w.cost) { api.sfx('error'); return; }
    cash -= w.cost;
    owned.add(id);
    api.sfx('unlock');
    api.float(`${w.name} unlocked`, api.W / 2, api.H * 0.3, api.colors.n3);
  }

  return {
    update(dt) {
      if (ended) return;

      if (intermission > 0) {
        intermission -= dt;
        api.setStat('Next wave', Math.ceil(intermission));
        if (intermission <= 0) startWave();
      }

      // Player
      const ax = api.input.axis();
      const speed = player.speed + upgrades.speed * 20;
      player.x = clamp(player.x + ax.x * speed * dt, player.r, api.W - player.r);
      player.y = clamp(player.y + ax.y * speed * dt, player.r, api.H - player.r);
      if (ax.x) player.face = Math.sign(ax.x);
      if (ax.len > 0.1) player.frame += dt * 10;
      player.invuln = Math.max(0, player.invuln - dt);

      fireCd -= dt;
      if (reloading > 0) {
        reloading -= dt;
        if (reloading <= 0) {
          ammo = weapon().mag;
          api.setStat('Ammo', `${ammo}/${weapon().mag}`);
          api.sfx('confirm');
        }
      }
      if (api.input.mouse.down || api.input.down('action')) fire();
      if (api.input.pressed('restart')) reload();
      for (let i = 0; i < WEAPONS.length; i++) {
        if (api.input.keyPressed(`Digit${i + 1}`)) {
          if (owned.has(WEAPONS[i].id)) {
            weaponIndex = i;
            ammo = WEAPONS[i].mag;
            reloading = 0;
            api.sfx('toggle');
            api.setStat('Ammo', `${ammo}/${WEAPONS[i].mag}`);
          } else buy(WEAPONS[i].id);
        }
      }

      // Spawns
      waveTimer += dt;
      while (spawnQueue.length && spawnQueue[0].delay <= waveTimer) {
        spawnZombie(spawnQueue.shift().kind);
      }

      // Bullets
      for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.life -= dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.life <= 0 || b.x < -20 || b.x > api.W + 20 || b.y < -20 || b.y > api.H + 20) {
          bullets.splice(i, 1);
          continue;
        }
        let consumed = false;
        for (let j = zombies.length - 1; j >= 0; j--) {
          const z = zombies[j];
          if (dist(b.x, b.y, z.x, z.y) > z.size) continue;
          z.hp -= b.dmg;
          z.hurt = 0.12;
          api.particles.burst(b.x, b.y, 4, { color: '#c02020', speedMax: 120, life: 0.3 });
          if (z.hp <= 0) killZombie(j);
          if (b.pierce > 0) b.pierce--; else consumed = true;
          break;
        }
        if (!consumed && boss && dist(b.x, b.y, boss.x, boss.y) < boss.r) {
          boss.hp -= b.dmg;
          api.particles.burst(b.x, b.y, 5, { color: '#c02020', speedMax: 140, life: 0.3 });
          if (b.pierce > 0) b.pierce--; else consumed = true;
          if (boss.hp <= 0) {
            bump('zombieBoss');
            api.addScore(6000);
            cash += 1500;
            api.sfx('bigExplosion');
            api.shake(3);
            api.particles.burst(boss.x, boss.y, 70, { color: ['#9ed36a', '#8b2020', '#fff'], speedMax: 400, life: 1, glow: true });
            boss = null;
          }
        }
        if (consumed) bullets.splice(i, 1);
      }

      // Zombies
      for (let i = zombies.length - 1; i >= 0; i--) {
        const z = zombies[i];
        const a = Math.atan2(player.y - z.y, player.x - z.x);
        z.x += Math.cos(a) * z.speed * dt;
        z.y += Math.sin(a) * z.speed * dt;
        z.frame += dt * 6;
        z.hurt = Math.max(0, z.hurt - dt);

        if (z.ranged) {
          z.fireT -= dt;
          if (z.fireT <= 0 && dist(z.x, z.y, player.x, player.y) < 320) {
            z.fireT = 2.6;
            spits.push({ x: z.x, y: z.y, vx: Math.cos(a) * 210, vy: Math.sin(a) * 210, life: 3, dmg: z.dmg });
            api.sfx('splat');
          }
        }

        if (dist(z.x, z.y, player.x, player.y) < z.size + player.r) {
          damagePlayer(z.dmg);
          // Knock the zombie back so it cannot chain-hit instantly.
          z.x -= Math.cos(a) * 26;
          z.y -= Math.sin(a) * 26;
        }
      }

      for (let i = spits.length - 1; i >= 0; i--) {
        const s = spits[i];
        s.life -= dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (dist(s.x, s.y, player.x, player.y) < player.r + 5) { damagePlayer(s.dmg); spits.splice(i, 1); continue; }
        if (s.life <= 0) spits.splice(i, 1);
      }

      if (boss) {
        const a = Math.atan2(player.y - boss.y, player.x - boss.x);
        boss.x += Math.cos(a) * boss.speed * dt;
        boss.y += Math.sin(a) * boss.speed * dt;
        boss.slam -= dt;
        if (boss.slam <= 0) {
          boss.slam = 4;
          api.shake(2.5);
          api.sfx('explosion');
          for (let i = 0; i < 12; i++) {
            const ang = (i / 12) * TAU;
            spits.push({ x: boss.x, y: boss.y, vx: Math.cos(ang) * 200, vy: Math.sin(ang) * 200, life: 2.2, dmg: 2 });
          }
        }
        if (dist(boss.x, boss.y, player.x, player.y) < boss.r + player.r) damagePlayer(boss.dmg);
      }

      for (let i = pickups.length - 1; i >= 0; i--) {
        const p = pickups[i];
        p.t += dt;
        if (dist(p.x, p.y, player.x, player.y) < 22) {
          api.sfx('powerup');
          if (p.kind === 'health') { player.hp = Math.min(player.maxHp, player.hp + 3); api.setStat('HP', `${Math.round(player.hp)}/${player.maxHp}`); }
          else { ammo = weapon().mag; api.setStat('Ammo', `${ammo}/${weapon().mag}`); }
          pickups.splice(i, 1);
        }
      }

      if (spawnQueue.length === 0 && zombies.length === 0 && !boss && intermission <= 0) {
        intermission = 6;
        cash += 200 + wave * 50;
        player.maxHp += 1;
        player.hp = player.maxHp;
        api.float(`Wave ${wave} cleared — +${200 + wave * 50} cash`, api.W / 2, api.H * 0.3, api.colors.n3);
        api.sfx('win');
      }

      api.setStat('Cash', `$${cash}`);
      api.musicIntensity(boss ? 1.4 : clamp(0.8 + wave * 0.04, 0.8, 1.3));
    },

    draw(ctx) {
      ctx.fillStyle = halloween ? '#150a1a' : '#12160c';
      ctx.fillRect(0, 0, api.W, api.H);
      ctx.fillStyle = 'rgba(0,0,0,.18)';
      for (let i = 0; i < 200; i++) {
        ctx.fillRect((i * 137) % api.W, (i * 211) % api.H, 3, 3);
      }

      for (const p of pickups) {
        const bob = Math.sin(p.t * 5) * 3;
        text(ctx, p.kind === 'health' ? '💊' : '📦', p.x, p.y + bob, { size: 20 });
      }

      for (const z of zombies) {
        const wob = Math.sin(z.frame) * 2;
        ctx.save();
        ctx.translate(z.x, z.y + wob);
        ctx.fillStyle = z.hurt > 0 ? '#ffffff' : z.color;
        ctx.fillRect(-z.size / 2, -z.size, z.size, z.size * 1.6);
        ctx.fillStyle = z.hurt > 0 ? '#fff' : '#4a2020';
        ctx.fillRect(-z.size / 2 + 2, -z.size + 3, 3, 3);
        ctx.fillRect(z.size / 2 - 5, -z.size + 3, 3, 3);
        ctx.restore();
        if (z.maxHp > 8) bar(ctx, z.x - z.size, z.y - z.size - 8, z.size * 2, 3, z.hp / z.maxHp, z.color);
      }

      if (boss) {
        ctx.save();
        ctx.translate(boss.x, boss.y);
        ctx.fillStyle = '#4a6a2a';
        ctx.fillRect(-boss.r, -boss.r, boss.r * 2, boss.r * 2.2);
        ctx.fillStyle = '#ff3030';
        ctx.fillRect(-boss.r + 8, -boss.r + 10, 8, 8);
        ctx.fillRect(boss.r - 16, -boss.r + 10, 8, 8);
        ctx.restore();
        bar(ctx, api.W / 2 - 180, 20, 360, 9, boss.hp / boss.maxHp, api.colors.danger);
        text(ctx, `BOSS ZOMBIE T${boss.tier}`, api.W / 2, 10, { size: 10, color: '#fff' });
      }

      for (const s of spits) circle(ctx, s.x, s.y, 5, '#c7ff6a', { blur: 10 });
      for (const b of bullets) {
        ctx.fillStyle = '#ffe066';
        ctx.fillRect(b.x - 2, b.y - 2, 4, 4);
      }

      if (player.invuln <= 0 || Math.floor(api.elapsed * 14) % 2 === 0) {
        pixelFigure(ctx, player.x, player.y, 26, api.colors.n1, Math.floor(player.frame));
      }
      const mouse = api.input.mouse;
      const aim = Math.atan2(mouse.y - player.y, mouse.x - player.x);
      ctx.strokeStyle = 'rgba(255,255,255,.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(player.x, player.y);
      ctx.lineTo(player.x + Math.cos(aim) * 26, player.y + Math.sin(aim) * 26);
      ctx.stroke();
      // Crosshair
      ctx.strokeStyle = api.colors.danger;
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, 9, 0, TAU);
      ctx.moveTo(mouse.x - 14, mouse.y);
      ctx.lineTo(mouse.x - 4, mouse.y);
      ctx.moveTo(mouse.x + 4, mouse.y);
      ctx.lineTo(mouse.x + 14, mouse.y);
      ctx.stroke();

      // HUD
      bar(ctx, 16, api.H - 26, 200, 9, player.hp / player.maxHp, player.hp / player.maxHp > 0.3 ? api.colors.ok : api.colors.danger);
      text(ctx, `${Math.max(0, Math.round(player.hp))} HP`, 16, api.H - 38, { size: 11, align: 'left', color: api.colors.dim });
      text(ctx, reloading > 0 ? 'RELOADING…' : `${weapon().name}  ${ammo}/${weapon().mag}`, api.W - 16, api.H - 26, {
        size: 14, align: 'right', color: reloading > 0 ? api.colors.danger : api.colors.text,
      });

      let wx = 16;
      for (let i = 0; i < WEAPONS.length; i++) {
        const w = WEAPONS[i];
        const has = owned.has(w.id);
        text(ctx, `${i + 1} ${w.name}${has ? '' : ` $${w.cost}`}`, wx, 22, {
          size: 11, align: 'left', color: i === weaponIndex ? api.colors.n3 : has ? api.colors.text : api.colors.dim,
        });
        wx += 120;
      }

      if (intermission > 0) {
        text(ctx, `NEXT WAVE IN ${Math.ceil(intermission)}`, api.W / 2, api.H / 2, { size: 26, color: api.colors.n3, blur: 16 });
        text(ctx, 'Press 1-4 to buy or switch weapons  ·  R reloads', api.W / 2, api.H / 2 + 30, { size: 12, color: api.colors.dim });
      }
    },
  };
}
