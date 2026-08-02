/**
 * Belt Runner — momentum-based rock smashing with salvage upgrades and
 * random space events.
 */

import { text, circle, poly, line, makeStars, starfield, bar } from '../engine/draw.js';
import { clamp, rand, randInt, chance, pick, TAU, dist } from '../core/util.js';

export const config = { width: 900, height: 640, music: 'space-drift',
  touch: { pad: 'dpad', buttons: [{ action: 'action', label: 'FIRE' }, { action: 'action2', label: 'BUY' }], hint: 'Left/right turn, up thrusts' },
};

const EVENTS = [
  { id: 'swarm', name: 'Meteor Swarm', color: '#ff8a1e', dur: 12 },
  { id: 'gravity', name: 'Gravity Well', color: '#c77dff', dur: 14 },
  { id: 'fog', name: 'Nebula Fog', color: '#4dd2ff', dur: 12 },
  { id: 'bounty', name: 'Salvage Bounty', color: '#ffd166', dur: 15 },
  { id: 'hunters', name: 'Hunter Drones', color: '#ff4d6d', dur: 16 },
];

const UPGRADES = [
  { id: 'fireRate', name: 'Fire Rate', cost: 300 },
  { id: 'thrust', name: 'Thrust', cost: 250 },
  { id: 'shield', name: 'Shield', cost: 500 },
  { id: 'spread', name: 'Twin Cannon', cost: 700 },
];

export function create(api) {
  const upgradeMode = api.mode === 'upgrade';
  const eventMode = api.mode === 'events';
  const stars = makeStars(200, api.W, api.H);

  let ship, rocks, bullets, drones, salvage, lives, wave, invuln;
  let shotCd, event, eventTimer, eventCd, scrap, upgrades, shieldHp;

  ship = { x: api.W / 2, y: api.H / 2, vx: 0, vy: 0, a: -Math.PI / 2, r: 12, thrusting: false };
  rocks = [];
  bullets = [];
  drones = [];
  salvage = [];
  lives = 3;
  wave = 0;
  invuln = 2;
  shotCd = 0;
  event = null;
  eventTimer = 0;
  eventCd = 12;
  scrap = 0;
  shieldHp = 0;
  upgrades = { fireRate: 0, thrust: 0, shield: 0, spread: 0 };

  nextWave();

  function nextWave() {
    wave++;
    api.setStat('Wave', wave);
    const count = clamp(3 + wave, 3, 14);
    for (let i = 0; i < count; i++) spawnRock(3, edgeSpawn());
    api.sfx('blip');
  }

  function edgeSpawn() {
    const side = randInt(4);
    if (side === 0) return { x: rand(api.W), y: -40 };
    if (side === 1) return { x: rand(api.W), y: api.H + 40 };
    if (side === 2) return { x: -40, y: rand(api.H) };
    return { x: api.W + 40, y: rand(api.H) };
  }

  function spawnRock(size, at) {
    const speed = rand(30, 70) + wave * 3;
    const a = rand(TAU);
    rocks.push({
      x: at.x, y: at.y,
      vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      size, r: size * 15,
      rot: rand(TAU), vrot: rand(-1.4, 1.4),
      shape: Array.from({ length: 10 }, () => rand(0.72, 1.28)),
    });
  }

  function fire() {
    const rate = 0.28 - upgrades.fireRate * 0.05;
    if (shotCd > 0) return;
    shotCd = rate;
    const guns = upgrades.spread ? [-0.12, 0.12] : [0];
    for (const off of guns) {
      bullets.push({
        x: ship.x + Math.cos(ship.a) * 16,
        y: ship.y + Math.sin(ship.a) * 16,
        vx: Math.cos(ship.a + off) * 620 + ship.vx,
        vy: Math.sin(ship.a + off) * 620 + ship.vy,
        life: 1.1,
      });
    }
    api.sfx('laser');
  }

  function wrap(o) {
    if (o.x < -40) o.x = api.W + 40;
    if (o.x > api.W + 40) o.x = -40;
    if (o.y < -40) o.y = api.H + 40;
    if (o.y > api.H + 40) o.y = -40;
  }

  function breakRock(r, index) {
    const points = (4 - r.size) * 100;
    api.addScore(points * (event?.id === 'bounty' ? 2 : 1));
    api.comboHit();
    api.sfx('explosion');
    api.particles.burst(r.x, r.y, 8 + r.size * 6, {
      color: ['#c0c8e8', '#fff', api.colors.n1], speedMax: 200, life: 0.6, glow: true,
    });
    if (r.size > 1) {
      for (let i = 0; i < 2; i++) spawnRock(r.size - 1, { x: r.x, y: r.y });
    }
    if (upgradeMode && chance(0.4)) {
      salvage.push({ x: r.x, y: r.y, vx: rand(-30, 30), vy: rand(-30, 30), life: 12, value: 20 * r.size });
    }
    rocks.splice(index, 1);
  }

  function hitShip() {
    if (invuln > 0) return;
    if (shieldHp > 0) {
      shieldHp--;
      invuln = 1.2;
      api.sfx('hit');
      api.particles.burst(ship.x, ship.y, 20, { color: '#7dd3fc', speedMax: 200, glow: true });
      return;
    }
    lives--;
    invuln = 2.4;
    api.tookDamage();
    api.comboBreak();
    api.sfx('bigExplosion');
    api.shake(3);
    api.flash('rgba(255,80,90,.35)');
    api.particles.burst(ship.x, ship.y, 50, { color: ['#ff4d6d', '#ffd166', '#fff'], speedMax: 340, life: 1, glow: true });
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    if (lives <= 0) {
      api.gameOver({ extra: { Wave: wave, Scrap: scrap } });
    } else {
      ship.x = api.W / 2; ship.y = api.H / 2;
      ship.vx = ship.vy = 0;
    }
  }

  function startEvent() {
    event = pick(EVENTS);
    eventTimer = event.dur;
    api.float(event.name, api.W / 2, api.H * 0.25, event.color);
    api.sfx('reveal');
    if (event.id === 'hunters') {
      for (let i = 0; i < 2 + Math.floor(wave / 3); i++) {
        const at = edgeSpawn();
        drones.push({ x: at.x, y: at.y, vx: 0, vy: 0, r: 11, hp: 2, fire: rand(1, 3) });
      }
    }
  }

  function buyUpgrade(id) {
    const u = UPGRADES.find((x) => x.id === id);
    const cost = u.cost * (upgrades[id] + 1);
    if (scrap < cost) { api.sfx('error'); return; }
    scrap -= cost;
    upgrades[id]++;
    if (id === 'shield') shieldHp = upgrades.shield;
    api.sfx('unlock');
    api.float(`${u.name} ${upgrades[id]}`, api.W / 2, api.H * 0.3, api.colors.n3);
  }

  return {
    update(dt) {
      // Controls
      const turn = 3.4;
      if (api.input.down('left')) ship.a -= turn * dt;
      if (api.input.down('right')) ship.a += turn * dt;
      ship.thrusting = api.input.down('up') || api.input.down('action2');
      if (ship.thrusting) {
        const power = 260 + upgrades.thrust * 60;
        ship.vx += Math.cos(ship.a) * power * dt;
        ship.vy += Math.sin(ship.a) * power * dt;
        api.particles.trail(ship.x - Math.cos(ship.a) * 14, ship.y - Math.sin(ship.a) * 14, {
          color: ['#ffb03a', '#ff4d3d'], size: 3, life: 0.35,
          vx: -Math.cos(ship.a) * 120, vy: -Math.sin(ship.a) * 120,
        });
      }
      shotCd -= dt;
      if (api.input.down('action')) fire();

      // Gravity well pulls everything toward the centre.
      if (event?.id === 'gravity') {
        const gx = api.W / 2 - ship.x;
        const gy = api.H / 2 - ship.y;
        const d = Math.max(60, Math.hypot(gx, gy));
        ship.vx += (gx / d) * 90 * dt;
        ship.vy += (gy / d) * 90 * dt;
      }

      const drag = 0.995 ** (dt * 60);
      ship.vx *= drag;
      ship.vy *= drag;
      const sp = Math.hypot(ship.vx, ship.vy);
      if (sp > 420) { ship.vx = (ship.vx / sp) * 420; ship.vy = (ship.vy / sp) * 420; }
      ship.x += ship.vx * dt;
      ship.y += ship.vy * dt;
      wrap(ship);
      invuln -= dt;

      // Bullets
      for (const b of bullets) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        wrap(b);
      }
      bullets = bullets.filter((b) => b.life > 0);

      // Rocks
      for (let i = rocks.length - 1; i >= 0; i--) {
        const r = rocks[i];
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.rot += r.vrot * dt;
        wrap(r);

        for (let j = bullets.length - 1; j >= 0; j--) {
          if (dist(bullets[j].x, bullets[j].y, r.x, r.y) > r.r) continue;
          bullets.splice(j, 1);
          breakRock(r, i);
          break;
        }
        if (rocks[i] && dist(ship.x, ship.y, r.x, r.y) < r.r + ship.r * 0.7) {
          hitShip();
          breakRock(r, i);
        }
      }

      // Drones
      for (let i = drones.length - 1; i >= 0; i--) {
        const d = drones[i];
        const a = Math.atan2(ship.y - d.y, ship.x - d.x);
        d.vx += Math.cos(a) * 130 * dt;
        d.vy += Math.sin(a) * 130 * dt;
        d.vx *= 0.98;
        d.vy *= 0.98;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        wrap(d);

        for (let j = bullets.length - 1; j >= 0; j--) {
          if (dist(bullets[j].x, bullets[j].y, d.x, d.y) > d.r + 3) continue;
          bullets.splice(j, 1);
          d.hp--;
          if (d.hp <= 0) {
            api.addScore(400);
            api.comboHit();
            api.sfx('explosion');
            api.particles.burst(d.x, d.y, 22, { color: ['#ff4d6d', '#fff'], speedMax: 240, glow: true });
            drones.splice(i, 1);
          }
          break;
        }
        if (drones[i] && dist(ship.x, ship.y, d.x, d.y) < d.r + ship.r) {
          hitShip();
          drones.splice(i, 1);
        }
      }

      // Salvage
      for (let i = salvage.length - 1; i >= 0; i--) {
        const s = salvage[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= dt;
        const d = dist(s.x, s.y, ship.x, ship.y);
        if (d < 120) {
          const a = Math.atan2(ship.y - s.y, ship.x - s.x);
          s.vx += Math.cos(a) * 260 * dt;
          s.vy += Math.sin(a) * 260 * dt;
        }
        if (d < 20) {
          scrap += s.value;
          api.sfx('coin');
          salvage.splice(i, 1);
          continue;
        }
        if (s.life <= 0) salvage.splice(i, 1);
      }

      // Events
      if (eventMode) {
        if (event) {
          eventTimer -= dt;
          if (event.id === 'swarm' && chance(dt * 2.2)) spawnRock(1, edgeSpawn());
          if (eventTimer <= 0) { event = null; eventCd = rand(8, 16); drones = []; }
        } else {
          eventCd -= dt;
          if (eventCd <= 0) startEvent();
        }
      }

      if (rocks.length === 0 && drones.length === 0) nextWave();

      if (upgradeMode) {
        api.setStat('Scrap', scrap);
        if (api.input.pressed('action2')) {
          const affordable = UPGRADES.filter((u) => scrap >= u.cost * (upgrades[u.id] + 1));
          if (affordable.length) buyUpgrade(affordable[0].id);
          else api.sfx('error');
        }
      }
      api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
      api.musicIntensity(event ? 1.25 : clamp(0.7 + wave * 0.05, 0.7, 1.15));
    },

    draw(ctx) {
      ctx.fillStyle = '#02030a';
      ctx.fillRect(0, 0, api.W, api.H);
      starfield(ctx, stars, api.W, api.H, 1 / 60, 0.25);

      if (event?.id === 'gravity') {
        const g = ctx.createRadialGradient(api.W / 2, api.H / 2, 10, api.W / 2, api.H / 2, 260);
        g.addColorStop(0, 'rgba(199,125,255,.5)');
        g.addColorStop(1, 'rgba(199,125,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, api.W, api.H);
      }

      for (const r of rocks) {
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.rotate(r.rot);
        ctx.strokeStyle = '#aab3d0';
        ctx.fillStyle = 'rgba(40,44,64,.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        r.shape.forEach((d, i) => {
          const a = (i / r.shape.length) * TAU;
          const px = Math.cos(a) * r.r * d;
          const py = Math.sin(a) * r.r * d;
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      for (const d of drones) {
        circle(ctx, d.x, d.y, d.r, '#ff4d6d', { blur: 14 });
        circle(ctx, d.x, d.y, d.r * 0.4, '#fff');
      }

      for (const s of salvage) {
        const pulse = 0.6 + Math.sin(api.elapsed * 8 + s.x) * 0.4;
        circle(ctx, s.x, s.y, 5 * pulse, '#ffd166', { blur: 12 });
      }

      ctx.fillStyle = '#dff6ff';
      for (const b of bullets) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, 2.6, 0, TAU);
        ctx.fill();
      }

      if (invuln <= 0 || Math.floor(api.elapsed * 10) % 2 === 0) {
        ctx.save();
        ctx.translate(ship.x, ship.y);
        ctx.rotate(ship.a + Math.PI / 2);
        poly(ctx, [[0, -16], [11, 12], [0, 6], [-11, 12]], api.colors.n1, { fill: false, width: 2, blur: 14 });
        if (ship.thrusting) {
          poly(ctx, [[-5, 12], [0, 12 + rand(6, 16)], [5, 12]], '#ffb03a', { blur: 12 });
        }
        ctx.restore();
      }
      if (shieldHp > 0) {
        ctx.strokeStyle = `rgba(125,211,252,${0.3 + Math.sin(api.elapsed * 6) * 0.15})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ship.x, ship.y, ship.r + 10, 0, TAU);
        ctx.stroke();
      }

      if (event?.id === 'fog') {
        ctx.fillStyle = 'rgba(20,40,70,.45)';
        ctx.fillRect(0, 0, api.W, api.H);
        const g = ctx.createRadialGradient(ship.x, ship.y, 30, ship.x, ship.y, 220);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(8,14,30,.85)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, api.W, api.H);
      }

      if (event) {
        text(ctx, `EVENT: ${event.name}`, api.W / 2, 24, { size: 14, color: event.color, blur: 14 });
        bar(ctx, api.W / 2 - 90, 36, 180, 4, eventTimer / event.dur, event.color);
      }

      if (upgradeMode) {
        text(ctx, `SCRAP ${scrap}  ·  ${api.touch ? 'BUY' : '[K]'} buy next upgrade`, api.W / 2, api.H - 16, { size: 12, color: api.colors.dim });
        let ux = 14;
        for (const u of UPGRADES) {
          text(ctx, `${u.name} ${upgrades[u.id]}`, ux, api.H - 34, { size: 11, align: 'left', color: upgrades[u.id] ? api.colors.n3 : api.colors.dim });
          ux += 118;
        }
      }
    },
  };
}
