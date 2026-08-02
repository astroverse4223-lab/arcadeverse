/* ArcadeVerse landing page: animated backdrop, playable demo, live release data. */

(() => {
  'use strict';

  /**
   * The repository these downloads come from.
   *
   * This used to be inferred from the hostname, which only worked on
   * github.io — anywhere else (Railway, a custom domain, localhost) the
   * download links kept the OWNER/REPO placeholder and 404'd. It is a public
   * repo, so naming it outright is both simpler and host independent.
   */
  const SLUG = document.documentElement.dataset.repoSlug || 'astroverse4223-lab/arcadeverse';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------ *
   * Animated backdrop                                                   *
   * ------------------------------------------------------------------ */

  const canvas = document.getElementById('bg');
  const ctx = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  let dpr = 1;
  let stars = [];
  let t = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars = Array.from({ length: Math.round((W * H) / 14000) }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      z: 0.2 + Math.random() * 0.8,
      s: 0.6 + Math.random() * 1.8,
      p: Math.random() * Math.PI * 2,
    }));
  }
  resize();
  window.addEventListener('resize', resize);

  function drawBackdrop(dt) {
    ctx.clearRect(0, 0, W, H);

    // Nebula wash
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,229,255,0.09)');
    g.addColorStop(0.55, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(255,47,208,0.10)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Stars
    for (const s of stars) {
      s.p += dt * 1.6 * s.z;
      s.y += dt * 6 * s.z;
      if (s.y > H) { s.y = -2; s.x = Math.random() * W; }
      ctx.globalAlpha = 0.25 + Math.sin(s.p) * 0.3 + s.z * 0.25;
      ctx.fillStyle = s.z > 0.85 ? '#00e5ff' : '#ffffff';
      ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;

    // Perspective grid along the bottom
    const horizon = H * 0.72;
    ctx.strokeStyle = 'rgba(0,229,255,0.20)';
    ctx.lineWidth = 1;
    const offset = (t * 0.35) % 1;
    for (let i = 0; i < 16; i++) {
      const k = (i + offset) / 16;
      const y = horizon + (H - horizon) * k * k;
      ctx.globalAlpha = Math.max(0, 0.35 - k * 0.3);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.14;
    ctx.strokeStyle = 'rgba(255,47,208,0.6)';
    for (let i = -14; i <= 14; i++) {
      const x = W / 2 + i * (W / 14) * 0.8;
      ctx.beginPath();
      ctx.moveTo(W / 2, horizon);
      ctx.lineTo(x * 2 - W / 2, H);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Cabinet demo — a tiny self-playing snake                            *
   * ------------------------------------------------------------------ */

  const demo = document.getElementById('demo');
  const dctx = demo && demo.getContext('2d');
  const CELL = 16;
  const COLS = Math.floor(320 / CELL);
  const ROWS = Math.floor(240 / CELL);
  // Seeded with a body so the cabinet never looks empty on first paint.
  let snake = Array.from({ length: 9 }, (_, i) => ({ x: 9 - i, y: 7 }));
  let dir = { x: 1, y: 0 };
  let food = { x: 12, y: 7 };
  let stepAcc = 0;

  function demoStep() {
    // Greedy chase with a self-collision guard — good enough to look alive.
    const head = snake[0];
    const options = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]
      .filter((d) => !(d.x === -dir.x && d.y === -dir.y))
      .filter((d) => {
        const nx = (head.x + d.x + COLS) % COLS;
        const ny = (head.y + d.y + ROWS) % ROWS;
        return !snake.some((s, i) => i < snake.length - 1 && s.x === nx && s.y === ny);
      })
      .sort((a, b) => {
        const da = Math.hypot(head.x + a.x - food.x, head.y + a.y - food.y);
        const db = Math.hypot(head.x + b.x - food.x, head.y + b.y - food.y);
        return da - db;
      });
    if (options.length) dir = options[0];

    const nx = (head.x + dir.x + COLS) % COLS;
    const ny = (head.y + dir.y + ROWS) % ROWS;
    snake.unshift({ x: nx, y: ny });

    if (nx === food.x && ny === food.y) {
      food = { x: Math.floor(Math.random() * COLS), y: Math.floor(Math.random() * ROWS) };
      if (snake.length > 26) snake.length = 26;
    } else snake.pop();
  }

  function drawDemo() {
    if (!dctx) return;
    dctx.fillStyle = '#04030c';
    dctx.fillRect(0, 0, 320, 240);

    dctx.strokeStyle = 'rgba(255,255,255,0.045)';
    dctx.lineWidth = 1;
    for (let x = 0; x <= COLS; x++) {
      dctx.beginPath();
      dctx.moveTo(x * CELL + 0.5, 0);
      dctx.lineTo(x * CELL + 0.5, 240);
      dctx.stroke();
    }
    for (let y = 0; y <= ROWS; y++) {
      dctx.beginPath();
      dctx.moveTo(0, y * CELL + 0.5);
      dctx.lineTo(320, y * CELL + 0.5);
      dctx.stroke();
    }

    dctx.save();
    dctx.shadowColor = '#ff5f9e';
    dctx.shadowBlur = 14;
    dctx.fillStyle = '#ff5f9e';
    dctx.beginPath();
    dctx.arc(food.x * CELL + CELL / 2, food.y * CELL + CELL / 2, CELL * 0.32, 0, Math.PI * 2);
    dctx.fill();
    dctx.restore();

    snake.forEach((s, i) => {
      const k = i / Math.max(1, snake.length - 1);
      dctx.save();
      dctx.shadowColor = '#34e5a1';
      dctx.shadowBlur = i === 0 ? 16 : 5;
      dctx.fillStyle = `rgb(${52 - k * 20}, ${229 - k * 90}, ${161 - k * 60})`;
      const inset = i === 0 ? 1.5 : 2.5;
      dctx.fillRect(s.x * CELL + inset, s.y * CELL + inset, CELL - inset * 2, CELL - inset * 2);
      dctx.restore();
    });
  }

  /* ------------------------------------------------------------------ *
   * Loop                                                                *
   * ------------------------------------------------------------------ */

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;

    drawBackdrop(dt);

    stepAcc += dt;
    if (stepAcc > 0.12) {
      stepAcc = 0;
      demoStep();
      drawDemo();
    }
  }
  // Paint once up front so the cabinet is never blank before the first step.
  drawBackdrop(0);
  drawDemo();
  if (!reduceMotion) requestAnimationFrame(frame);

  /* ------------------------------------------------------------------ *
   * Game grid                                                           *
   * ------------------------------------------------------------------ */

  const GAMES = [
    ['Neon Serpent', '🐍', 'arcade', 7, '#0b3d2e', '#04120d', '#34e5a1'],
    ['Flap Rush', '🐤', 'arcade', 6, '#1b4a6b', '#071824', '#ffd93d'],
    ['Maze Escape', '🧭', 'puzzle', 6, '#2b2160', '#0d0a24', '#8b7bff'],
    ['Chomp Chase', '🟡', 'arcade', 5, '#1a1a5e', '#06061f', '#ffe066'],
    ['Neon Breaker', '🧱', 'arcade', 5, '#4a1b5e', '#170822', '#ff5fd2'],
    ['Star Lancer', '🚀', 'action', 4, '#12224f', '#040914', '#7aa6ff'],
    ['Belt Runner', '☄️', 'action', 3, '#1c1c34', '#06060f', '#c0c8e8'],
    ['Block Cascade', '🧊', 'puzzle', 5, '#123a4a', '#04141b', '#6fe8ff'],
    ['Frog Crossing', '🐸', 'arcade', 5, '#1d4a22', '#08170a', '#7dff9e'],
    ['Volt Pong', '🏓', 'arcade', 4, '#0f3b3b', '#041414', '#5cffd6'],
    ['Brick Crusher', '💥', 'arcade', 3, '#5e2a12', '#1d0c05', '#ff9f45'],
    ['Sky Hopper', '🦘', 'arcade', 3, '#243a75', '#0a1029', '#9db4ff'],
    ['Memory Match', '🃏', 'brain', 6, '#3d2350', '#140b1c', '#d79bff'],
    ['Signal Sequence', '🎵', 'brain', 4, '#123f2c', '#04160f', '#63e6a0'],
    ['Mine Grid', '💣', 'puzzle', 6, '#3a3a45', '#111116', '#cfd6e4'],
    ['2048 Fusion', '🔢', 'puzzle', 4, '#5a4726', '#1c150a', '#ffd166'],
    ['Mole Mayhem', '🔨', 'casual', 3, '#4a3418', '#171008', '#ffb03a'],
    ['Colour Reflex', '🎯', 'brain', 3, '#0f3550', '#04121c', '#4dd2ff'],
    ['Neon Runner', '🏃', 'action', 3, '#3d1250', '#12061c', '#ff6fd8'],
    ['Fruit Slice', '🍉', 'casual', 3, '#4a1230', '#170610', '#ff5f9e'],
    ['Tank Battle', '🛡️', 'action', 3, '#2c3a1c', '#0d1208', '#a8d94a'],
    ['Dodge Storm', '⚡', 'action', 3, '#3a1240', '#120616', '#e07bff'],
    ['Zombie Survival', '🧟', 'action', 3, '#2a3320', '#0b0f07', '#9ed36a'],
    ['Tower Defense', '🏰', 'puzzle', 3, '#1f3348', '#080f16', '#7fb8ff'],
    ['Type Storm', '⌨️', 'brain', 4, '#1a2c4a', '#060c16', '#82b4ff'],
    ['Math Rush', '➗', 'brain', 3, '#3d2a12', '#150e06', '#ffc14d'],
    ['Memory Path', '🧠', 'brain', 3, '#28204f', '#0c0a1c', '#a99bff'],
    ['Laser Dodge', '🔺', 'action', 3, '#4a1020', '#16050a', '#ff5471'],
    ['Gravity Shift', '🌀', 'puzzle', 3, '#182a52', '#070c1a', '#8fd6ff'],
    ['Pixel Golf', '⛳', 'casual', 3, '#16401f', '#061308', '#8bff6a'],
  ];

  const grid = document.getElementById('game-grid');
  if (grid) {
    grid.innerHTML = GAMES.map(([name, emoji, cat, modes, g1, g2, tint]) => `
      <article class="game" style="--g1:${g1};--g2:${g2};--tint:${tint}">
        <div class="art"><span>${emoji}</span></div>
        <div class="body">
          <div class="nm">${name}</div>
          <div class="md">${cat} · ${modes} modes</div>
        </div>
      </article>`).join('');
  }

  /* ------------------------------------------------------------------ *
   * Live release data                                                   *
   * ------------------------------------------------------------------ */

  const fmtSize = (bytes) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;

  async function loadRelease() {
    const metaNode = document.getElementById('release-meta');
    if (!SLUG) {
      metaNode.textContent = 'Downloads are published on the GitHub releases page.';
      return;
    }
    try {
      const res = await fetch(`https://api.github.com/repos/${SLUG}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rel = await res.json();

      const installer = rel.assets.find((a) => /Setup.*\.exe$/i.test(a.name));
      const portable = rel.assets.find((a) => /\.exe$/i.test(a.name) && !/Setup/i.test(a.name));

      const setLink = (id, subId, asset, fallbackSub) => {
        const el = document.getElementById(id);
        const sub = document.getElementById(subId);
        if (asset) {
          el.href = asset.browser_download_url;
          sub.textContent = `${fallbackSub} · ${fmtSize(asset.size)}`;
        } else {
          el.href = rel.html_url;
        }
      };
      setLink('dl-installer', 'dl-installer-sub', installer, 'Installer');
      setLink('dl-portable', 'dl-portable-sub', portable, 'No install needed');

      const date = new Date(rel.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
      const downloads = rel.assets.reduce((n, a) => n + a.download_count, 0);
      metaNode.textContent = `${rel.tag_name} · released ${date}${downloads ? ` · ${downloads.toLocaleString()} downloads` : ''} · Windows 10/11 64-bit`;
    } catch (err) {
      metaNode.textContent = 'Latest builds are on the GitHub releases page.';
    }
  }
  loadRelease();

  /* A fork stamped by the Pages workflow retargets its own links. */
  if (SLUG !== 'astroverse4223-lab/arcadeverse') {
    for (const a of document.querySelectorAll('a[href*="astroverse4223-lab/arcadeverse"]')) {
      a.href = a.href.replace('astroverse4223-lab/arcadeverse', SLUG);
    }
  }
})();
