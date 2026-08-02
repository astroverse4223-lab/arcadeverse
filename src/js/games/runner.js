/**
 * Neon Runner — side-scrolling endless runner with jump, slide, dash,
 * rotating biomes, powerups and a pursuing chaser.
 */

import { text, circle, roundRect, glowRect, vGradient, pixelFigure, bar } from '../engine/draw.js';
import { best } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU } from '../core/util.js';

export const config = { width: 960, height: 560, music: 'midnight-run',
  touch: { pad: 'dpad-v', buttons: [{ action: 'action', label: 'JUMP' }, { action: 'action2', label: 'DASH' }], hint: 'JUMP to leap, down to slide' },
};

const BIOMES = [
  { name: 'Neon City', sky: ['#1a0630', '#4a1b6e'], ground: '#2a0f3d', accent: '#ff2fd0' },
  { name: 'Data Grid', sky: ['#041a24', '#0d3d52'], ground: '#082430', accent: '#00e5ff' },
  { name: 'Ember Waste', sky: ['#2a0a05', '#7a2a10'], ground: '#3a1408', accent: '#ff8a1e' },
  { name: 'Cryo Zone', sky: ['#0a1e2e', '#3d7a9e'], ground: '#12303f', accent: '#a8e8ff' },
];

export function create(api) {
  const worlds = api.mode !== 'classic';
  const chased = api.mode === 'boss';

  const GROUND_Y = api.H - 90;
  const GRAV = 2400;

  let player, obstacles, pickups, distance, speed, biome, spawnX, chaser, shakeT, dashCd;

  player = {
    x: 180, y: GROUND_Y, vy: 0, w: 30, h: 46,
    grounded: true, sliding: 0, dash: 0, invuln: 0, frame: 0, jumps: 0,
  };
  obstacles = [];
  pickups = [];
  distance = 0;
  speed = 420;
  biome = BIOMES[0];
  spawnX = api.W + 200;
  chaser = chased ? { x: -160, glow: 0 } : null;
  dashCd = 0;

  function spawnObstacle() {
    const difficulty = clamp(distance / 6000, 0, 1);
    const roll = Math.random();
    let type = 'block';
    if (roll > 0.78) type = 'low';        // must slide
    else if (roll > 0.58) type = 'high';  // must jump
    else if (roll > 0.44 && difficulty > 0.2) type = 'gap';
    else if (roll > 0.34 && difficulty > 0.4) type = 'spike';

    const o = { x: spawnX, type, hit: false };
    if (type === 'gap') { o.w = rand(90, 130 + difficulty * 70); o.h = 0; }
    else if (type === 'low') { o.w = 46; o.h = 60; o.y = GROUND_Y - 108; }
    else if (type === 'high') { o.w = 40; o.h = 56; o.y = GROUND_Y - 56; }
    else if (type === 'spike') { o.w = 34; o.h = 30; o.y = GROUND_Y - 30; }
    else { o.w = rand(30, 56); o.h = rand(40, 78); o.y = GROUND_Y - o.h; }
    obstacles.push(o);

    spawnX += rand(260, 420) - difficulty * 110;
    if (chance(0.3)) {
      pickups.push({ x: spawnX - rand(80, 160), y: GROUND_Y - rand(60, 170), kind: chance(0.75) ? 'coin' : pick(['shield', 'magnet', 'boost']), t: rand(TAU) });
    }
  }

  function jump() {
    const maxJumps = 2;
    if (player.jumps >= maxJumps) return;
    player.vy = player.jumps === 0 ? -830 : -700;
    player.jumps++;
    player.grounded = false;
    player.sliding = 0;
    api.sfx('jump');
    api.particles.burst(player.x, player.y, 8, {
      color: biome.accent, speedMax: 140, life: 0.35, glow: true, angle: Math.PI / 2, spread: 0.8,
    });
  }

  function hit() {
    if (player.invuln > 0 || player.dash > 0) return;
    if (player.shield > 0) {
      player.shield = 0;
      player.invuln = 1.2;
      api.sfx('hit');
      api.shake(1.5);
      return;
    }
    api.tookDamage();
    api.sfx('hurt');
    api.shake(3);
    api.flash('rgba(255,80,90,.35)');
    api.particles.burst(player.x, player.y - 20, 34, { color: [biome.accent, '#fff'], speedMax: 300, life: 0.8, gravity: 700 });
    best('runnerDistance', Math.round(distance));
    api.gameOver({ score: Math.round(distance), extra: { Biome: biome.name, 'Top speed': `${Math.round(speed)}` } });
  }

  return {
    update(dt) {
      distance += speed * dt * 0.1;
      speed = Math.min(1100, 420 + distance * 0.06);
      api.setScore(Math.round(distance));
      api.setStat('Distance', `${Math.round(distance)}m`);

      if (worlds) {
        const idx = Math.floor(distance / 1500) % BIOMES.length;
        if (BIOMES[idx] !== biome) {
          biome = BIOMES[idx];
          api.float(biome.name, api.W / 2, api.H * 0.3, biome.accent);
          api.sfx('reveal');
        }
      }

      // Input
      if (api.input.pressed('action') || api.input.pressed('up')) jump();
      const sliding = api.input.down('down');
      player.sliding = sliding && player.grounded ? 1 : Math.max(0, player.sliding - dt * 6);
      dashCd = Math.max(0, dashCd - dt);
      if (api.input.pressed('action2') && dashCd <= 0) {
        player.dash = 0.28;
        dashCd = 2.2;
        api.sfx('whoosh');
        api.shake(1);
      }
      player.dash = Math.max(0, player.dash - dt);
      player.invuln = Math.max(0, player.invuln - dt);

      // Physics
      player.vy += GRAV * dt;
      player.y += player.vy * dt;
      if (player.y >= GROUND_Y) {
        player.y = GROUND_Y;
        player.vy = 0;
        if (!player.grounded) api.particles.burst(player.x, GROUND_Y, 6, { color: biome.accent, speedMax: 90, life: 0.3 });
        player.grounded = true;
        player.jumps = 0;
      } else player.grounded = false;
      player.frame += dt * (player.grounded ? 14 : 4);

      const dx = speed * dt * (player.dash > 0 ? 2.2 : 1);
      spawnX -= dx;
      while (spawnX < api.W + 300) spawnObstacle();

      const pw = player.w * (player.sliding > 0.5 ? 1.3 : 1);
      const ph = player.h * (player.sliding > 0.5 ? 0.5 : 1);
      const px = player.x - pw / 2;
      const py = player.y - ph;

      let overGap = false;
      for (const o of obstacles) {
        o.x -= dx;
        if (o.type === 'gap') {
          if (player.x > o.x && player.x < o.x + o.w) {
            overGap = true;
            if (player.grounded) { hit(); return; }
          }
          continue;
        }
        if (o.hit) continue;
        if (px + pw < o.x || px > o.x + o.w) continue;
        if (py + ph < o.y || py > o.y + o.h) continue;
        if (player.dash > 0 && o.type !== 'low') {
          o.hit = true;
          api.addScore(100);
          api.comboHit();
          api.sfx('explosion');
          api.particles.burst(o.x + o.w / 2, o.y + o.h / 2, 20, { color: [biome.accent, '#fff'], speedMax: 260, glow: true });
          continue;
        }
        hit();
        return;
      }
      obstacles = obstacles.filter((o) => o.x > -160);

      for (let i = pickups.length - 1; i >= 0; i--) {
        const p = pickups[i];
        p.x -= dx;
        p.t += dt;
        if (player.magnet > 0 && Math.hypot(p.x - player.x, p.y - player.y) < 200) {
          p.x += (player.x - p.x) * 4 * dt;
          p.y += (player.y - 24 - p.y) * 4 * dt;
        }
        if (Math.hypot(p.x - player.x, p.y - (player.y - 22)) < 30) {
          pickups.splice(i, 1);
          api.sfx(p.kind === 'coin' ? 'coin' : 'powerup');
          if (p.kind === 'coin') { api.addScore(60); api.comboHit(); }
          else if (p.kind === 'shield') { player.shield = 1; api.float('shield', player.x, player.y - 60, api.colors.n1); }
          else if (p.kind === 'magnet') { player.magnet = 7; api.float('magnet', player.x, player.y - 60, api.colors.n2); }
          else { player.dash = 0.6; api.float('boost!', player.x, player.y - 60, api.colors.n3); }
          continue;
        }
        if (p.x < -60) pickups.splice(i, 1);
      }
      if (player.magnet > 0) player.magnet -= dt;
      if (player.shield > 0) player.shield = Math.max(0, player.shield);

      if (chaser) {
        // The chaser closes in when you are slow and falls back when you dash.
        const target = player.dash > 0 ? -220 : clamp(-190 + (600 - speed) * 0.25, -220, 90);
        chaser.x += (target - chaser.x) * 0.6 * dt;
        chaser.glow = 0.5 + Math.sin(api.elapsed * 6) * 0.5;
        if (chaser.x > player.x - 40) { hit(); return; }
      }

      api.musicIntensity(clamp(0.75 + distance / 8000, 0.75, 1.35));
      api.setStat('Combo', `${api.combo}×`);
    },

    draw(ctx) {
      vGradient(ctx, 0, 0, api.W, api.H, biome.sky[1], biome.sky[0]);

      // Parallax skyline
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      const scroll = distance * 3;
      for (let i = 0; i < 24; i++) {
        const bx = ((i * 160 - scroll * 0.25) % (api.W + 320)) - 160;
        const bh = 60 + ((i * 97) % 130);
        ctx.fillRect(bx, GROUND_Y - bh, 110, bh);
      }
      ctx.fillStyle = biome.accent;
      ctx.globalAlpha = 0.25;
      for (let i = 0; i < 24; i++) {
        const bx = ((i * 160 - scroll * 0.25) % (api.W + 320)) - 160;
        const bh = 60 + ((i * 97) % 130);
        for (let w = 0; w < 4; w++) {
          for (let h = 0; h < Math.floor(bh / 26); h++) {
            if ((i + w + h) % 3 === 0) ctx.fillRect(bx + 14 + w * 22, GROUND_Y - bh + 12 + h * 26, 10, 12);
          }
        }
      }
      ctx.globalAlpha = 1;

      // Ground with gaps
      ctx.fillStyle = biome.ground;
      let cursor = 0;
      const gaps = obstacles.filter((o) => o.type === 'gap').sort((a, b) => a.x - b.x);
      for (const g of gaps) {
        if (g.x > cursor) ctx.fillRect(cursor, GROUND_Y, g.x - cursor, api.H - GROUND_Y);
        cursor = Math.max(cursor, g.x + g.w);
      }
      if (cursor < api.W) ctx.fillRect(cursor, GROUND_Y, api.W - cursor, api.H - GROUND_Y);
      ctx.fillStyle = biome.accent;
      ctx.globalAlpha = 0.6;
      cursor = 0;
      for (const g of gaps) {
        if (g.x > cursor) ctx.fillRect(cursor, GROUND_Y, g.x - cursor, 3);
        cursor = Math.max(cursor, g.x + g.w);
      }
      if (cursor < api.W) ctx.fillRect(cursor, GROUND_Y, api.W - cursor, 3);
      ctx.globalAlpha = 1;

      // Obstacles
      for (const o of obstacles) {
        if (o.type === 'gap' || o.hit) continue;
        if (o.type === 'spike') {
          ctx.fillStyle = '#ff4d5e';
          ctx.shadowColor = '#ff4d5e';
          ctx.shadowBlur = 12;
          ctx.beginPath();
          ctx.moveTo(o.x, o.y + o.h);
          ctx.lineTo(o.x + o.w / 2, o.y);
          ctx.lineTo(o.x + o.w, o.y + o.h);
          ctx.fill();
          ctx.shadowBlur = 0;
        } else {
          glowRect(ctx, o.x, o.y, o.w, o.h, o.type === 'low' ? '#ff4d5e' : '#8b7bff', { radius: 4, blur: 12 });
        }
      }

      // Pickups
      for (const p of pickups) {
        const bob = Math.sin(p.t * 5) * 4;
        const glyph = { coin: '🪙', shield: '🛡️', magnet: '🧲', boost: '⚡' }[p.kind];
        text(ctx, glyph, p.x, p.y + bob, { size: 24 });
      }

      // Chaser
      if (chaser) {
        const g = ctx.createLinearGradient(chaser.x - 120, 0, chaser.x + 60, 0);
        g.addColorStop(0, 'rgba(255,40,60,0)');
        g.addColorStop(1, `rgba(255,40,60,${0.35 + chaser.glow * 0.3})`);
        ctx.fillStyle = g;
        ctx.fillRect(chaser.x - 160, 0, 220, api.H);
        text(ctx, '👁', chaser.x, GROUND_Y - 60, { size: 64 });
      }

      // Player
      const ph = player.h * (player.sliding > 0.5 ? 0.5 : 1);
      ctx.save();
      if (player.dash > 0) {
        ctx.globalAlpha = 0.4;
        for (let i = 1; i <= 3; i++) {
          pixelFigure(ctx, player.x - i * 22, player.y - ph / 2, ph, biome.accent, Math.floor(player.frame));
        }
        ctx.globalAlpha = 1;
      }
      if (player.invuln <= 0 || Math.floor(api.elapsed * 12) % 2 === 0) {
        pixelFigure(ctx, player.x, player.y - ph / 2, ph, player.dash > 0 ? '#fff' : api.colors.n1, Math.floor(player.frame));
      }
      ctx.restore();
      if (player.shield > 0) {
        ctx.strokeStyle = `rgba(0,229,255,${0.4 + Math.sin(api.elapsed * 6) * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(player.x, player.y - 24, 34, 0, TAU);
        ctx.stroke();
      }

      // HUD
      text(ctx, `${Math.round(distance)} m`, api.W / 2, 34, { size: 30, color: '#fff', blur: 14, stroke: 'rgba(0,0,0,.4)' });
      text(ctx, biome.name, api.W / 2, 60, { size: 12, color: biome.accent });
      if (dashCd > 0) {
        bar(ctx, 20, api.H - 22, 120, 5, 1 - dashCd / 2.2, api.colors.n3);
        text(ctx, 'DASH', 20, api.H - 34, { size: 10, align: 'left', color: api.colors.dim });
      } else {
        text(ctx, api.touch ? 'DASH READY' : 'DASH READY [K]', 20, api.H - 26, { size: 11, align: 'left', color: api.colors.n3 });
      }
    },
  };
}
