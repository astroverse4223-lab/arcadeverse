/** Settings — graphics, audio, accessibility, controls, and about/credits. */

import { el, clear, formatNumber } from '../core/util.js';
import { state, touch, DEFAULT_KEYBINDS } from '../core/store.js';
import { screen, sectionTitle, toggleRow, sliderRow, selectRow, buttonRow, confirmDialog, modal, closeModal } from '../ui/common.js';
import { applyAllSettings, applyTheme } from '../ui/theme.js';
import { applyVolumes, playMusic, stopMusic, TRACKS, sfx, playCustomFile, stopCustom, hasCustomMusic } from '../core/audio.js';
import { captureKey, keyLabel, pad } from '../core/input.js';
import { toast } from '../core/fx.js';
import { refreshBackground } from '../core/background.js';
import { owns } from '../core/store.js';
import { itemsOfType } from '../data/items.js';
import { findEgg } from '../systems/rewards.js';
import { currentFps } from '../core/ticker.js';
import { refresh } from '../ui/router.js';

const GRAPHICS_PRESETS = {
  low: { particles: 0.4, bloom: false, backgroundFx: true, weather: false, motionBlur: false },
  medium: { particles: 0.8, bloom: true, backgroundFx: true, weather: true, motionBlur: false },
  high: { particles: 1, bloom: true, backgroundFx: true, weather: true, motionBlur: false },
  ultra: { particles: 1.5, bloom: true, backgroundFx: true, weather: true, motionBlur: true },
};

const TAB_LIST = [
  { id: 'graphics', label: '🖥️ Graphics' },
  { id: 'audio', label: '🔊 Audio' },
  { id: 'controls', label: '🎮 Controls' },
  { id: 'accessibility', label: '♿ Accessibility' },
  { id: 'gameplay', label: '🎯 Gameplay' },
  { id: 'about', label: 'ℹ️ About' },
];

let activeTab = 'graphics';

export function settingsScreen() {
  const content = el('div');
  // Some tabs poll (FPS readout, controller status); they must stop when the
  // tab is swapped out or the screen is left.
  let cleanup = null;

  const tabStrip = el('div.tabs', null, TAB_LIST.map((t) =>
    el(`div.tab${t.id === activeTab ? '.active' : ''}`, {
      text: t.label,
      onclick: (e) => {
        activeTab = t.id;
        [...tabStrip.children].forEach((n) => n.classList.remove('active'));
        e.target.classList.add('active');
        sfx('click');
        render();
      },
    })));

  function set(key, value) {
    state.settings[key] = value;
    touch('settings');
    applyAllSettings();
  }

  function render() {
    cleanup?.();
    cleanup = null;
    clear(content);

    let panel;
    switch (activeTab) {
      case 'audio': panel = audioTab(set); break;
      case 'controls': panel = controlsTab(set); break;
      case 'accessibility': panel = accessibilityTab(set); break;
      case 'gameplay': panel = gameplayTab(set); break;
      case 'about': panel = aboutTab(); break;
      default: panel = graphicsTab(set);
    }
    cleanup = panel.__cleanup || null;
    content.appendChild(panel);
  }

  render();
  const node = screen('Settings', 'Tune the arcade to your machine and your eyes', [tabStrip, el('div.mt', null, [content])]);
  node.onLeave = () => cleanup?.();
  return node;
}

/* ------------------------------------------------------------------ */

function graphicsTab(set) {
  const s = state.settings;
  const panel = el('div.panel.panel-pad');

  panel.append(
    selectRow('Graphics preset', 'Applies a bundle of the settings below', [
      { value: 'low', label: 'Low — best performance' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High (default)' },
      { value: 'ultra', label: 'Ultra — everything on' },
    ], () => s.graphics, (v) => {
      Object.assign(state.settings, GRAPHICS_PRESETS[v], { graphics: v });
      touch('settings');
      applyAllSettings();
      refreshBackground();
      toast({ title: `${v[0].toUpperCase()}${v.slice(1)} preset applied`, icon: '🖥️' });
      refresh();
    }),

    selectRow('Theme', 'Owned themes appear here; buy more in the shop', themeOptions(), () => s.theme, (v) => {
      set('theme', v);
      applyTheme(v);
      const tried = new Set(state.stats.themesTried || []);
      tried.add(v);
      state.stats.themesTried = [...tried];
      state.stats.records.themesTried = tried.size;
      touch('theme');
    }),

    toggleRow('CRT mode', 'Scanlines, curvature and phosphor flicker over everything', () => s.crt, (v) => set('crt', v)),
    toggleRow('Pixel mode', 'Nearest-neighbour scaling for crisp pixel art', () => s.pixelMode, (v) => set('pixelMode', v)),
    toggleRow('Bloom & glow', 'Neon halos on UI and game elements', () => s.bloom, (v) => set('bloom', v)),
    toggleRow('Animated background', 'The neon grid, starfields and light beams', () => s.backgroundFx, (v) => { set('backgroundFx', v); refreshBackground(); }),
    toggleRow('Dynamic weather', 'Rain, snow and lightning in the menu', () => s.weather, (v) => { set('weather', v); refreshBackground(); }),
    toggleRow('Motion blur', 'Extra trails on fast-moving objects', () => s.motionBlur, (v) => set('motionBlur', v)),

    sliderRow('Particle density', 'Lower this first if the frame rate dips', { min: 0, max: 1.5, step: 0.1 }, () => s.particles, (v) => set('particles', v)),
    sliderRow('Screen shake', 'Impact feedback strength', { min: 0, max: 2, step: 0.1, format: (v) => `${Math.round(v * 100)}%` }, () => s.screenShake, (v) => set('screenShake', v)),

    selectRow('FPS limit', 'Cap the frame rate to save power', [
      { value: '0', label: 'Unlimited / V-Sync' },
      { value: '30', label: '30 FPS' },
      { value: '60', label: '60 FPS' },
      { value: '120', label: '120 FPS' },
      { value: '144', label: '144 FPS' },
    ], () => String(s.fpsLimit), (v) => set('fpsLimit', Number(v))),

    toggleRow('Show FPS counter', 'Displayed in the title bar', () => s.showFps, (v) => set('showFps', v)),

    toggleRow('V-Sync', 'Requires a restart — syncs frames to your monitor', () => s.vsync, async (v) => {
      set('vsync', v);
      await window.arcade?.app?.setBootFlags?.({ vsync: v });
      toast({ title: 'V-Sync updated', body: 'Restart ArcadeVerse to apply', icon: '🔁' });
    }),

    toggleRow('GPU acceleration', 'Requires a restart — turn off only if you see rendering glitches', () => s.hardwareAcceleration, async (v) => {
      set('hardwareAcceleration', v);
      await window.arcade?.app?.setBootFlags?.({ hardwareAcceleration: v });
      toast({ title: 'GPU setting updated', body: 'Restart ArcadeVerse to apply', icon: '🔁' });
    }),
  );

  const fpsNode = el('div.dim.mt', { style: { fontSize: '.8rem' }, text: `Current: ${currentFps()} FPS` });
  const timer = setInterval(() => { fpsNode.textContent = `Current: ${currentFps()} FPS`; }, 500);
  panel.appendChild(fpsNode);
  panel.__cleanup = () => clearInterval(timer);

  return panel;
}

function themeOptions() {
  return itemsOfType('theme')
    .filter((t) => owns(t.id) || t.price === 0)
    .map((t) => ({ value: t.value, label: t.name }));
}

function audioTab(set) {
  const s = state.settings;
  const panel = el('div.panel.panel-pad');

  const musicOptions = itemsOfType('music')
    .filter((m) => owns(m.id) || m.price === 0)
    .map((m) => ({ value: m.value, label: m.name }));

  const fileInput = el('input', { type: 'file', accept: 'audio/*', style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    await playCustomFile(file);
    toast({ title: 'Custom track playing', body: file.name, icon: '🎵' });
  });

  panel.append(
    sliderRow('Master volume', null, { min: 0, max: 1, step: 0.05 }, () => s.masterVolume, (v) => { set('masterVolume', v); applyVolumes(); }),
    sliderRow('Music volume', null, { min: 0, max: 1, step: 0.05 }, () => s.musicVolume, (v) => { set('musicVolume', v); applyVolumes(); }),
    sliderRow('Effects volume', null, { min: 0, max: 1, step: 0.05 }, () => s.sfxVolume, (v) => { set('sfxVolume', v); applyVolumes(); sfx('click'); }),
    selectRow('Soundtrack', 'All music is generated live — no audio files', musicOptions, () => s.musicTrack, (v) => {
      set('musicTrack', v);
      state.equipped.music = v;
      stopCustom();
      playMusic(v, { restart: true });
    }),
    toggleRow('Spatial audio', 'Pans effects to match on-screen position', () => s.spatialAudio, (v) => set('spatialAudio', v)),
    buttonRow('Custom music', 'Play your own file instead of the generated soundtrack', [
      el('button.btn.small', { onclick: () => fileInput.click() }, ['Choose file…']),
      hasCustomMusic()
        ? el('button.btn.small.ghost', { onclick: () => { stopCustom(); playMusic(s.musicTrack); toast({ title: 'Back to generated music', icon: '🎵' }); } }, ['Stop'])
        : null,
    ]),
    buttonRow('Test sound', 'Preview a few effects', [
      el('button.btn.small', { onclick: () => sfx('coin') }, ['Coin']),
      el('button.btn.small', { onclick: () => sfx('explosion') }, ['Explosion']),
      el('button.btn.small', { onclick: () => sfx('achievement') }, ['Achievement']),
    ]),
    fileInput,
  );

  return panel;
}

function controlsTab(set) {
  const panel = el('div.panel.panel-pad');
  const s = state.settings;

  panel.appendChild(el('p.dim', { text: 'Click a key to rebind it. Controllers are detected automatically and share the same actions.' }));

  const list = el('div.mt');
  const ACTIONS = [
    ['up', 'Move up / Jump'], ['down', 'Move down / Slide'], ['left', 'Move left'], ['right', 'Move right'],
    ['action', 'Primary action'], ['action2', 'Secondary action'], ['pause', 'Pause'], ['restart', 'Restart / Hold'],
    ['screenshot', 'Screenshot'], ['record', 'Record clip'], ['fullscreen', 'Fullscreen'],
  ];

  for (const [action, label] of ACTIONS) {
    const keys = s.keybinds[action] || DEFAULT_KEYBINDS[action] || [];
    const row = el('div.keybind-row', null, [el('div.nm', { text: label })]);

    keys.slice(0, 2).forEach((code, slot) => {
      const cap = el('div.key-cap', { text: keyLabel(code) });
      cap.addEventListener('click', () => {
        cap.classList.add('listening');
        cap.textContent = 'Press a key…';
        captureKey((newCode) => {
          cap.classList.remove('listening');
          const arr = (s.keybinds[action] || []).slice();
          arr[slot] = newCode;
          s.keybinds[action] = arr;
          touch('keybinds');
          cap.textContent = keyLabel(newCode);
          sfx('confirm');
        });
      });
      row.appendChild(cap);
    });

    list.appendChild(row);
  }

  panel.appendChild(list);
  panel.appendChild(buttonRow('Reset bindings', 'Restore the default keyboard layout', [
    el('button.btn.small.danger', {
      onclick: () => confirmDialog({
        title: 'Reset key bindings?',
        body: 'All custom keys go back to the defaults.',
        confirmText: 'Reset',
        danger: true,
        onConfirm: () => {
          state.settings.keybinds = JSON.parse(JSON.stringify(DEFAULT_KEYBINDS));
          touch('keybinds');
          refresh();
        },
      }),
    }, ['Reset to defaults']),
  ]));

  panel.appendChild(sliderRow('Controller deadzone', 'Ignore small stick drift', { min: 0.05, max: 0.6, step: 0.01 },
    () => s.gamepadDeadzone, (v) => set('gamepadDeadzone', v)));

  const padStatus = el('div.dim.mt', {
    style: { fontSize: '.82rem' },
    text: pad.connected ? `Controller connected: ${pad.id}` : 'No controller detected — press a button on one to connect.',
  });
  const timer = setInterval(() => {
    padStatus.textContent = pad.connected ? `Controller connected: ${pad.id}` : 'No controller detected — press a button on one to connect.';
  }, 1000);
  panel.appendChild(padStatus);
  panel.__cleanup = () => clearInterval(timer);

  return panel;
}

function accessibilityTab(set) {
  const s = state.settings;
  const panel = el('div.panel.panel-pad');

  panel.append(
    selectRow('Colour-blind mode', 'Shifts accent colours to a safer palette', [
      { value: 'none', label: 'Off' },
      { value: 'protanopia', label: 'Protanopia' },
      { value: 'deuteranopia', label: 'Deuteranopia' },
      { value: 'tritanopia', label: 'Tritanopia' },
    ], () => s.colorBlind, (v) => set('colorBlind', v)),

    toggleRow('High contrast', 'Stronger borders, flatter backgrounds', () => s.highContrast, (v) => {
      set('highContrast', v);
      if (v) { state.settings.theme = 'contrast'; applyTheme('contrast'); }
      touch('settings');
    }),

    selectRow('Interface size', 'Scales all text and controls', [
      { value: 'normal', label: 'Normal' },
      { value: 'large', label: 'Large' },
      { value: 'xlarge', label: 'Extra large' },
    ], () => s.uiScale, (v) => set('uiScale', v)),

    toggleRow('Reduced motion', 'Removes screen shake and transition animations', () => s.reducedMotion, (v) => set('reducedMotion', v)),

    selectRow('Difficulty assist', 'Slows hazards and gives more reaction time in every game', [
      { value: '0', label: 'Off' },
      { value: '1', label: 'Gentle' },
      { value: '2', label: 'Very forgiving' },
    ], () => String(s.difficultyAssist), (v) => set('difficultyAssist', Number(v))),

    toggleRow('Screen reader hints', 'Adds ARIA live announcements for score and menu changes', () => s.screenReader, (v) => set('screenReader', v)),
  );

  panel.appendChild(el('p.dim.mt', {
    style: { fontSize: '.82rem' },
    text: 'Every action can be rebound in the Controls tab, and all games are playable with keyboard, mouse or controller.',
  }));

  return panel;
}

function gameplayTab(set) {
  const s = state.settings;
  const panel = el('div.panel.panel-pad');

  panel.append(
    selectRow('On-screen controls', 'Touch pads and buttons over the game', [
      { value: 'auto', label: 'Automatic (touch devices)' },
      { value: 'always', label: 'Always show' },
      { value: 'never', label: 'Never show' },
    ], () => s.touchControls, (v) => set('touchControls', v)),
    toggleRow('Auto-pause on focus loss', 'Pause the game when the window goes to the background', () => s.autoPause, (v) => set('autoPause', v)),
    toggleRow('Confirm before quitting a run', 'Ask before leaving a game in progress', () => s.confirmExit, (v) => set('confirmExit', v)),
    selectRow('Clip format', 'What the record key produces', [
      { value: 'video', label: 'WebM video (high quality)' },
      { value: 'gif', label: 'Animated GIF (shareable)' },
    ], () => s.clipFormat, (v) => set('clipFormat', v)),
    selectRow('Seasonal events', 'Halloween, Christmas, Easter and Summer content', [
      { value: 'auto', label: 'Automatic (by date)' },
      { value: 'halloween', label: 'Force Halloween' },
      { value: 'christmas', label: 'Force Christmas' },
      { value: 'easter', label: 'Force Easter' },
      { value: 'summer', label: 'Force Summer' },
      { value: 'off', label: 'Disabled' },
    ], () => s.seasonalOverride, (v) => { set('seasonalOverride', v); refreshBackground(); }),
    buttonRow('Media folder', 'Where screenshots and clips are saved', [
      el('button.btn.small', { onclick: () => window.arcade?.media?.reveal?.() }, ['Open folder']),
    ]),
  );

  return panel;
}

function aboutTab() {
  const panel = el('div.panel.panel-pad');
  const info = el('div.dim.mono', { style: { fontSize: '.8rem', whiteSpace: 'pre-wrap' }, text: 'Loading build info…' });

  window.arcade?.app?.info?.().then((i) => {
    info.textContent = [
      `Version      ${i.version}`,
      `Electron     ${i.electron}`,
      `Chromium     ${i.chrome}`,
      `Node         ${i.node}`,
      `Platform     ${i.platform}`,
      `Save folder  ${i.userData}`,
      `Mods folder  ${i.modsDir}`,
      `Media folder ${i.mediaDir}`,
    ].join('\n');
  }).catch(() => { info.textContent = 'Running in a browser — desktop build info unavailable.'; });

  const credits = el('div.mt-lg', null, [
    el('h2', { text: 'ArcadeVerse' }),
    el('p.dim.mt-sm', { text: 'A premium offline arcade platform. Every game, sound, and effect in this app is generated at runtime — there are no bundled sprites, samples or music files.' }),
    el('p.dim.mt-sm', { text: 'All games are original works inspired by arcade classics. Music is synthesised with the Web Audio API; art is drawn to canvas each frame.' }),
    el('p.dim.mt', { style: { fontSize: '.78rem' }, text: 'Cheat codes exist. The Konami code is a good place to start.' }),
  ]);

  // Bottom-of-settings easter egg.
  const secret = el('div.center.dim.mt-lg', {
    style: { fontSize: '.72rem', cursor: 'pointer' },
    text: '· · · thanks for reading all the way down here · · ·',
    onclick: () => findEgg('credits'),
  });

  panel.append(el('h3', { text: 'Build' }), info, credits, secret);
  return panel;
}
