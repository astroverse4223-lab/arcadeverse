/** ArcadeVerse boot sequence and global wiring. */

import { state, loadState, flush, touch } from './core/store.js';
import { bus, EV } from './core/bus.js';
import { startTicker, onTick, currentFps } from './core/ticker.js';
import { initInput, registerCheat, pressed, keyPressed } from './core/input.js';
import { initAudio, unlockAudio, playMusic, stopMusic, applyVolumes, sfx } from './core/audio.js';
import { initBackground } from './core/background.js';
import { initFx, toast, cheatBanner, confetti, fireworks } from './core/fx.js';
import { el, wait, dayKey } from './core/util.js';
import { applyAllSettings, applyTheme } from './ui/theme.js';
import { initRouter, register, go, back, currentScreen, refresh } from './ui/router.js';
import { isModalOpen, closeModal } from './ui/common.js';
import { evaluateAchievements, ensureGameRows, bump } from './systems/achievements.js';
import { ensureDailyChallenges } from './systems/challenges.js';
import { activeSeason, SEASON_INFO, markSeasonParticipation, findEgg } from './systems/rewards.js';
import { screenshot, toggleClip, updateIndicator } from './engine/recorder.js';
import { initCloud } from './core/cloud.js';
import { initUpdates } from './core/updates.js';

import { homeScreen } from './screens/home.js';
import { libraryScreen, gameScreen, gameDetailScreen } from './screens/library.js';
import { achievementsScreen } from './screens/achievements.js';
import { dailyScreen } from './screens/daily.js';
import { statsScreen } from './screens/stats.js';
import { shopScreen, customizeScreen } from './screens/shop.js';
import { leaderboardsScreen } from './screens/leaderboards.js';
import { profileScreen } from './screens/profile.js';
import { settingsScreen } from './screens/settings.js';
import { arcadeScreen } from './screens/arcade.js';
import { accountScreen } from './screens/account.js';

const BOOT_STEPS = [
  ['Loading save data…', 0.12],
  ['Warming up the cabinet…', 0.3],
  ['Synthesising soundtrack…', 0.48],
  ['Generating daily challenges…', 0.66],
  ['Polishing the neon…', 0.84],
  ['Ready.', 1],
];

async function boot() {
  const bootEl = document.getElementById('boot');
  const bar = bootEl.querySelector('.boot-bar i');
  const status = bootEl.querySelector('.boot-status');
  const setProgress = (text, pct) => {
    status.textContent = text;
    bar.style.width = `${Math.round(pct * 100)}%`;
  };

  setProgress(...BOOT_STEPS[0]);
  await loadState();

  setProgress(...BOOT_STEPS[1]);
  applyAllSettings();
  initFx();
  initBackground();
  initInput();
  startTicker();
  await wait(90);

  setProgress(...BOOT_STEPS[2]);
  initAudio();
  applyVolumes();
  await wait(90);

  setProgress(...BOOT_STEPS[3]);
  ensureGameRows();
  ensureDailyChallenges();
  markSeasonParticipation();
  evaluateAchievements({ silent: true });
  await wait(90);

  setProgress(...BOOT_STEPS[4]);
  initCloud().catch(() => {});   // never block boot on the network
  initUpdates().catch(() => {});
  registerScreens();
  initRouter(document.getElementById('screens'));
  registerGlobals();
  await wait(120);

  setProgress(...BOOT_STEPS[5]);
  document.getElementById('app').hidden = false;
  await go('home', {}, { silent: true });
  await wait(180);

  bootEl.classList.add('done');
  setTimeout(() => bootEl.remove(), 700);

  greet();
}

/* ------------------------------------------------------------------ *
 * Routes                                                              *
 * ------------------------------------------------------------------ */

function registerScreens() {
  register('home', homeScreen);
  register('library', libraryScreen);
  register('game', gameScreen);
  register('gameDetail', gameDetailScreen);
  register('achievements', achievementsScreen);
  register('daily', dailyScreen);
  register('stats', statsScreen);
  register('shop', shopScreen);
  register('customize', customizeScreen);
  register('leaderboards', leaderboardsScreen);
  register('profile', profileScreen);
  register('settings', settingsScreen);
  register('arcade', arcadeScreen);
  register('account', accountScreen);
}

/* ------------------------------------------------------------------ *
 * Global behaviour                                                    *
 * ------------------------------------------------------------------ */

function registerGlobals() {
  const clock = document.getElementById('tb-clock');
  const fpsNode = document.getElementById('tb-fps');
  let clockAccumulator = 0;

  onTick((dt) => {
    clockAccumulator += dt;
    if (clockAccumulator < 0.5) return;
    clockAccumulator = 0;

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    clock.textContent = `${hh}:${mm}`;
    fpsNode.textContent = `${currentFps()} FPS`;

    // 13:37 — the clock keeps a secret.
    if (hh === '13' && mm === '37' && !state.easterEggs.includes('clock')) findEgg('clock');
  }, 500);

  onTick(() => updateIndicator(), 600);

  // Global hotkeys that work from any screen.
  window.addEventListener('keydown', async (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.code === 'F11') {
      e.preventDefault();
      if (window.arcade?.window?.toggleFullScreen) {
        await window.arcade.window.toggleFullScreen();
      } else if (document.fullscreenElement) {
        // Browser build: the Fullscreen API stands in for the Electron window.
        await document.exitFullscreen().catch(() => {});
      } else {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
      return;
    }
    if (e.code === 'F2') {
      e.preventDefault();
      // Inside a game, capture the playfield rather than the whole window.
      await screenshot(document.getElementById('game-canvas') || null, currentScreen() || 'arcadeverse');
      return;
    }
    if (e.code === 'F9') {
      e.preventDefault();
      const canvas = document.getElementById('game-canvas') || document.getElementById('bg-canvas');
      await toggleClip(canvas, { mode: state.settings.clipFormat === 'gif' ? 'gif' : 'video', name: currentScreen() || 'arcadeverse' });
      updateIndicator();
      return;
    }
    if (e.code === 'Escape') {
      if (isModalOpen()) { closeModal(); return; }
      if (currentScreen() !== 'game' && currentScreen() !== 'home') { back(); }
      return;
    }
    if (e.code === 'Enter' && currentScreen() === 'home' && !isModalOpen()) {
      const play = document.querySelector('.hero-actions .btn.primary');
      play?.click();
    }
  });

  // Cheat codes.
  registerCheat('konami',
    ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'],
    () => {
      if (!state.cheats.unlocked.includes('konami')) state.cheats.unlocked.push('konami');
      bump('cheatKonami');
      touch('cheat');
      cheatBanner('30 LIVES GRANTED · +5000 COINS');
      state.progress.coins += 5000;
      confetti({ count: 200 });
      sfx('win');
      evaluateAchievements();
      findEgg('konami');
    });

  registerCheat('rainbow', ['KeyR', 'KeyG', 'KeyB'], () => {
    cheatBanner('CHROMA MODE');
    document.body.animate(
      [{ filter: 'hue-rotate(0deg)' }, { filter: 'hue-rotate(360deg)' }],
      { duration: 3000, iterations: 2 },
    );
    sfx('reveal');
  });

  registerCheat('party', ['KeyP', 'KeyA', 'KeyR', 'KeyT', 'KeyY'], () => {
    cheatBanner('PARTY TIME');
    fireworks(6);
    sfx('win');
  });

  registerCheat('rich', ['KeyM', 'KeyO', 'KeyN', 'KeyE', 'KeyY'], () => {
    if (state.cheats.usedMoney) { cheatBanner('ALREADY CLAIMED'); return; }
    state.cheats.usedMoney = true;
    state.progress.coins += 10000;
    state.progress.gems += 10;
    touch('cheat');
    cheatBanner('+10000 COINS · +10 GEMS');
    confetti({ count: 160 });
    sfx('coin');
  });

  // Music follows the equipped track and pauses in the background if asked.
  playMusic(state.equipped.music || state.settings.musicTrack || 'neon-drive');

  window.arcade?.window?.onFocus?.((focused) => {
    if (!state.settings.autoPause) return;
    if (!focused && currentScreen() === 'game') {
      document.dispatchEvent(new CustomEvent('arcade:blur-pause'));
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopMusic();
    else playMusic(state.equipped.music || 'neon-drive');
  });

  bus.on(EV.SCREEN_CHANGED, ({ name }) => {
    // Games manage their own soundtrack; the shell owns the menu music.
    if (name !== 'game') playMusic(state.equipped.music || 'neon-drive');
    if (state.settings.screenReader) announce(name);
  });

  window.addEventListener('beforeunload', () => { flush(); });

  // First gesture anywhere unlocks the Web Audio context.
  const unlock = () => { unlockAudio(); window.removeEventListener('pointerdown', unlock); };
  window.addEventListener('pointerdown', unlock);
}

let liveRegion = null;
function announce(text) {
  if (!liveRegion) {
    liveRegion = el('div.sr-only', { 'aria-live': 'polite', role: 'status' });
    document.body.appendChild(liveRegion);
  }
  liveRegion.textContent = `${text} screen`;
}

function greet() {
  const season = activeSeason();
  if (season && SEASON_INFO[season]) {
    toast({
      title: `${SEASON_INFO[season].icon} ${SEASON_INFO[season].name}`,
      body: SEASON_INFO[season].blurb,
      icon: SEASON_INFO[season].icon,
      duration: 6000,
    });
  }
  if (state.login.lastClaim !== dayKey()) {
    toast({ title: 'Daily reward ready', body: 'Claim it from the Daily screen', icon: '🎁', duration: 5200 });
  }
  if (!state.seenIntro) {
    state.seenIntro = true;
    touch('intro');
    toast({ title: 'Welcome to ArcadeVerse', body: '30 games, hundreds of achievements. Press Enter to jump in.', icon: '👾', duration: 7000 });
  }
}

/* ------------------------------------------------------------------ */

window.addEventListener('error', (e) => {
  console.error('[arcadeverse] uncaught error', e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[arcadeverse] unhandled rejection', e.reason);
});

boot().catch((err) => {
  console.error('[arcadeverse] boot failed', err);
  const status = document.querySelector('.boot-status');
  if (status) status.textContent = `Boot failed: ${err.message}`;
});
