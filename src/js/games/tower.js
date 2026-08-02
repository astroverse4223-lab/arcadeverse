/**
 * Tower Defense — procedural routes, four tower types with upgrade paths, and
 * a maze mode where the player builds the path themselves.
 */

import { text, circle, roundRect, ring, bar, line, glowRect } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, TAU, dist } from '../core/util.js';

export const config = { width: 960, height: 640, music: 'retro-quest',
  touch: { buttons: [{ action: 'action', label: 'WAVE' }], hint: 'Tap to place, tap a tower to upgrade' },
};

const TOWERS = [
  { id: 'gun', name: 'Gun', cost: 60, range: 110, rate: 0.55, dmg: 4, color: '#4dd2ff', proj: 340 },
  { id: 'cannon', name: 'Cannon', cost: 110, range: 130, rate: 1.5, dmg: 12, color: '#ffb03a', proj: 260, splash: 44 },
  { id: 'frost', name: 'Frost', cost: 90, range: 100, rate: 1.0, dmg: 2, color: '#a8e8ff', proj: 300, slow: 0.5 },
  { id: 'laser', name: 'Laser', cost: 160, range: 150, rate: 0.06, dmg: 0.9, color: '#ff2fd0', beam: true },
];

const ENEMIES = [
  { id: 'runner', hp: 18, speed: 62, bounty: 8, color: '#9ed36a', r: 9 },
  { id: 'brute', hp: 70, speed: 38, bounty: 18, color: '#ff5b6e', r: 13 },
  { id: 'swift', hp: 24, speed: 108, bounty: 14, color: '#4dd2ff', r: 8 },
  { id: 'armored', hp: 130, speed: 34, bounty: 30, color: '#c0c8e8', r: 14, armor: 2 },
  { id: 'healer', hp: 55, speed: 46, bounty: 26, color: '#c77dff', r: 11, heals: true },
  { id: 'boss', hp: 900, speed: 26, bounty: 200, color: '#ff2fd0', r: 24, armor: 4 },
];

const GRID = 40;

export function create(api) {
  const endless = api.mode === 'endless';
  const mazeMode = api.mode === 'maze';

  const cols = Math.floor(api.W / GRID);
  const rows = Math.floor((api.H - 60) / GRID);

  let path, towers, enemies, projectiles, money, lives, wave, waveActive, spawnQueue, spawnTimer;
  let selectedType, selectedTower, ended, leaked, noLeakWaves, blocked;

  towers = [];
  enemies = [];
  projectiles = [];
  money = 220;
  lives = 20;
  wave = 0;
  waveActive = false;
  spawnQueue = [];
  spawnTimer = 0;
  selectedType = 0;
  selectedTower = null;
  ended = false;
  leaked = 0;
  noLeakWaves = 0;
  blocked = new Set();

  path = mazeMode ? straightPath() : generatePath();

  api.setStat('Lives', lives);
  api.setStat('Wave', 0);

  /** Random orthogonal route from the left edge to the right edge. */
  function generatePath() {
    const points = [];
    let x = 0;
    let y = randInt(2, rows - 3);
    points.push({ x, y });
    while (x < cols - 1) {
      const run = randInt(2, 5);
      x = Math.min(cols - 1, x + run);
      points.push({ x, y });
      if (x >= cols - 1) break;
      const drop = randInt(1, 3) * (chance(0.5) ? 1 : -1);
      y = clamp(y + drop, 1, rows - 2);
      points.push({ x, y });
    }
    points.push({ x: cols, y });
    return expandPath(points);
  }

  function straightPath() {
    const y = Math.floor(rows / 2);
    return expandPath([{ x: 0, y }, { x: cols, y }]);
  }

  /** Turn corner points into a cell-by-cell list. */
  function expandPath(points) {
    const cells = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const dx = Math.sign(b.x - a.x);
      const dy = Math.sign(b.y - a.y);
      let { x, y } = a;
      while (x !== b.x || y !== b.y) {
        cells.push({ x, y });
        if (x !== b.x) x += dx;
        else if (y !== b.y) y += dy;
      }
    }
    cells.push(points[points.length - 1]);
    return cells;
  }

  const cellKey = (x, y) => `${x},${y}`;
  const pathSet = () => new Set(path.map((p) => cellKey(p.x, p.y)));
  let onPath = pathSet();

  const worldX = (cx) => cx * GRID + GRID / 2;
  const worldY = (cy) => cy * GRID + GRID / 2 + 50;

  function startWave() {
    if (waveActive) return;
    wave++;
    waveActive = true;
    api.setStat('Wave', wave);
    const count = 6 + wave * 2;
    spawnQueue = [];
    for (let i = 0; i < count; i++) {
      const pool = ENEMIES.slice(0, clamp(1 + Math.floor(wave / 2), 1, 5));
      spawnQueue.push({ kind: pick(pool), delay: i * clamp(0.9 - wave * 0.02, 0.3, 0.9) });
    }
    if (wave % 5 === 0) spawnQueue.push({ kind: ENEMIES[5], delay: count * 0.6 });
    spawnTimer = 0;
    leaked = 0;
    api.sfx('boss');
  }

  function spawnEnemy(kind) {
    const scale = 1 + wave * 0.13;
    enemies.push({
      ...kind,
      hp: kind.hp * scale,
      maxHp: kind.hp * scale,
      t: 0,
      slow: 0,
      x: worldX(path[0].x) - GRID,
      y: worldY(path[0].y),
      index: 0,
    });
  }

  function placeTower(cx, cy) {
    const type = TOWERS[selectedType];
    if (money < type.cost) { api.sfx('error'); return; }
    if (onPath.has(cellKey(cx, cy))) { api.sfx('error'); return; }
    if (towers.some((t) => t.cx === cx && t.cy === cy)) { api.sfx('error'); return; }
    if (cy < 0 || cy >= rows || cx < 0 || cx >= cols) return;

    money -= type.cost;
    towers.push({
      ...type, cx, cy, x: worldX(cx), y: worldY(cy),
      level: 1, cooldown: 0, target: null, angle: 0, kills: 0,
    });
    api.sfx('confirm');
    api.particles.burst(worldX(cx), worldY(cy), 12, { color: type.color, speedMax: 140, life: 0.4, glow: true });
    api.setStat('Cash', `$${money}`);
  }

  function upgradeTower(t) {
    const cost = Math.round(t.cost * 0.8 * t.level);
    if (money < cost) { api.sfx('error'); return; }
    money -= cost;
    t.level++;
    t.dmg *= 1.6;
    t.range *= 1.12;
    t.rate *= 0.88;
    api.sfx('unlock');
    api.setStat('Cash', `$${money}`);
  }

  function damageEnemy(e, amount, splash = 0, at = null) {
    const armor = e.armor || 0;
    e.hp -= Math.max(0.4, amount - armor * 0.4);
    if (splash && at) {
      for (const other of enemies) {
        if (other === e) continue;
        if (dist(other.x, other.y, at.x, at.y) < splash) other.hp -= Math.max(0.4, amount * 0.5 - (other.armor || 0) * 0.4);
      }
    }
  }

  function killEnemy(index) {
    const e = enemies[index];
    money += e.bounty;
    api.addScore(e.bounty * 10);
    api.comboHit();
    api.particles.burst(e.x, e.y, 12, { color: [e.color, '#fff'], speedMax: 200, life: 0.5, glow: true });
    api.sfx('hit');
    enemies.splice(index, 1);
    api.setStat('Cash', `$${money}`);
  }

  function leak(index) {
    lives--;
    leaked++;
    api.tookDamage();
    api.comboBreak();
    api.sfx('hurt');
    api.shake(1.5);
    api.flash('rgba(255,80,90,.2)');
    enemies.splice(index, 1);
    api.setStat('Lives', lives);
    if (lives <= 0 && !ended) {
      ended = true;
      api.gameOver({ score: wave, extra: { Wave: wave, Towers: towers.length } });
    }
  }

  return {
    update(dt) {
      if (ended) return;

      const mouse = api.input.mouse;
      const cx = Math.floor(mouse.x / GRID);
      const cy = Math.floor((mouse.y - 50) / GRID);

      if (mouse.justDown && mouse.inside && mouse.y > 50) {
        const existing = towers.find((t) => t.cx === cx && t.cy === cy);
        if (existing) {
          if (selectedTower === existing) upgradeTower(existing);
          else selectedTower = existing;
        } else {
          selectedTower = null;
          placeTower(cx, cy);
        }
      }
      for (let i = 0; i < TOWERS.length; i++) {
        if (api.input.keyPressed(`Digit${i + 1}`)) { selectedType = i; api.sfx('toggle'); }
      }
      if (api.input.pressed('action')) startWave();

      // Spawning
      if (waveActive) {
        spawnTimer += dt;
        while (spawnQueue.length && spawnQueue[0].delay <= spawnTimer) spawnEnemy(spawnQueue.shift().kind);
      }

      // Enemies walk the path
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        e.slow = Math.max(0, e.slow - dt);
        const speed = e.speed * (e.slow > 0 ? 0.5 : 1);
        const target = path[Math.min(e.index + 1, path.length - 1)];
        const tx = worldX(target.x);
        const ty = worldY(target.y);
        const a = Math.atan2(ty - e.y, tx - e.x);
        e.x += Math.cos(a) * speed * dt;
        e.y += Math.sin(a) * speed * dt;
        if (dist(e.x, e.y, tx, ty) < 6) {
          e.index++;
          if (e.index >= path.length - 1) { leak(i); continue; }
        }
        if (e.heals) {
          for (const other of enemies) {
            if (other !== e && dist(other.x, other.y, e.x, e.y) < 70) {
              other.hp = Math.min(other.maxHp, other.hp + 8 * dt);
            }
          }
        }
        if (e.hp <= 0) killEnemy(i);
      }

      // Towers
      for (const t of towers) {
        t.cooldown -= dt;
        if (!t.target || t.target.hp <= 0 || dist(t.x, t.y, t.target.x, t.target.y) > t.range) {
          // Target the enemy furthest along the path within range.
          t.target = enemies
            .filter((e) => dist(t.x, t.y, e.x, e.y) <= t.range)
            .sort((a, b) => b.index - a.index)[0] || null;
        }
        if (!t.target) continue;
        t.angle = Math.atan2(t.target.y - t.y, t.target.x - t.x);

        if (t.beam) {
          if (t.cooldown <= 0) {
            t.cooldown = t.rate;
            damageEnemy(t.target, t.dmg);
            if (t.target.hp <= 0) {
              const idx = enemies.indexOf(t.target);
              if (idx >= 0) killEnemy(idx);
              t.target = null;
            }
          }
        } else if (t.cooldown <= 0) {
          t.cooldown = t.rate;
          projectiles.push({
            x: t.x, y: t.y,
            target: t.target,
            speed: t.proj,
            dmg: t.dmg,
            splash: t.splash || 0,
            slow: t.slow || 0,
            color: t.color,
          });
          api.sfx('blip');
        }
      }

      // Projectiles
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        if (!p.target || p.target.hp <= 0) { projectiles.splice(i, 1); continue; }
        const a = Math.atan2(p.target.y - p.y, p.target.x - p.x);
        p.x += Math.cos(a) * p.speed * dt;
        p.y += Math.sin(a) * p.speed * dt;
        if (dist(p.x, p.y, p.target.x, p.target.y) < p.target.r + 4) {
          damageEnemy(p.target, p.dmg, p.splash, { x: p.x, y: p.y });
          if (p.slow) p.target.slow = 2;
          if (p.splash) {
            api.particles.burst(p.x, p.y, 14, { color: [p.color, '#fff'], speedMax: 220, life: 0.5, glow: true });
            api.sfx('explosion');
          }
          for (let j = enemies.length - 1; j >= 0; j--) if (enemies[j].hp <= 0) killEnemy(j);
          projectiles.splice(i, 1);
        }
      }

      if (waveActive && spawnQueue.length === 0 && enemies.length === 0) {
        waveActive = false;
        const bonus = 60 + wave * 18;
        money += bonus;
        api.addScore(wave * 200);
        api.setStat('Cash', `$${money}`);
        api.sfx('win');
        api.float(`Wave ${wave} cleared  +$${bonus}`, api.W / 2, api.H * 0.3, api.colors.n3);
        if (leaked === 0) {
          noLeakWaves++;
          if (noLeakWaves >= 10) bump('towerNoLeak');
        } else noLeakWaves = 0;

        if (!endless && wave >= 20) {
          ended = true;
          api.win({ score: wave, extra: { Wave: wave, 'Lives left': lives } });
        }
      }

      api.setStat('Cash', `$${money}`);
      api.musicIntensity(waveActive ? 1.1 : 0.7);
    },

    draw(ctx) {
      ctx.fillStyle = '#0a1420';
      ctx.fillRect(0, 0, api.W, api.H);

      // Grid
      ctx.strokeStyle = 'rgba(255,255,255,.04)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= cols; x++) { ctx.beginPath(); ctx.moveTo(x * GRID, 50); ctx.lineTo(x * GRID, 50 + rows * GRID); ctx.stroke(); }
      for (let y = 0; y <= rows; y++) { ctx.beginPath(); ctx.moveTo(0, 50 + y * GRID); ctx.lineTo(cols * GRID, 50 + y * GRID); ctx.stroke(); }

      // Path
      ctx.strokeStyle = '#2a3a52';
      ctx.lineWidth = GRID * 0.72;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      path.forEach((p, i) => {
        const px = worldX(p.x);
        const py = worldY(p.y);
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.stroke();
      ctx.strokeStyle = 'rgba(120,180,255,.2)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Placement preview
      const mouse = api.input.mouse;
      if (mouse.inside && mouse.y > 50) {
        const cx = Math.floor(mouse.x / GRID);
        const cy = Math.floor((mouse.y - 50) / GRID);
        const valid = !onPath.has(cellKey(cx, cy)) && !towers.some((t) => t.cx === cx && t.cy === cy)
          && money >= TOWERS[selectedType].cost && cy >= 0 && cy < rows;
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = valid ? TOWERS[selectedType].color : '#ff4d5e';
        ctx.fillRect(cx * GRID, cy * GRID + 50, GRID, GRID);
        ctx.globalAlpha = 0.15;
        circle(ctx, worldX(cx), worldY(cy), TOWERS[selectedType].range, TOWERS[selectedType].color);
        ctx.globalAlpha = 1;
      }

      // Towers
      for (const t of towers) {
        if (selectedTower === t) {
          ctx.globalAlpha = 0.14;
          circle(ctx, t.x, t.y, t.range, t.color);
          ctx.globalAlpha = 1;
        }
        roundRect(ctx, t.x - 15, t.y - 15, 30, 30, 5);
        ctx.fillStyle = '#1a2436';
        ctx.fill();
        ctx.strokeStyle = t.color;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(t.angle);
        ctx.fillStyle = t.color;
        ctx.shadowColor = t.color;
        ctx.shadowBlur = 10;
        ctx.fillRect(0, -3, 20, 6);
        ctx.restore();
        for (let i = 0; i < t.level - 1; i++) {
          circle(ctx, t.x - 10 + i * 7, t.y + 20, 2.5, api.colors.gold);
        }
        if (t.beam && t.target) {
          line(ctx, t.x, t.y, t.target.x, t.target.y, t.color, 2, 14);
        }
      }

      // Enemies
      for (const e of enemies) {
        circle(ctx, e.x, e.y, e.r, e.slow > 0 ? '#a8e8ff' : e.color, { blur: 10 });
        if (e.heals) ring(ctx, e.x, e.y, 70, 'rgba(199,125,255,.18)', 1);
        bar(ctx, e.x - e.r, e.y - e.r - 7, e.r * 2, 3, e.hp / e.maxHp, e.hp / e.maxHp > 0.4 ? api.colors.ok : api.colors.danger);
      }

      for (const p of projectiles) circle(ctx, p.x, p.y, 4, p.color, { blur: 10 });

      // Toolbar
      ctx.fillStyle = 'rgba(0,0,0,.5)';
      ctx.fillRect(0, 0, api.W, 50);
      let tx = 14;
      for (let i = 0; i < TOWERS.length; i++) {
        const t = TOWERS[i];
        const active = i === selectedType;
        roundRect(ctx, tx, 8, 128, 34, 6);
        ctx.fillStyle = active ? 'rgba(255,255,255,.12)' : 'rgba(255,255,255,.04)';
        ctx.fill();
        ctx.strokeStyle = active ? t.color : 'rgba(255,255,255,.12)';
        ctx.lineWidth = active ? 2 : 1;
        ctx.stroke();
        text(ctx, `${i + 1} ${t.name}`, tx + 10, 20, { size: 12, align: 'left', color: t.color });
        text(ctx, `$${t.cost}`, tx + 10, 34, { size: 11, align: 'left', color: money >= t.cost ? api.colors.text : api.colors.danger });
        tx += 136;
      }
      text(ctx, `$${money}`, api.W - 16, 18, { size: 16, align: 'right', color: api.colors.gold });
      text(ctx, `♥ ${lives}   Wave ${wave}`, api.W - 16, 36, { size: 12, align: 'right', color: api.colors.text });

      if (!waveActive && !ended) {
        text(ctx, api.touch ? 'TAP WAVE TO START' : 'PRESS SPACE TO START THE WAVE', api.W / 2, api.H - 20, { size: 14, color: api.colors.n3, blur: 12 });
      }
      if (selectedTower) {
        text(ctx, `Click again to upgrade ($${Math.round(selectedTower.cost * 0.8 * selectedTower.level)}) — Lv ${selectedTower.level}`,
          api.W / 2, api.H - 40, { size: 12, color: api.colors.dim });
      }
    },
  };
}
