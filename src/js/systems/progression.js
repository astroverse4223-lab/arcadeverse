/** XP, levels and the level-reward table. */

import { state, touch, addCoins, addGems, unlockItem } from '../core/store.js';
import { bus, EV } from '../core/bus.js';
import { sfx } from '../core/audio.js';
import { levelUpBanner, toast } from '../core/fx.js';
import { ITEMS } from '../data/items.js';

export const MAX_LEVEL = 120;

/** XP needed to go from `level` to `level + 1`. */
export function xpToNext(level) {
  return Math.floor(150 * level ** 1.32 + 90);
}

export function levelProgress() {
  const level = state.progress.level;
  const need = xpToNext(level);
  const have = state.progress.xp;
  return { level, have, need, pct: Math.min(1, have / need) };
}

/** Total XP required to reach a given level from scratch (for the stats screen). */
export function totalXpForLevel(level) {
  let sum = 0;
  for (let i = 1; i < level; i++) sum += xpToNext(i);
  return sum;
}

export function addXp(amount, reason = '') {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const gained = Math.round(amount);
  state.progress.xp += gained;
  state.progress.totalXp += gained;

  let levelsGained = 0;
  while (state.progress.level < MAX_LEVEL && state.progress.xp >= xpToNext(state.progress.level)) {
    state.progress.xp -= xpToNext(state.progress.level);
    state.progress.level++;
    levelsGained++;
  }
  if (state.progress.level >= MAX_LEVEL) state.progress.xp = 0;

  bus.emit(EV.XP_GAINED, { amount: gained, reason });

  if (levelsGained > 0) {
    onLevelUp(state.progress.level, levelsGained);
  }
  touch('xp');
  return gained;
}

function onLevelUp(level, gained) {
  sfx('levelup');
  levelUpBanner(level);
  bus.emit(EV.LEVEL_UP, { level, gained });

  const coins = 100 + level * 25;
  addCoins(coins);
  let gems = 0;
  if (level % 5 === 0) { gems = 2 + Math.floor(level / 10); addGems(gems); }

  // Anything gated behind this level is now purchasable; free ones unlock outright.
  const freebies = ITEMS.filter((i) => i.level === level && i.price === 0 && !state.unlocks.items[i.id]);
  for (const item of freebies) unlockItem(item.id);

  const parts = [`+${coins} coins`];
  if (gems) parts.push(`+${gems} gems`);
  if (freebies.length) parts.push(`${freebies.length} item${freebies.length > 1 ? 's' : ''} unlocked`);

  toast({
    title: `Level ${level}!`,
    body: parts.join(' · '),
    icon: '⬆️',
    kind: 'achievement',
    duration: 4600,
  });

  const newlyAvailable = ITEMS.filter((i) => i.level === level && i.price > 0);
  if (newlyAvailable.length) {
    toast({ title: 'New shop stock', body: `${newlyAvailable.length} items unlocked at level ${level}`, icon: '🛒' });
  }
}

/** Coins awarded for a run — scaled by score, time survived and difficulty. */
export function coinsForRun({ score = 0, duration = 0, multiplier = 1 }) {
  const fromScore = Math.sqrt(Math.max(0, score)) * 0.9;
  const fromTime = Math.min(duration, 900) * 0.25;
  return Math.max(1, Math.round((fromScore + fromTime) * multiplier));
}

export function xpForRun({ score = 0, duration = 0, multiplier = 1 }) {
  const fromScore = Math.sqrt(Math.max(0, score)) * 1.6;
  const fromTime = Math.min(duration, 900) * 0.5;
  return Math.max(5, Math.round((fromScore + fromTime) * multiplier));
}
