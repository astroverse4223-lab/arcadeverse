/**
 * Sky Hopper — infinite vertical climbing with rotating biomes, powerups and
 * sky bosses every 2000 m.
 */

import { text, circle, roundRect, glowRect, vGradient, bar } from '../engine/draw.js';
import { clamp, rand, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 620, height: 720, music: 'space-drift',
  touch: { pad: 'dpad-h', buttons: [{ action: 'action', label: 'SHOOT' }], hint: 'Left and right to steer' },
};

const BIOMES = [
  { name: 'Meadow', sky: ['#1e3a5f', '#7fb2d9'], plat: '#7dff9e', hazard: '#ff5b6e' },
  { name: 'Canyon', sky: ['#3d1a10', '#c46a3a'], plat: '#ffb03a', hazard: '#ff4d3d' },
  { name: 'Frost', sky: ['#0e2a3a', '#a8d8ff'], plat: '#a8e8ff', hazard: '#6fa8d9' },
  { name: 'Neon City', sky: ['#0b0620', '#4a1b6e'], plat: '#ff2fd0', hazard: '#b4ff39' },
  { name: 'Void', sky: ['#02030a', '#1a1040'], plat: '#c77dff', hazard: '#ff4d6d' },
];

export function create(api) {
  const worlds = api.mode !== 'classic';
  const bossMode = api.mode === 'boss';

  const GRAV = 1500;
  const JUMP = -740;

  let player, platforms, items, bullets, height, maxHeight, biome, camera;
  let boss, bossTimer, dead, springAnim;

  player = { x: api.W / 2, y: api.H - 150, vx: 0, vy: 0, w: 26, h: 30, face: 1, shootCd: 0 };
  platforms = [];
  items = [];
  bullets = [];
  height = 0;
  maxHeight = 0;
  camera = 0;
  boss = null;
  bossTimer = 0;
  dead = false;
  biome = BIOMES[0];

  // Starting ground plus an initial ladder.
  platforms.push({ x: api.W / 2 - 60, y: api.H - 60, w: 120, h: 14, kind: 'solid' });
  for (let i = 0; i < 14; i++) addPlatform(api.H - 140 - i * 70);

  function addPlatform(y) {
    const difficulty = clamp(maxHeight / 6000, 0, 1);
    const w = rand(64, 104) - difficulty * 22;
    const x = rand(10, api.W - w - 10);
    const roll = Math.random();
    let kind = 'solid';
    if (roll > 0.92) kind = 'break';
    else if (roll > 0.82) kind = 'move';
    else if (roll > 0.76) kind = 'spring';
    else if (roll > 0.70 && difficulty > 0.25) kind = 'spike';
    platforms.push({
      x, y, w, h: 14, kind,
      vx: kind === 'move' ? rand(50, 110) * (chance(0.5) ? 1 : -1) : 0,
      broken: false, t: rand(TAU),
    });
    if (chance(0.09)) {
      items.push({ x: x + w / 2, y: y - 26, kind: pick(['jet', 'shield', 'coin', 'coin', 'magnet']), t: rand(TAU) });
    }
  }

  function jump(power = 1) {
    player.vy = JUMP * power;
    api.sfx('jump');
    api.particles.burst(player.x, player.y + player.h / 2, 8, {
      color: biome.plat, speedMax: 130, life: 0.35, glow: true, angle: Math.PI / 2, spread: 0.9,
    });
  }

  function die() {
    if (dead) return;
    dead = true;
    api.tookDamage();
    api.sfx('death');
    api.shake(2);
    api.particles.burst(player.x, player.y, 34, { color: [api.colors.n1, '#fff'], speedMax: 280, life: 0.8, gravity: 500 });
    api.gameOver({ score: Math.round(maxHeight), extra: { Biome: biome.name } });
  }

  function spawnBoss() {
    boss = {
      x: api.W / 2, y: player.y - 260, hp: 12 + Math.floor(maxHeight / 2000) * 6,
      maxHp: 12 + Math.floor(maxHeight / 2000) * 6, dir: 1, fire: 1.5, r: 44,
    };
    api.sfx('boss');
    api.float('SKY GUARDIAN', api.W / 2, api.H * 0.3, api.colors.danger);
  }

  return {
    update(dt) {
      if (dead) return;

      // Horizontal control with wrap-around.
      const ax = (api.input.down('right') ? 1 : 0) - (api.input.down('left') ? 1 : 0);
      player.vx += ax * 2200 * dt;
      player.vx *= 0.88 ** (dt * 60);
      player.vx = clamp(player.vx, -430, 430);
      if (ax) player.face = Math.sign(ax);
      player.x += player.vx * dt;
      if (player.x < -20) player.x = api.W + 20;
      if (player.x > api.W + 20) player.x = -20;

      player.vy += GRAV * dt;
      player.y += player.vy * dt;

      // Shooting
      player.shootCd -= dt;
      if (api.input.pressed('action') && player.shootCd <= 0) {
        player.shootCd = 0.3;
        bullets.push({ x: player.x, y: player.y - 14, vy: -620 });
        api.sfx('laser');
      }

      // Camera follows upward only.
      const targetCam = player.y - api.H * 0.42;
      if (targetCam < camera) {
        const delta = camera - targetCam;
        camera = targetCam;
        height += delta;
        maxHeight = Math.max(maxHeight, height);
        api.setScore(Math.round(maxHeight));
      }

      if (worlds) {
        const index = Math.floor(maxHeight / 2500) % BIOMES.length;
        if (BIOMES[index] !== biome) {
          biome = BIOMES[index];
          api.float(biome.name, api.W / 2, api.H * 0.35, api.colors.n3);
          api.sfx('reveal');
        }
      }

      // Recycle platforms above the view.
      const topY = camera - 40;
      platforms = platforms.filter((p) => p.y < camera + api.H + 80);
      let highest = Math.min(...platforms.map((p) => p.y), api.H);
      while (highest > topY - 200) {
        highest -= rand(58, 92);
        addPlatform(highest);
      }
      items = items.filter((i) => i.y < camera + api.H + 60);

      for (const p of platforms) {
        if (p.kind === 'move') {
          p.x += p.vx * dt;
          if (p.x < 0 || p.x + p.w > api.W) p.vx *= -1;
        }
        p.t += dt;
      }

      // Landing
      if (player.vy > 0) {
        for (const p of platforms) {
          if (p.broken) continue;
          const feet = player.y + player.h / 2;
          if (feet < p.y || feet > p.y + p.h + 14) continue;
          if (player.x + player.w / 2 < p.x || player.x - player.w / 2 > p.x + p.w) continue;

          if (p.kind === 'spike') { die(); return; }
          if (p.kind === 'spring') { jump(1.55); api.sfx('bounce'); }
          else jump(1);
          if (p.kind === 'break') {
            p.broken = true;
            api.particles.burst(p.x + p.w / 2, p.y, 12, { color: biome.plat, speedMax: 160, gravity: 500, life: 0.6 });
          }
          break;
        }
      }

      // Items
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        it.t += dt;
        if (Math.hypot(it.x - player.x, it.y - player.y) > 26) continue;
        items.splice(i, 1);
        api.sfx(it.kind === 'coin' ? 'coin' : 'powerup');
        if (it.kind === 'jet') { player.vy = JUMP * 2.4; api.float('jetpack!', player.x, player.y - 40, api.colors.n3); }
        else if (it.kind === 'coin') { api.addScore(150); api.comboHit(); }
        else if (it.kind === 'shield') { player.shield = 6; }
        else if (it.kind === 'magnet') { player.magnet = 8; }
      }
      if (player.magnet > 0) {
        player.magnet -= dt;
        for (const it of items) {
          if (Math.hypot(it.x - player.x, it.y - player.y) < 220) {
            it.x += (player.x - it.x) * 3 * dt;
            it.y += (player.y - it.y) * 3 * dt;
          }
        }
      }
      if (player.shield > 0) player.shield -= dt;

      // Bullets
      for (const b of bullets) b.y += b.vy * dt;
      bullets = bullets.filter((b) => b.y > camera - 40);

      // Boss
      if (bossMode) {
        if (!boss && maxHeight > 0 && Math.floor(maxHeight / 2000) > bossTimer) {
          bossTimer = Math.floor(maxHeight / 2000);
          spawnBoss();
        }
        if (boss) {
          boss.x += boss.dir * 130 * dt;
          if (boss.x < 60 || boss.x > api.W - 60) boss.dir *= -1;
          boss.y += (player.y - 260 - boss.y) * 1.6 * dt;
          boss.fire -= dt;
          if (boss.fire <= 0) {
            boss.fire = 1.4;
            items.push({ x: boss.x, y: boss.y + 40, kind: 'bomb', vy: 260, t: 0 });
            api.sfx('blip');
          }
          for (let i = bullets.length - 1; i >= 0; i--) {
            if (Math.hypot(bullets[i].x - boss.x, bullets[i].y - boss.y) > boss.r) continue;
            bullets.splice(i, 1);
            boss.hp--;
            api.particles.burst(boss.x, boss.y, 8, { color: '#fff', speedMax: 160, life: 0.3 });
            if (boss.hp <= 0) {
              api.addScore(4000);
              api.sfx('bigExplosion');
              api.shake(3);
              api.particles.burst(boss.x, boss.y, 60, { color: [api.colors.n2, '#fff'], speedMax: 400, glow: true, life: 1 });
              boss = null;
              break;
            }
          }
          if (boss && Math.hypot(boss.x - player.x, boss.y - player.y) < boss.r + 16 && !(player.shield > 0)) { die(); return; }
        }
      }

      // Falling off the bottom
      if (player.y > camera + api.H + 40) { die(); return; }

      api.setStat('Height', `${Math.round(maxHeight)}m`);
      api.setStat('Biome', biome.name);
      api.musicIntensity(clamp(0.7 + maxHeight / 8000, 0.7, 1.3));
    },

    draw(ctx) {
      vGradient(ctx, 0, 0, api.W, api.H, biome.sky[1], biome.sky[0]);

      ctx.save();
      ctx.translate(0, -camera);

      // Parallax specks
      for (let i = 0; i < 40; i++) {
        const y = camera * 0.4 + i * 60;
        const x = ((i * 173) % api.W);
        ctx.globalAlpha = 0.15;
        ctx.fillStyle = '#fff';
        ctx.fillRect(x, ((y % (api.H * 2)) + camera * 0.6), 2, 2);
      }
      ctx.globalAlpha = 1;

      for (const p of platforms) {
        if (p.broken) continue;
        const color = p.kind === 'spike' ? biome.hazard
          : p.kind === 'spring' ? '#ffd166'
            : p.kind === 'break' ? '#a0a0b0'
              : p.kind === 'move' ? '#7dd3fc' : biome.plat;
        glowRect(ctx, p.x, p.y, p.w, p.h, color, { radius: 6, blur: 12 });
        if (p.kind === 'spike') {
          ctx.fillStyle = biome.hazard;
          for (let i = 0; i < Math.floor(p.w / 12); i++) {
            ctx.beginPath();
            ctx.moveTo(p.x + i * 12, p.y);
            ctx.lineTo(p.x + i * 12 + 6, p.y - 10);
            ctx.lineTo(p.x + i * 12 + 12, p.y);
            ctx.fill();
          }
        }
        if (p.kind === 'spring') {
          ctx.fillStyle = '#ffd166';
          ctx.fillRect(p.x + p.w / 2 - 8, p.y - 8, 16, 8);
        }
      }

      for (const it of items) {
        const bob = Math.sin(it.t * 5) * 3;
        if (it.kind === 'bomb') {
          it.y += (it.vy || 0) * (1 / 60);
          text(ctx, '💣', it.x, it.y, { size: 22 });
        } else {
          const glyph = { jet: '🚀', shield: '🛡️', coin: '🪙', magnet: '🧲' }[it.kind];
          text(ctx, glyph, it.x, it.y + bob, { size: 22 });
        }
      }

      for (const b of bullets) {
        circle(ctx, b.x, b.y, 4, '#fff', { blur: 12 });
      }

      if (boss) {
        circle(ctx, boss.x, boss.y, boss.r, api.colors.n2, { blur: 26 });
        text(ctx, '👁', boss.x, boss.y, { size: 40 });
        bar(ctx, boss.x - 50, boss.y - boss.r - 16, 100, 6, boss.hp / boss.maxHp, api.colors.danger);
      }

      // Player
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.scale(player.face, 1);
      const squish = clamp(1 - player.vy / 3000, 0.8, 1.25);
      roundRect(ctx, -player.w / 2, -player.h / 2 * squish, player.w, player.h * squish, 8);
      ctx.fillStyle = api.colors.n1;
      ctx.shadowColor = api.colors.n1;
      ctx.shadowBlur = 16;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#04030c';
      ctx.beginPath();
      ctx.arc(5, -4, 3.4, 0, TAU);
      ctx.fill();
      ctx.restore();

      if (player.shield > 0) {
        ctx.strokeStyle = `rgba(125,211,252,${0.4 + Math.sin(api.elapsed * 6) * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(player.x, player.y, 26, 0, TAU);
        ctx.stroke();
      }

      ctx.restore();

      text(ctx, `${Math.round(maxHeight)} m`, api.W / 2, 34, { size: 30, color: '#fff', blur: 16, stroke: 'rgba(0,0,0,.4)' });
      text(ctx, biome.name, api.W / 2, 60, { size: 12, color: biome.plat });
    },
  };
}
