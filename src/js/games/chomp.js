/**
 * Chomp Chase — a legally distinct maze-muncher with four distinct ghost
 * personalities, power pellets, procedural mazes and a boss ghost.
 */

import { text, circle, roundRect, ring } from '../engine/draw.js';
import { bump } from '../systems/achievements.js';
import { clamp, rand, randInt, chance, pick, shuffle, TAU, currentSeason } from '../core/util.js';

export const config = { width: 900, height: 660, music: 'arcade-fever',
  touch: { pad: 'dpad', swipe: true, hint: 'Swipe or use the pad to turn' },
};

const CLASSIC = [
  '###########################',
  '#............#............#',
  '#.####.#####.#.#####.####.#',
  '#o####.#####.#.#####.####o#',
  '#.####.#####.#.#####.####.#',
  '#.........................#',
  '#.####.##.#######.##.####.#',
  '#.####.##.#######.##.####.#',
  '#......##....#....##......#',
  '######.##### # #####.######',
  '     #.##### # #####.#     ',
  '     #.##         ##.#     ',
  '     #.## ### ### ##.#     ',
  '######.## #     # ##.######',
  '..........#     #..........',
  '######.## #     # ##.######',
  '     #.## ####### ##.#     ',
  '     #.##         ##.#     ',
  '     #.## ####### ##.#     ',
  '######.## ####### ##.######',
  '#............#............#',
  '#.####.#####.#.#####.####.#',
  '#o..##.......P.......##..o#',
  '###.##.##.#######.##.##.###',
  '#......##....#....##......#',
  '#.##########.#.##########.#',
  '#.........................#',
  '###########################',
];

const GHOSTS = [
  { id: 'chaser', color: '#ff4d5e', name: 'Blaze' },
  { id: 'ambusher', color: '#ffb3de', name: 'Pinky' },
  { id: 'flanker', color: '#4dd2ff', name: 'Inky' },
  { id: 'wanderer', color: '#ffb03a', name: 'Clyde' },
  { id: 'chaser', color: '#b4ff39', name: 'Zest' },
  { id: 'ambusher', color: '#c77dff', name: 'Violet' },
];

export function create(api) {
  const seasonal = api.mode === 'seasonal';
  const season = currentSeason();
  const ghostCount = api.mode === 'swarm' ? 6 : 4;
  const isBoss = api.mode === 'boss';

  let map, cols, rows, cell, ox, oy;
  let player, ghosts, pellets, powerPellets, fruits, boss;
  let level, lives, frightened, frightenedTime, ghostsEaten, chainThisPellet;
  let modeTimer, scatterMode, readyTimer, deathTimer;
  let levelToken = 0;
  let door = { x: 0, y: 0 };

  level = 1;
  lives = 3;
  buildLevel();

  function buildLevel() {
    levelToken++;
    const usesClassic = api.mode === 'classic' && level === 1;
    map = usesClassic ? CLASSIC.map((r) => r.split('')) : generateMaze(21, 21, level);
    rows = map.length;
    cols = map[0].length;

    cell = Math.floor(Math.min((api.W - 40) / cols, (api.H - 70) / rows));
    ox = (api.W - cols * cell) / 2;
    oy = (api.H - rows * cell) / 2 + 12;

    pellets = new Set();
    powerPellets = new Set();
    let spawn = { x: 1, y: 1 };

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const ch = map[y][x];
        if (ch === '.') pellets.add(key(x, y));
        else if (ch === 'o') powerPellets.add(key(x, y));
        else if (ch === 'P') spawn = { x, y };
      }
    }
    if (!pellets.size) {
      for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) if (map[y][x] !== '#') pellets.add(key(x, y));
    }

    player = { x: spawn.x, y: spawn.y, px: spawn.x, py: spawn.y, dir: [0, 0], want: [0, 0], speed: 6.2, mouth: 0 };

    const home = { x: Math.floor(cols / 2), y: Math.floor(rows / 2) };
    // Ghosts emerge here; 'eaten' ghosts also return here rather than into the
    // box, so they never have to path their own way back out.
    door = { x: Math.floor(cols / 2), y: Math.floor(rows / 2) - 2 };
    ghosts = GHOSTS.slice(0, ghostCount).map((g, i) => ({
      ...g,
      x: home.x + (i % 2 ? 1 : -1),
      y: home.y + (i > 1 ? 1 : 0),
      px: home.x, py: home.y,
      dir: [0, -1],
      speed: 5.1 + level * 0.15 - api.assist * 0.4,
      state: 'house',
      release: 1.4 + i * 1.6,
      home,
    }));

    boss = isBoss ? { x: home.x, y: home.y - 2, px: home.x, py: home.y - 2, hp: 3 + level, speed: 3.4 + level * 0.2, charge: 0, size: 2 } : null;

    fruits = [];
    frightened = false;
    frightenedTime = 0;
    ghostsEaten = 0;
    modeTimer = 0;
    scatterMode = true;
    readyTimer = 1.6;
    deathTimer = 0;

    api.setStat('Level', level);
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
  }

  // Function declarations, not consts: buildLevel() runs during create(),
  // before this point in the body would have been evaluated.
  function key(x, y) { return `${x},${y}`; }
  function wall(x, y) {
    if (y < 0 || y >= rows) return true;
    const wrapped = ((x % cols) + cols) % cols;
    return map[y][wrapped] === '#';
  }
  function wrapX(x) { return ((x % cols) + cols) % cols; }

  function tileCentre(x, y) {
    return { cx: ox + x * cell + cell / 2, cy: oy + y * cell + cell / 2 };
  }

  /* ---------------- movement ---------------- */

  /** Snap an entity's logical cell to its float position. */
  function syncCell(entity) {
    entity.x = wrapX(Math.round(entity.px));
    entity.y = Math.round(entity.py);
  }

  /**
   * Decide the direction at a cell centre: take the buffered turn if the way is
   * clear, otherwise carry on, otherwise stop against the wall.
   */
  function decideDirection(entity) {
    syncCell(entity);
    const want = entity.want;
    if (want && (want[0] || want[1]) && !wall(entity.x + want[0], entity.y + want[1])) {
      entity.dir = [want[0], want[1]];
    }
    if (wall(entity.x + entity.dir[0], entity.y + entity.dir[1])) entity.dir = [0, 0];
  }

  /**
   * Grid movement, stepping centre to centre.
   *
   * The previous version asked "am I within 0.06 of a centre?" each frame, but
   * an entity covers ~0.10 cells per frame at 60 Hz, so it steps straight over
   * junctions and the test almost never fires — turning silently stops working.
   * (It happened to pass at 144 Hz, which is why it looked fine in testing.)
   * Now we consume the frame's travel in centre-to-centre segments, so a
   * junction can never be skipped no matter the speed or frame rate.
   *
   * @param {(e: object) => void} [onCentre] called each time a centre is reached
   */
  function gridMove(entity, dt, speed, onCentre) {
    let remaining = Math.max(0, speed * dt);
    let guard = 0;
    // Eating the last pellet rebuilds the level mid-loop; stop touching the
    // entity we were given once that happens.
    const token = levelToken;

    if (!entity.dir[0] && !entity.dir[1]) {
      decideDirection(entity);
      if (!entity.dir[0] && !entity.dir[1]) return;
    }

    while (remaining > 1e-9 && guard++ < 32) {
      const [dx, dy] = entity.dir;
      if (!dx && !dy) break;

      // Entities always travel one axis at a time, so the next centre is simply
      // the next integer along that axis.
      const pos = dx ? entity.px : entity.py;
      const target = (dx > 0 || dy > 0) ? Math.floor(pos + 1e-9) + 1 : Math.ceil(pos - 1e-9) - 1;
      const step = Math.abs(target - pos);

      if (remaining < step) {
        entity.px += dx * remaining;
        entity.py += dy * remaining;
        remaining = 0;
        break;
      }

      // Land exactly on the centre, then choose where to go from there.
      if (dx) entity.px = target; else entity.py = target;
      remaining -= step;

      // Side tunnels.
      if (entity.px < 0) entity.px = cols - 1;
      else if (entity.px > cols - 1) entity.px = 0;

      syncCell(entity);
      onCentre?.(entity);
      if (levelToken !== token) return;
      decideDirection(entity);
    }

    syncCell(entity);
  }

  /** Reversing is always legal and should feel instant, not wait for a centre. */
  function tryReverse(entity, want) {
    if (!want) return false;
    if (want[0] === -entity.dir[0] && want[1] === -entity.dir[1] && (entity.dir[0] || entity.dir[1])) {
      entity.dir = [want[0], want[1]];
      return true;
    }
    return false;
  }

  function ghostTarget(g) {
    if (g.state === 'eaten') return door;
    if (frightened) return { x: randInt(cols), y: randInt(rows) };
    if (scatterMode) {
      const corners = [{ x: cols - 2, y: 1 }, { x: 1, y: 1 }, { x: cols - 2, y: rows - 2 }, { x: 1, y: rows - 2 }];
      return corners[GHOSTS.indexOf(GHOSTS.find((x) => x.name === g.name)) % 4];
    }
    switch (g.id) {
      case 'chaser':
        return { x: player.x, y: player.y };
      case 'ambusher':
        return { x: wrapX(player.x + player.dir[0] * 4), y: clamp(player.y + player.dir[1] * 4, 0, rows - 1) };
      case 'flanker': {
        const lead = { x: player.x + player.dir[0] * 2, y: player.y + player.dir[1] * 2 };
        const blaze = ghosts[0] || g;
        return { x: wrapX(lead.x * 2 - blaze.x), y: clamp(lead.y * 2 - blaze.y, 0, rows - 1) };
      }
      default: {
        const d = Math.hypot(g.x - player.x, g.y - player.y);
        return d > 7 ? { x: player.x, y: player.y } : { x: 1, y: rows - 2 };
      }
    }
  }

  function steerGhost(g) {
    const target = ghostTarget(g);
    const options = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
      if (dx === -g.dir[0] && dy === -g.dir[1] && (g.dir[0] || g.dir[1])) return false; // no reversing
      return !wall(g.x + dx, g.y + dy);
    });
    if (!options.length) { g.dir = [-g.dir[0], -g.dir[1]]; return; }
    options.sort((a, b) =>
      Math.hypot(wrapX(g.x + a[0]) - target.x, g.y + a[1] - target.y) -
      Math.hypot(wrapX(g.x + b[0]) - target.x, g.y + b[1] - target.y));
    g.dir = frightened && chance(0.4) ? pick(options) : options[0];
  }

  /* ---------------- events ---------------- */

  function eatPellet() {
    const k = key(player.x, player.y);
    if (pellets.delete(k)) {
      api.addScore(10);
      api.comboHit();
      api.sfx('blip');
      const { cx, cy } = tileCentre(player.x, player.y);
      api.particles.burst(cx, cy, 3, { color: '#ffe066', speedMax: 60, life: 0.3 });
      if (pellets.size === 0 && powerPellets.size === 0) nextLevel();
      else if (pellets.size % 40 === 0) spawnFruit();
    }
    if (powerPellets.delete(k)) {
      frightened = true;
      frightenedTime = Math.max(4, 9 - level * 0.5);
      chainThisPellet = 0;
      api.addScore(50);
      api.sfx('powerup');
      api.flash('rgba(80,140,255,.35)');
      for (const g of ghosts) if (g.state === 'normal') g.state = 'frightened';
      if (pellets.size === 0) nextLevel();
    }

    const fruitIndex = fruits.findIndex((f) => f.x === player.x && f.y === player.y);
    if (fruitIndex >= 0) {
      const f = fruits[fruitIndex];
      fruits.splice(fruitIndex, 1);
      api.addScore(f.value);
      api.sfx('gem');
      const { cx, cy } = tileCentre(f.x, f.y);
      api.float(`+${f.value}`, cx, cy, '#ffd166');
    }
  }

  function spawnFruit() {
    const open = [];
    for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) if (map[y][x] !== '#') open.push({ x, y });
    if (!open.length) return;
    const spot = pick(open);
    const set = seasonal && season === 'halloween' ? ['🎃', '👻', '🦇'] : seasonal && season === 'christmas' ? ['🎁', '🍬', '⭐'] : ['🍒', '🍓', '🍊', '🍎', '🍇'];
    fruits.push({ ...spot, glyph: pick(set), value: 100 * level, life: 9 });
  }

  function nextLevel() {
    level++;
    api.addScore(1000);
    api.sfx('win');
    api.particles.burst(api.W / 2, api.H / 2, 60, { color: [api.colors.n1, api.colors.n3], speedMax: 340, glow: true, life: 1 });
    buildLevel();
  }

  function loseLife() {
    lives--;
    api.tookDamage();
    api.sfx('death');
    api.shake(2);
    api.setStat('Lives', '♥'.repeat(Math.max(0, lives)));
    if (lives <= 0) {
      api.gameOver({ extra: { Level: level } });
    } else {
      deathTimer = 1.4;
    }
  }

  function respawn() {
    const spawn = { x: Math.floor(cols / 2), y: rows - 6 };
    let found = null;
    for (let y = rows - 2; y > 1 && !found; y--) {
      for (let x = 1; x < cols - 1; x++) if (map[y][x] !== '#') { found = { x, y }; break; }
    }
    const s = found || spawn;
    player.px = player.x = s.x;
    player.py = player.y = s.y;
    player.dir = [0, 0];
    player.want = [0, 0];
    for (const g of ghosts) {
      g.px = g.x = g.home.x;
      g.py = g.y = g.home.y;
      g.state = 'house';
      g.release = 1 + Math.random() * 2;
    }
    readyTimer = 1.2;
  }

  return {
    update(dt) {
      if (readyTimer > 0) { readyTimer -= dt; return; }
      if (deathTimer > 0) {
        deathTimer -= dt;
        if (deathTimer <= 0) respawn();
        return;
      }

      if (api.input.pressed('up') || api.input.down('up')) player.want = [0, -1];
      else if (api.input.pressed('down') || api.input.down('down')) player.want = [0, 1];
      else if (api.input.pressed('left') || api.input.down('left')) player.want = [-1, 0];
      else if (api.input.pressed('right') || api.input.down('right')) player.want = [1, 0];

      // A 180° turn is legal anywhere, so apply it without waiting for a centre.
      tryReverse(player, player.want);

      const speed = player.speed + level * 0.12;
      gridMove(player, dt, frightened ? speed * 1.05 : speed, eatPellet);
      player.mouth += dt * 12;
      eatPellet();

      // Scatter/chase alternation keeps ghosts from being relentless.
      modeTimer += dt;
      if (scatterMode && modeTimer > 6) { scatterMode = false; modeTimer = 0; }
      else if (!scatterMode && modeTimer > 20) { scatterMode = true; modeTimer = 0; }

      if (frightened) {
        frightenedTime -= dt;
        if (frightenedTime <= 0) {
          frightened = false;
          for (const g of ghosts) if (g.state === 'frightened') g.state = 'normal';
        }
      }

      for (const g of ghosts) {
        if (g.state === 'house') {
          g.release -= dt;
          if (g.release <= 0) {
            g.state = 'normal';
            g.px = g.x = door.x;
            g.py = g.y = door.y;
            g.dir = [0, -1];      // step out through the door
          }
          continue;
        }
        const gs = g.state === 'eaten' ? g.speed * 2.1 : frightened ? g.speed * 0.55 : g.speed;
        // Ghosts pick their next turn at every centre they pass through.
        g.want = null;
        gridMove(g, dt, gs, steerGhost);

        if (g.state === 'eaten' && Math.hypot(g.x - door.x, g.y - door.y) < 1) {
          g.state = 'normal';
        }

        if (Math.hypot(g.px - player.px, g.py - player.py) < 0.72) {
          if (g.state === 'eaten') continue;
          if (frightened) {
            g.state = 'eaten';
            ghostsEaten++;
            chainThisPellet++;
            const value = 200 * 2 ** (chainThisPellet - 1);
            api.addScore(value);
            api.sfx('eat');
            const { cx, cy } = tileCentre(g.x, g.y);
            api.float(`+${value}`, cx, cy, '#7dfce0');
            api.particles.burst(cx, cy, 20, { color: g.color, speedMax: 180, glow: true });
            if (chainThisPellet >= 4) bump('chompQuad');
          } else {
            loseLife();
            return;
          }
        }
      }

      if (boss) {
        boss.charge += dt;
        const dx = Math.sign(player.px - boss.px);
        const dy = Math.sign(player.py - boss.py);
        const bs = boss.speed * (boss.charge > 4 ? 2.2 : 1);
        if (Math.abs(player.px - boss.px) > Math.abs(player.py - boss.py)) boss.px += dx * bs * dt;
        else boss.py += dy * bs * dt;
        if (boss.charge > 5.5) boss.charge = 0;
        if (Math.hypot(boss.px - player.px, boss.py - player.py) < 1.3) {
          if (frightened) {
            boss.hp--;
            api.addScore(1500);
            api.sfx('bigExplosion');
            api.shake(3);
            boss.px = boss.x = Math.floor(cols / 2);
            boss.py = boss.y = 2;
            if (boss.hp <= 0) { boss = null; api.addScore(5000); nextLevel(); }
          } else { loseLife(); return; }
        }
      }

      for (const f of fruits) f.life -= dt;
      fruits = fruits.filter((f) => f.life > 0);

      api.musicIntensity(frightened ? 1.3 : 0.85);
      api.setStat('Pellets', pellets.size + powerPellets.size);
    },

    draw(ctx) {
      ctx.fillStyle = '#04030e';
      ctx.fillRect(0, 0, api.W, api.H);

      // Maze
      const wallColor = seasonal && season === 'halloween' ? '#7b2d8e' : seasonal && season === 'christmas' ? '#2b6ea8' : api.colors.n1;
      ctx.save();
      ctx.strokeStyle = wallColor;
      ctx.lineWidth = Math.max(2, cell * 0.14);
      ctx.shadowColor = wallColor;
      ctx.shadowBlur = 10;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          if (map[y][x] !== '#') continue;
          const px = ox + x * cell;
          const py = oy + y * cell;
          // Draw edges only where a wall meets open space — gives the classic outline look.
          if (!wall(x, y - 1)) segment(ctx, px, py, px + cell, py);
          if (!wall(x, y + 1)) segment(ctx, px, py + cell, px + cell, py + cell);
          if (!wall(x - 1, y)) segment(ctx, px, py, px, py + cell);
          if (!wall(x + 1, y)) segment(ctx, px + cell, py, px + cell, py + cell);
        }
      }
      ctx.restore();

      // Pellets
      ctx.fillStyle = '#ffe9a8';
      for (const k of pellets) {
        const [x, y] = k.split(',').map(Number);
        const { cx, cy } = tileCentre(x, y);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1.4, cell * 0.09), 0, TAU);
        ctx.fill();
      }
      for (const k of powerPellets) {
        const [x, y] = k.split(',').map(Number);
        const { cx, cy } = tileCentre(x, y);
        const pulse = 0.7 + Math.sin(api.elapsed * 6) * 0.3;
        circle(ctx, cx, cy, cell * 0.24 * pulse, '#fff3b0', { blur: 14 });
      }

      for (const f of fruits) {
        const { cx, cy } = tileCentre(f.x, f.y);
        text(ctx, f.glyph, cx, cy, { size: cell * 0.8 });
      }

      // Player
      const pc = { cx: ox + player.px * cell + cell / 2, cy: oy + player.py * cell + cell / 2 };
      const angle = Math.atan2(player.dir[1], player.dir[0]);
      const mouth = (Math.sin(player.mouth) * 0.5 + 0.5) * 0.9;
      ctx.save();
      ctx.translate(pc.cx, pc.cy);
      ctx.rotate(angle);
      ctx.fillStyle = '#ffe066';
      ctx.shadowColor = '#ffe066';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, cell * 0.44, mouth * 0.5, TAU - mouth * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Ghosts
      for (const g of ghosts) {
        const gc = { cx: ox + g.px * cell + cell / 2, cy: oy + g.py * cell + cell / 2 };
        drawGhost(ctx, gc.cx, gc.cy, cell * 0.42,
          g.state === 'eaten' ? null : frightened ? (frightenedTime < 2 && Math.floor(frightenedTime * 6) % 2 ? '#fff' : '#3b5bdb') : g.color,
          api.elapsed);
      }

      if (boss) {
        const bc = { cx: ox + boss.px * cell + cell / 2, cy: oy + boss.py * cell + cell / 2 };
        drawGhost(ctx, bc.cx, bc.cy, cell * 0.42 * boss.size, frightened ? '#3b5bdb' : '#ff2fd0', api.elapsed);
        text(ctx, `HP ${boss.hp}`, bc.cx, bc.cy - cell * 1.3, { size: 12, color: '#fff' });
      }

      if (readyTimer > 0) {
        text(ctx, readyTimer > 0.6 ? 'READY!' : 'GO!', api.W / 2, api.H / 2 + cell, { size: 32, color: api.colors.n3, blur: 20 });
      }
    },
  };
}

function segment(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawGhost(ctx, x, y, r, color, t) {
  if (color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(x, y - r * 0.15, r, Math.PI, 0);
    ctx.lineTo(x + r, y + r * 0.7);
    // wavy skirt
    const waves = 3;
    for (let i = 0; i < waves; i++) {
      const w = (r * 2) / waves;
      const sx = x + r - i * w;
      ctx.quadraticCurveTo(sx - w / 2, y + r * 0.7 + (i % 2 ? -r * 0.3 : r * 0.3), sx - w, y + r * 0.7);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // Eyes always render, even when the ghost is "eaten".
  const off = r * 0.34;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(x - off, y - r * 0.2, r * 0.26, r * 0.32, 0, 0, TAU);
  ctx.ellipse(x + off, y - r * 0.2, r * 0.26, r * 0.32, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#1a1a3a';
  const look = Math.sin(t * 2) * r * 0.08;
  ctx.beginPath();
  ctx.arc(x - off + look, y - r * 0.16, r * 0.13, 0, TAU);
  ctx.arc(x + off + look, y - r * 0.16, r * 0.13, 0, TAU);
  ctx.fill();
}

/* ------------------------------------------------------------------ *
 * Procedural maze — symmetric, pellet-filled, with a central house    *
 * ------------------------------------------------------------------ */

/**
 * Build a symmetric arcade maze.
 *
 * The previous version ran a DFS and then punched random holes, which produced
 * dead ends, sealed pockets and — because nothing guaranteed the ghost house
 * connected to anything — ghosts bricked into their own box. This builds the
 * maze the way an arcade maze is actually shaped: a full lattice of corridors,
 * then wall blocks merged in only where they do not disconnect the maze.
 * Every layout it returns is symmetric, fully connected, and has a way out of
 * the house.
 */
function generateMaze(w, h, level) {
  // Odd dimensions keep the lattice symmetric around the centre column.
  if (w % 2 === 0) w++;
  if (h % 2 === 0) h++;
  const half = Math.floor(w / 2);
  const grid = Array.from({ length: h }, () => new Array(w).fill('#'));

  // 1. Full corridor lattice: every odd row and odd column is open.
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (y % 2 === 1 || x % 2 === 1) grid[y][x] = '.';
    }
  }

  const cx = Math.floor(w / 2);
  const cy = Math.floor(h / 2);
  const houseCell = (x, y) => x >= cx - 2 && x <= cx + 2 && y >= cy - 1 && y <= cy + 1;
  const doorCell = (x, y) => x === cx && y === cy - 2;

  // 2. Thicken the walls: close corridor cells to merge neighbouring blocks,
  //    but only when the maze stays fully connected.
  const attempts = 90 + level * 8;
  for (let i = 0; i < attempts; i++) {
    const x = randInt(1, half - 1);
    const y = randInt(1, h - 2);
    if (grid[y][x] === '#') continue;
    if (houseCell(x, y) || doorCell(x, y)) continue;
    // Only close a cell that joins two wall blocks, so corridors stay walkable.
    const horizontalWall = grid[y][x - 1] === '#' && grid[y][x + 1] === '#';
    const verticalWall = grid[y - 1]?.[x] === '#' && grid[y + 1]?.[x] === '#';
    if (!horizontalWall && !verticalWall) continue;

    grid[y][x] = '#';
    mirror(grid, w, h, half);
    if (!fullyConnected(grid, w, h)) {
      grid[y][x] = '.';        // undo: that cut the maze in two
      mirror(grid, w, h, half);
    }
  }

  mirror(grid, w, h, half);

  // 3. Ghost house with a real door, and a corridor leading away from it.
  for (let y = cy - 1; y <= cy + 1; y++) {
    for (let x = cx - 2; x <= cx + 2; x++) grid[y][x] = ' ';
  }
  grid[cy - 2][cx] = ' ';
  for (let y = cy - 3; y >= 1; y--) {
    if (grid[y][cx] === '.') break;
    grid[y][cx] = '.';
  }

  // 4. Side tunnels on the house row.
  grid[cy][0] = '.';
  grid[cy][w - 1] = '.';

  // 5. Player start below the house, with a guaranteed path to it.
  const startY = Math.min(h - 2, cy + 3);
  for (let y = cy + 2; y <= startY; y++) {
    if (grid[y][cx] === '#') grid[y][cx] = '.';
  }
  grid[startY][cx] = 'P';

  // 6. Power pellets in the corners, on cells that exist.
  for (const [px, py] of [[1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2]]) {
    if (grid[py][px] !== '#') grid[py][px] = 'o';
  }

  // 7. Anything still unreachable becomes wall, so the level is completable.
  pruneUnreachable(grid, w, h, cx, startY);

  return grid;
}

function mirror(grid, w, h, half) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < half; x++) grid[y][w - 1 - x] = grid[y][x];
  }
}

/** Flood fill from the first open cell; true when it reaches every open cell. */
function fullyConnected(grid, w, h) {
  let start = null;
  let open = 0;
  for (let y = 1; y < h - 1 && !start; y++) {
    for (let x = 1; x < w - 1; x++) if (grid[y][x] !== '#') { start = { x, y }; break; }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (grid[y][x] !== '#') open++;
  if (!start) return false;
  return floodFill(grid, w, h, start.x, start.y).size === open;
}

function floodFill(grid, w, h, sx, sy) {
  const seen = new Set([`${sx},${sy}`]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ((x + dx) % w + w) % w;   // side tunnels wrap
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      if (grid[ny][nx] === '#') continue;
      const k = `${nx},${ny}`;
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  return seen;
}

/** Wall off any pellet the player could never reach, so a level can be cleared. */
function pruneUnreachable(grid, w, h, startX, startY) {
  const reachable = floodFill(grid, w, h, startX, startY);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (grid[y][x] === '#') continue;
      if (!reachable.has(`${x},${y}`)) grid[y][x] = '#';
    }
  }
}
