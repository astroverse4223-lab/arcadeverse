/**
 * Central save state. One in-memory object, persisted to disk (Electron) or
 * localStorage (browser fallback) with a debounced atomic write.
 */

import { bus, EV } from './bus.js';
import { debounce, deepMerge, clone, dayKey } from './util.js';

const SAVE_VERSION = 1;
const LS_KEY = 'arcadeverse.save.v1';

export const DEFAULT_KEYBINDS = {
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  action: ['Space', 'KeyJ'],
  action2: ['KeyK', 'ShiftLeft'],
  pause: ['Escape', 'KeyP'],
  restart: ['KeyR'],
  screenshot: ['F2'],
  record: ['F9'],
  fullscreen: ['F11'],
};

function defaults() {
  return {
    version: SAVE_VERSION,
    createdAt: Date.now(),

    profile: {
      name: 'Player One',
      avatar: '👾',
      title: 'newcomer',
      frame: 'frame-basic',
      banner: 'banner-grid',
      bio: '',
    },

    progress: {
      xp: 0,
      totalXp: 0,
      level: 1,
      coins: 250,
      gems: 5,
    },

    settings: {
      theme: 'cyberpunk',
      crt: false,
      pixelMode: false,
      graphics: 'high',        // low | medium | high | ultra
      particles: 1,            // 0..1.5 density multiplier
      bloom: true,
      motionBlur: false,
      screenShake: 1,
      backgroundFx: true,
      weather: true,
      fpsLimit: 0,             // 0 = uncapped / vsync
      showFps: false,
      vsync: true,
      hardwareAcceleration: true,
      masterVolume: 0.8,
      musicVolume: 0.45,
      sfxVolume: 0.75,
      musicTrack: 'neon-drive',
      spatialAudio: true,
      reducedMotion: false,
      colorBlind: 'none',      // none | protanopia | deuteranopia | tritanopia
      highContrast: false,
      uiScale: 'normal',       // normal | large | xlarge
      difficultyAssist: 0,     // 0..2
      screenReader: false,
      autoPause: true,
      confirmExit: true,
      clipFormat: 'video',     // video (webm) | gif
      touchControls: 'auto',   // auto (touch devices) | always | never
      keybinds: clone(DEFAULT_KEYBINDS),
      gamepadDeadzone: 0.28,
      gamepadMap: {},
      seasonalOverride: 'auto',
    },

    unlocks: {
      items: {},               // itemId -> true
      seenNew: {},
    },

    equipped: {
      avatar: '👾',
      frame: 'frame-basic',
      title: 'newcomer',
      banner: 'banner-grid',
      trail: 'trail-none',
      pet: 'pet-none',
      music: 'neon-drive',
      snakeSkin: 'snake-classic',
      bird: 'bird-classic',
      ship: 'ship-scout',
      paddle: 'paddle-classic',
    },

    stats: {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      timePlayed: 0,           // seconds
      totalScore: 0,
      perfectGames: 0,
      deaths: 0,
      inputs: 0,
      sessions: 0,
      lastPlayed: 0,
      reaction: { total: 0, count: 0, best: Infinity },
      accuracy: { hits: 0, shots: 0 },
      typing: { bestWpm: 0, totalWords: 0, accuracy: 0 },
      byGame: {},              // gameId -> { plays, time, best, lastPlayed, wins, losses }
      records: {},             // arbitrary named personal records
      heatmap: {},             // 'YYYY-MM-DD' -> minutes played
    },

    achievements: {},          // id -> { p: progress, at: timestamp }
    scores: {},                // gameId -> [{ score, mode, at, meta }]
    gameData: {},              // gameId -> arbitrary per-game persistent blob
    favorites: [],

    daily: { date: '', challenges: [], claimedBonus: false },
    login: { lastClaim: '', streak: 0, total: 0 },
    spin: { lastSpin: '', total: 0 },

    arcade: { machines: [], roomLevel: 1 },
    mods: { enabled: {}, installed: [] },
    replays: [],
    cheats: { unlocked: [], active: {} },
    easterEggs: [],
    seenIntro: false,
  };
}

/* ------------------------------------------------------------------ */

export const state = defaults();

let ready = false;
let dirty = false;

const hasBridge = typeof window !== 'undefined' && window.arcade?.save;

const persist = debounce(async () => {
  if (!ready || !dirty) return;
  dirty = false;
  const snapshot = clone(state);
  try {
    if (hasBridge) await window.arcade.save.write(snapshot);
    else localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
  } catch (err) {
    console.error('[store] save failed', err);
  }
}, 900);

/** Flag the state as changed; batches a write and notifies listeners. */
export function touch(reason = '') {
  dirty = true;
  persist();
  bus.emit(EV.STATE_CHANGED, reason);
}

/** Immediate write — used on quit and after high-value events. */
export async function flush() {
  persist.cancel();
  dirty = false;
  const snapshot = clone(state);
  try {
    if (hasBridge) await window.arcade.save.write(snapshot);
    else localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
  } catch (err) {
    console.error('[store] flush failed', err);
  }
}

export async function loadState() {
  let loaded = null;
  try {
    if (hasBridge) loaded = await window.arcade.save.read();
    else {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) loaded = JSON.parse(raw);
    }
  } catch (err) {
    console.warn('[store] load failed, starting fresh', err);
  }

  if (loaded && typeof loaded === 'object') {
    const migrated = migrate(loaded);
    // deepMerge keeps new default keys when the save predates a feature.
    Object.assign(state, deepMerge(defaults(), migrated));
  }

  state.stats.sessions = (state.stats.sessions || 0) + 1;
  if (state.stats.reaction.best === null) state.stats.reaction.best = Infinity;
  ready = true;
  dirty = true;
  persist();
  return state;
}

function migrate(save) {
  const v = save.version || 0;
  if (v < 1) {
    save.version = 1;
  }
  return save;
}

/** Replace the entire save (backup import / hard reset). */
export function replaceState(next) {
  const merged = deepMerge(defaults(), migrate(next || {}));
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, merged);
  ready = true;
  touch('replace');
}

export function resetState() {
  replaceState(defaults());
}

/* ---------- Convenience accessors used all over the app ---------- */

export function gameStats(id) {
  let entry = state.stats.byGame[id];
  if (!entry) {
    entry = state.stats.byGame[id] = {
      plays: 0, time: 0, best: 0, wins: 0, losses: 0, lastPlayed: 0, bestByMode: {},
    };
  }
  if (!entry.bestByMode) entry.bestByMode = {};
  return entry;
}

export function addCoins(amount) {
  state.progress.coins = Math.max(0, Math.round(state.progress.coins + amount));
  bus.emit(EV.CURRENCY, { coins: state.progress.coins, delta: amount });
  touch('coins');
  return state.progress.coins;
}

export function addGems(amount) {
  state.progress.gems = Math.max(0, Math.round(state.progress.gems + amount));
  bus.emit(EV.CURRENCY, { gems: state.progress.gems, delta: amount });
  touch('gems');
  return state.progress.gems;
}

export const owns = (itemId) => !!state.unlocks.items[itemId];

export function unlockItem(itemId) {
  if (state.unlocks.items[itemId]) return false;
  state.unlocks.items[itemId] = Date.now();
  state.unlocks.seenNew[itemId] = true;
  touch('unlock');
  return true;
}

export function recordHeatmap(minutes) {
  const key = dayKey();
  state.stats.heatmap[key] = (state.stats.heatmap[key] || 0) + minutes;
}

export function isReady() { return ready; }
