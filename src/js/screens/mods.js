/**
 * Mod browser and the drag-and-drop game editor.
 *
 * Mods live in the app's userData/mods folder and are described by a mod.json
 * manifest. They can supply themes, sound packs, challenge packs, sprite packs
 * and simple games built with the editor's block format.
 */

import { el, clear, formatNumber, uid } from '../core/util.js';
import { state, touch } from '../core/store.js';
import { screen, sectionTitle, emptyState, modal, closeModal, confirmDialog, promptDialog } from '../ui/common.js';
import { toast } from '../core/fx.js';
import { sfx } from '../core/audio.js';
import { bump, evaluateAchievements } from '../systems/achievements.js';
import { refresh, go } from '../ui/router.js';

const MANIFEST_EXAMPLE = `{
  "id": "my-first-mod",
  "name": "My First Mod",
  "author": "You",
  "version": "1.0.0",
  "description": "A theme and a sound pack.",
  "type": "theme",
  "theme": {
    "bg-0": "#101018",
    "neon-1": "#ff7edb",
    "neon-2": "#36f9f6",
    "neon-3": "#fede5d"
  }
}`;

export function modsScreen() {
  const list = el('div');

  async function load() {
    clear(list);
    if (!window.arcade?.mods) {
      list.appendChild(emptyState('🧩', 'Mods need the desktop app', 'Run ArcadeVerse as a desktop application to browse installed mods.'));
      return;
    }
    list.appendChild(el('div.center', null, [el('div.spinner')]));
    const mods = await window.arcade.mods.list();
    clear(list);

    state.mods.installed = mods.map((m) => m.id);
    touch('mods');

    if (!mods.length) {
      list.appendChild(emptyState('📦', 'No mods installed', 'Drop a mod folder into your mods directory, or install one below.'));
      return;
    }

    for (const mod of mods) {
      const enabled = state.mods.enabled[mod.id] !== false;
      list.appendChild(el('div.card.mod-row', null, [
        el('div.mi', { text: mod.broken ? '⚠️' : iconFor(mod.type) }),
        el('div.body', null, [
          el('b', { text: mod.name || mod.id }),
          el('small', { text: mod.broken ? 'mod.json is missing or invalid' : `${mod.description || 'No description'} — by ${mod.author || 'unknown'} · v${mod.version || '?'}` }),
        ]),
        el('span.chip', { text: mod.type || 'unknown' }),
        el(`button.btn.small${enabled ? '.primary' : ''}`, {
          onclick: () => {
            state.mods.enabled[mod.id] = !enabled;
            touch('mods');
            sfx('toggle');
            applyMod(mod, !enabled);
            load();
          },
        }, [enabled ? 'Enabled' : 'Disabled']),
      ]));
    }
  }

  load();

  const body = [
    el('div.panel.panel-pad', null, [
      el('div.row', null, [
        el('div', { text: '🧩', style: { fontSize: '2.2rem' } }),
        el('div.grow', null, [
          el('h2', { text: 'Local mod browser' }),
          el('p.dim', { text: 'Mods are folders in your ArcadeVerse mods directory. Each needs a mod.json manifest. Themes, sound packs, challenge packs and editor-built games are supported.' }),
        ]),
      ]),
      el('div.row.wrap.mt', null, [
        el('button.btn.primary', {
          onclick: async () => {
            const res = await window.arcade?.mods?.install?.();
            if (res?.ok) {
              bump('modsInstalled');
              evaluateAchievements();
              toast({ title: 'Mod installed', body: res.folder, icon: '🧩' });
              load();
            }
          },
        }, ['📥 Install from folder…']),
        el('button.btn', { onclick: () => window.arcade?.mods?.open?.() }, ['📂 Open mods folder']),
        el('button.btn', { onclick: showManifestHelp }, ['📄 Manifest format']),
        el('button.btn', { onclick: () => go('editor') }, ['🛠️ Game editor']),
      ]),
    ]),

    sectionTitle('Installed'),
    list,

    sectionTitle('Your creations'),
    creationsPanel(),
  ];

  return screen('Mods', 'Themes, sound packs, challenge packs and community games', body);
}

function iconFor(type) {
  return { theme: '🎨', sound: '🔊', music: '🎵', sprites: '🖼️', challenges: '🎯', game: '🎮', skins: '👕' }[type] || '📦';
}

/** Apply a mod's declared theme variables directly to the document. */
function applyMod(mod, enabled) {
  if (mod.type !== 'theme' || !mod.theme) return;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(mod.theme)) {
    if (!/^[a-z0-9-]+$/i.test(key)) continue;
    if (enabled) root.style.setProperty(`--${key}`, value);
    else root.style.removeProperty(`--${key}`);
  }
  toast({ title: enabled ? `${mod.name} applied` : `${mod.name} disabled`, icon: '🎨' });
}

function showManifestHelp() {
  modal([
    el('h2', { text: 'mod.json format' }),
    el('p.dim.mt-sm', { text: 'Create a folder inside your mods directory containing a mod.json file:' }),
    el('pre.mono', {
      style: {
        marginTop: '14px', padding: '14px', background: 'rgba(0,0,0,.45)',
        borderRadius: '8px', fontSize: '.78rem', overflowX: 'auto', userSelect: 'text',
      },
      text: MANIFEST_EXAMPLE,
    }),
    el('p.dim.mt', { style: { fontSize: '.82rem' }, text: 'Supported types: theme, sound, music, sprites, challenges, game, skins. Theme mods override CSS variables live; game mods use the editor format below.' }),
    el('div.modal-actions', null, [el('button.btn.primary', { onclick: () => closeModal() }, ['Got it'])]),
  ], { wide: true });
}

function creationsPanel() {
  const games = state.editorGames || [];
  if (!games.length) return emptyState('🛠️', 'Nothing built yet', 'Use the game editor to make your own arcade game.');

  return el('div.game-grid', null, games.map((g) => el('div.card.interactive', {
    onclick: () => go('editor', { id: g.id }),
  }, [
    el('div.row', null, [
      el('div', { text: g.icon || '🎮', style: { fontSize: '1.8rem' } }),
      el('div.grow', null, [
        el('b', { text: g.name }),
        el('div.dim', { style: { fontSize: '.78rem' }, text: `${g.blocks?.length || 0} blocks · ${g.type}` }),
      ]),
    ]),
  ])));
}

/* ------------------------------------------------------------------ *
 * Game editor — block-based mini game builder                         *
 * ------------------------------------------------------------------ */

const BLOCK_TYPES = [
  { id: 'spawnPlayer', label: 'Spawn player', icon: '🙂', desc: 'Places the controllable object' },
  { id: 'spawnEnemy', label: 'Spawn enemy', icon: '👾', desc: 'Adds a hostile object every N seconds' },
  { id: 'spawnPickup', label: 'Spawn pickup', icon: '⭐', desc: 'Adds a collectable worth points' },
  { id: 'moveArrows', label: 'Move with arrows', icon: '🎮', desc: 'Player follows the direction keys' },
  { id: 'moveMouse', label: 'Follow mouse', icon: '🖱️', desc: 'Player follows the cursor' },
  { id: 'gravity', label: 'Apply gravity', icon: '⬇️', desc: 'Objects fall downward' },
  { id: 'wrap', label: 'Wrap edges', icon: '🔁', desc: 'Objects loop around the screen' },
  { id: 'scorePickup', label: 'Score on pickup', icon: '💯', desc: '+100 points per collectable' },
  { id: 'loseOnHit', label: 'Lose on enemy hit', icon: '💀', desc: 'Touching an enemy ends the run' },
  { id: 'timer', label: '60 second timer', icon: '⏱️', desc: 'Run ends when time runs out' },
];

export function editorScreen(params = {}) {
  state.editorGames ??= [];
  let project = params.id
    ? state.editorGames.find((g) => g.id === params.id)
    : null;

  if (!project) {
    project = { id: uid(), name: 'Untitled Game', icon: '🎮', type: 'arcade', blocks: ['spawnPlayer', 'moveArrows', 'spawnPickup', 'scorePickup'] };
  }

  const palette = el('div.panel.editor-palette');
  const props = el('div.panel.editor-props');
  const canvas = el('canvas', { width: '520', height: '380', style: { borderRadius: '10px', background: '#05040c', border: '1px solid var(--line)' } });
  const ctx = canvas.getContext('2d');

  palette.appendChild(el('h3', { text: 'Blocks' }));
  palette.appendChild(el('p.dim', { style: { fontSize: '.78rem', marginBottom: '10px' }, text: 'Click to add to your game.' }));
  for (const b of BLOCK_TYPES) {
    palette.appendChild(el('div.block-item', {
      title: b.desc,
      onclick: () => {
        if (project.blocks.includes(b.id)) { sfx('error'); return; }
        project.blocks.push(b.id);
        sfx('click');
        renderProps();
      },
    }, [el('span', { text: b.icon }), el('span', { text: b.label })]));
  }

  function renderProps() {
    clear(props);
    props.appendChild(el('h3', { text: 'Your game' }));
    props.appendChild(el('div.field.mt-sm', null, [
      el('label', { text: 'Name' }),
      (() => {
        const input = el('input.input', { value: project.name });
        input.addEventListener('input', () => { project.name = input.value; });
        return input;
      })(),
    ]));

    props.appendChild(el('h3.mt', { text: 'Logic' }));
    if (!project.blocks.length) {
      props.appendChild(el('p.dim', { style: { fontSize: '.8rem' }, text: 'Add blocks from the left.' }));
    }
    project.blocks.forEach((id, i) => {
      const def = BLOCK_TYPES.find((b) => b.id === id);
      props.appendChild(el('div.block-item', null, [
        el('span', { text: def?.icon ?? '❓' }),
        el('span.grow', { text: def?.label ?? id }),
        el('button.btn.tiny.ghost', {
          onclick: () => { project.blocks.splice(i, 1); renderProps(); sfx('back'); },
        }, ['✕']),
      ]));
    });

    props.appendChild(el('button.btn.primary.block.mt', { onclick: save }, ['💾 Save game']));
    props.appendChild(el('button.btn.block.mt-sm', { onclick: () => { running = !running; sfx('click'); } }, ['▶ Preview']));
  }

  function save() {
    const existing = state.editorGames.findIndex((g) => g.id === project.id);
    if (existing >= 0) state.editorGames[existing] = project;
    else state.editorGames.push(project);
    touch('editor');
    bump('gamesBuilt');
    evaluateAchievements();
    sfx('unlock');
    toast({ title: 'Game saved', body: project.name, icon: '🛠️' });
  }

  /* ---- live preview ---- */
  let running = true;
  let player = { x: 260, y: 190, vx: 0, vy: 0, r: 12 };
  let objects = [];
  let spawnT = 0;
  let previewScore = 0;
  let raf = null;
  let lastT = performance.now();

  function tick() {
    raf = requestAnimationFrame(tick);
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;

    ctx.fillStyle = '#05040c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(255,255,255,.05)';
    for (let x = 0; x < canvas.width; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
    for (let y = 0; y < canvas.height; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }

    if (!running || !project.blocks.includes('spawnPlayer')) {
      ctx.fillStyle = 'rgba(255,255,255,.4)';
      ctx.font = '600 15px Segoe UI, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(project.blocks.includes('spawnPlayer') ? 'Preview paused' : 'Add a "Spawn player" block', canvas.width / 2, canvas.height / 2);
      return;
    }

    // Movement blocks
    if (project.blocks.includes('moveArrows')) {
      player.vx *= 0.9;
      player.vy *= 0.9;
      // Simple demo AI so the preview animates without stealing keyboard focus.
      player.vx += Math.cos(now / 700) * 12;
      player.vy += Math.sin(now / 900) * 12;
    }
    if (project.blocks.includes('gravity')) player.vy += 420 * dt;
    player.x += player.vx * dt * 12;
    player.y += player.vy * dt * 12;

    if (project.blocks.includes('wrap')) {
      if (player.x < 0) player.x = canvas.width;
      if (player.x > canvas.width) player.x = 0;
      if (player.y < 0) player.y = canvas.height;
      if (player.y > canvas.height) player.y = 0;
    } else {
      player.x = Math.max(12, Math.min(canvas.width - 12, player.x));
      player.y = Math.max(12, Math.min(canvas.height - 12, player.y));
      if (player.y >= canvas.height - 12) player.vy = -Math.abs(player.vy) * 0.6;
    }

    spawnT -= dt;
    if (spawnT <= 0) {
      spawnT = 0.9;
      if (project.blocks.includes('spawnEnemy')) {
        objects.push({ kind: 'enemy', x: Math.random() * canvas.width, y: -10, vy: 90 });
      }
      if (project.blocks.includes('spawnPickup')) {
        objects.push({ kind: 'pickup', x: Math.random() * canvas.width, y: -10, vy: 60 });
      }
    }

    for (let i = objects.length - 1; i >= 0; i--) {
      const o = objects[i];
      o.y += o.vy * dt;
      if (o.y > canvas.height + 20) { objects.splice(i, 1); continue; }
      if (Math.hypot(o.x - player.x, o.y - player.y) < 20) {
        if (o.kind === 'pickup' && project.blocks.includes('scorePickup')) previewScore += 100;
        if (o.kind === 'enemy' && project.blocks.includes('loseOnHit')) { previewScore = 0; player.x = 260; player.y = 190; }
        objects.splice(i, 1);
        continue;
      }
      ctx.fillStyle = o.kind === 'enemy' ? '#ff4d6d' : '#ffd166';
      ctx.beginPath();
      ctx.arc(o.x, o.y, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#00e5ff';
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#fff';
    ctx.font = '700 16px Cascadia Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`SCORE ${previewScore}`, 12, 26);
  }

  renderProps();
  tick();

  const node = screen('Game Editor', 'Build a simple arcade game from logic blocks', [
    el('div.editor-wrap', null, [
      palette,
      el('div.editor-canvas-wrap', null, [
        el('div', null, [
          canvas,
          el('p.dim.center.mt-sm', { style: { fontSize: '.78rem' }, text: 'Live preview — blocks take effect immediately.' }),
        ]),
      ]),
      props,
    ]),
  ], { scroll: false });

  node.onLeave = () => { if (raf) cancelAnimationFrame(raf); };
  return node;
}
