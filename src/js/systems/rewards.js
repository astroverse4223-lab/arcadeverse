/** Daily login rewards, the lucky spin wheel, and seasonal event bookkeeping. */

import { state, touch, addCoins, addGems, unlockItem } from '../core/store.js';
import { addXp } from './progression.js';
import { bump, evaluateAchievements } from './achievements.js';
import { toast, confetti, fireworks } from '../core/fx.js';
import { sfx } from '../core/audio.js';
import { dayKey, daysBetween, currentSeason, mulberry32, hashString } from '../core/util.js';
import { ITEMS } from '../data/items.js';

/* ------------------------------------------------------------------ *
 * Login streak                                                        *
 * ------------------------------------------------------------------ */

export const LOGIN_REWARDS = [
  { day: 1, coins: 100, xp: 50, icon: '🪙' },
  { day: 2, coins: 175, xp: 80, icon: '🪙' },
  { day: 3, coins: 250, xp: 120, gems: 1, icon: '💎' },
  { day: 4, coins: 350, xp: 180, icon: '🪙' },
  { day: 5, coins: 500, xp: 250, gems: 2, icon: '💎' },
  { day: 6, coins: 700, xp: 340, icon: '🪙' },
  { day: 7, coins: 1200, xp: 600, gems: 5, item: true, icon: '🎁' },
];

export function loginStatus() {
  const today = dayKey();
  const last = state.login.lastClaim;
  const claimedToday = last === today;
  let streak = state.login.streak || 0;
  if (last && !claimedToday) {
    const gap = daysBetween(last, today);
    if (gap > 1) streak = 0;
  }
  const dayIndex = (streak % 7) + (claimedToday ? 0 : 1);
  return { claimedToday, streak, nextDay: Math.min(Math.max(dayIndex, 1), 7), rewards: LOGIN_REWARDS };
}

export function claimLogin() {
  const status = loginStatus();
  if (status.claimedToday) return null;

  const today = dayKey();
  const gap = state.login.lastClaim ? daysBetween(state.login.lastClaim, today) : 99;
  const streak = gap === 1 ? (state.login.streak || 0) + 1 : 1;

  state.login.lastClaim = today;
  state.login.streak = streak;
  state.login.total = (state.login.total || 0) + 1;
  state.stats.loginStreakBest = Math.max(state.stats.loginStreakBest || 0, streak);

  const reward = LOGIN_REWARDS[(streak - 1) % 7];
  addCoins(reward.coins);
  addXp(reward.xp, 'login');
  if (reward.gems) addGems(reward.gems);

  let itemGranted = null;
  if (reward.item) {
    itemGranted = grantRandomItem();
  }

  touch('login');
  sfx('coin');
  confetti({ count: reward.item ? 200 : 80 });
  toast({
    title: `Day ${streak} reward`,
    body: [`+${reward.coins} coins`, `+${reward.xp} XP`, reward.gems ? `+${reward.gems} gems` : null, itemGranted?.name]
      .filter(Boolean).join(' · '),
    icon: reward.icon,
    kind: 'achievement',
    duration: 5000,
  });
  evaluateAchievements();
  return { streak, reward, item: itemGranted };
}

function grantRandomItem() {
  const pool = ITEMS.filter((i) => i.price > 0 && !state.unlocks.items[i.id]);
  if (!pool.length) return null;
  const item = pool[Math.floor(Math.random() * pool.length)];
  unlockItem(item.id);
  return item;
}

/* ------------------------------------------------------------------ *
 * Lucky spin                                                          *
 * ------------------------------------------------------------------ */

export const WHEEL = [
  { id: 'coins-s', label: '100 Coins', color: '#ffc93c', weight: 22, coins: 100 },
  { id: 'coins-m', label: '350 Coins', color: '#ffb03a', weight: 16, coins: 350 },
  { id: 'coins-l', label: '1000 Coins', color: '#ff8a1e', weight: 6, coins: 1000 },
  { id: 'xp-s', label: '200 XP', color: '#00e5ff', weight: 20, xp: 200 },
  { id: 'xp-m', label: '600 XP', color: '#4dd2ff', weight: 12, xp: 600 },
  { id: 'gem-1', label: '1 Gem', color: '#b4ff39', weight: 10, gems: 1 },
  { id: 'gem-3', label: '3 Gems', color: '#7dff9e', weight: 5, gems: 3 },
  { id: 'item', label: 'Mystery Item', color: '#ff2fd0', weight: 6, item: true },
  { id: 'jackpot', label: 'JACKPOT', color: '#ff5fd2', weight: 3, coins: 2500, gems: 5, xp: 1000 },
];

export function canSpin() {
  return state.spin.lastSpin !== dayKey();
}

/** Pick the winning wedge. Seeded by the day + spin count so it is auditable. */
export function rollWheel() {
  const rng = mulberry32(hashString(`${dayKey()}|${state.spin.total || 0}|${state.profile.name}`));
  const total = WHEEL.reduce((sum, w) => sum + w.weight, 0);
  let roll = rng() * total;
  for (let i = 0; i < WHEEL.length; i++) {
    roll -= WHEEL[i].weight;
    if (roll <= 0) return i;
  }
  return 0;
}

export function applySpinResult(index) {
  const prize = WHEEL[index];
  state.spin.lastSpin = dayKey();
  state.spin.total = (state.spin.total || 0) + 1;
  bump('spins');

  let itemGranted = null;
  if (prize.coins) addCoins(prize.coins);
  if (prize.xp) addXp(prize.xp, 'spin');
  if (prize.gems) addGems(prize.gems);
  if (prize.item) itemGranted = grantRandomItem();

  touch('spin');
  if (prize.id === 'jackpot') { fireworks(6); sfx('win'); }
  else { confetti({ count: 70 }); sfx('coin'); }

  toast({
    title: prize.id === 'jackpot' ? 'JACKPOT!' : 'Wheel prize',
    body: itemGranted ? `${prize.label} — ${itemGranted.name}` : prize.label,
    icon: '🎡',
    kind: prize.id === 'jackpot' ? 'achievement' : '',
    duration: 4600,
  });
  evaluateAchievements();
  return { prize, item: itemGranted };
}

/* ------------------------------------------------------------------ *
 * Seasonal events                                                     *
 * ------------------------------------------------------------------ */

export const SEASON_INFO = {
  halloween: { name: 'Haunted Arcade', icon: '🎃', theme: 'halloween', music: 'pumpkin-waltz', blurb: 'Spooky maps, bat swarms and double coin drops.' },
  christmas: { name: 'Winter Festival', icon: '🎄', theme: 'christmas', music: 'frost-bells', blurb: 'Snowfall, festive skins and daily gift boxes.' },
  easter: { name: 'Spring Hunt', icon: '🐰', theme: 'synthwave', music: 'retro-quest', blurb: 'Hidden eggs across the arcade and bonus XP.' },
  summer: { name: 'Summer Session', icon: '🏖️', theme: 'synthwave', music: 'arcade-fever', blurb: 'Beach themes and a permanent XP boost.' },
};

export function activeSeason() {
  if (state.settings.seasonalOverride === 'off') return null;
  if (state.settings.seasonalOverride && state.settings.seasonalOverride !== 'auto') {
    return SEASON_INFO[state.settings.seasonalOverride] ? state.settings.seasonalOverride : null;
  }
  return currentSeason();
}

/** Coin/XP multiplier from the active event. */
export function seasonMultiplier() {
  const season = activeSeason();
  if (!season) return 1;
  return season === 'halloween' ? 2 : 1.25;
}

/** Record participation so the seasonal achievements can fire. */
export function markSeasonParticipation() {
  const season = activeSeason();
  if (!season) return;
  const key = `season${season[0].toUpperCase()}${season.slice(1)}`;
  if (!state.stats.records[key]) {
    bump(key);
    const seasons = ['Halloween', 'Christmas', 'Easter', 'Summer'];
    const count = seasons.filter((s) => state.stats.records[`season${s}`]).length;
    state.stats.records.seasonsAll = count;
    touch('season');
    evaluateAchievements();
  }
}

/* ------------------------------------------------------------------ *
 * Easter eggs                                                         *
 * ------------------------------------------------------------------ */

export const EGGS = [
  { id: 'logo', hint: 'Click the wordmark ten times.' },
  { id: 'konami', hint: 'Some codes never die.' },
  { id: 'clock', hint: 'The clock keeps a secret at exactly 13:37.' },
  { id: 'machine', hint: 'One arcade machine in the room is not like the others.' },
  { id: 'credits', hint: 'Read all the way to the bottom of Settings.' },
  { id: 'pet', hint: 'Pet your pet. Repeatedly.' },
];

export function findEgg(id) {
  if (state.easterEggs.includes(id)) return false;
  state.easterEggs.push(id);
  touch('egg');
  sfx('reveal');
  addCoins(250);
  addXp(150, 'egg');
  toast({
    title: 'Easter egg found!',
    body: `${state.easterEggs.length} of ${EGGS.length} · +250 coins`,
    icon: '🥚',
    kind: 'achievement',
    duration: 4600,
  });
  if (state.easterEggs.length === EGGS.length) fireworks(8);
  evaluateAchievements();
  return true;
}
