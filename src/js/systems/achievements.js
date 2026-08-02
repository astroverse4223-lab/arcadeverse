/**
 * Achievement engine.
 *
 * Every achievement is declarative, so one generic pass can evaluate the whole
 * catalogue. Games never call "unlock X" — they bump counters and the engine
 * decides what that earned.
 */

import { state, touch, addCoins, gameStats } from '../core/store.js';
import { bus, EV } from '../core/bus.js';
import { ACHIEVEMENTS, ACH_MAP, TIERS } from '../data/achievements.js';
import { addXp } from './progression.js';
import { sfx } from '../core/audio.js';
import { toast, confetti } from '../core/fx.js';
import { GAMES } from '../data/games.js';

/** Read the current progress value for an achievement spec. */
function measure(a) {
  const s = state.stats;
  switch (a.type) {
    case 'plays':
      return a.game ? (s.byGame[a.game]?.plays || 0) : (s.gamesPlayed || 0);

    case 'score':
      return s.byGame[a.game]?.best || 0;

    case 'stat': {
      let node = s;
      for (const key of a.path.split('.')) node = node?.[key];
      return Number(node) || 0;
    }

    case 'counter':
      return Number(s.records[a.key]) || 0;

    case 'level':
      return state.progress.level;

    case 'owned':
      return Object.keys(state.unlocks.items).length;

    case 'ach':
      return Object.values(state.achievements).filter((v) => v?.at).length;

    case 'uniqueGames':
      return Object.values(s.byGame).filter((g) => g.plays > 0).length;

    case 'modes':
      return Object.keys(s.byGame[a.game]?.bestByMode || {}).length;

    case 'reaction':
      // Inverted: lower is better, so report 1 once the threshold is beaten.
      return s.reaction.best <= a.target ? 1 : 0;

    case 'eggs':
      return state.easterEggs.length;

    default:
      return 0;
  }
}

function targetFor(a) {
  return a.type === 'reaction' ? 1 : a.target;
}

/** Progress as { value, target, pct, done } — used by the achievements screen. */
export function progressOf(id) {
  const a = ACH_MAP[id];
  if (!a) return { value: 0, target: 1, pct: 0, done: false };
  const target = targetFor(a);
  const value = Math.min(measure(a), target);
  const rec = state.achievements[id];
  return { value, target, pct: target ? value / target : 0, done: !!rec?.at, at: rec?.at };
}

let queue = [];
let draining = false;

/** Re-evaluate everything. Cheap enough to run after each game and each event. */
export function evaluateAchievements({ silent = false } = {}) {
  const unlocked = [];
  for (const a of ACHIEVEMENTS) {
    const rec = state.achievements[a.id];
    if (rec?.at) continue;
    const value = measure(a);
    const target = targetFor(a);
    if (value >= target) {
      state.achievements[a.id] = { p: value, at: Date.now() };
      unlocked.push(a);
    } else if (value > 0) {
      state.achievements[a.id] = { p: value, at: 0 };
    }
  }

  if (unlocked.length) {
    for (const a of unlocked) grantReward(a);
    touch('achievements');
    if (!silent) {
      queue.push(...unlocked);
      drain();
    }
    // Unlocking achievements can itself satisfy the "unlock N achievements" tier.
    if (unlocked.some((a) => a.type !== 'ach')) evaluateAchievements({ silent });
  }
  return unlocked;
}

function grantReward(a) {
  const tier = TIERS[a.tier] || TIERS.bronze;
  addXp(a.xp ?? tier.xp, `achievement:${a.id}`);
  addCoins(a.coins ?? tier.coins);
  bus.emit(EV.ACHIEVEMENT, a);
}

function drain() {
  if (draining || queue.length === 0) return;
  draining = true;
  const a = queue.shift();
  sfx('achievement');
  toast({
    title: a.name,
    body: `${TIERS[a.tier]?.label ?? 'Bronze'} · +${a.xp} XP · +${a.coins} coins`,
    icon: a.icon,
    kind: 'achievement',
    duration: 4200,
  });
  if (a.tier === 'legendary' || a.tier === 'diamond') confetti({ count: 90 });
  setTimeout(() => {
    draining = false;
    drain();
  }, 700);
}

/* ------------------------------------------------------------------ *
 * Counters — the hook games use for one-off feats                     *
 * ------------------------------------------------------------------ */

/** Increment a named counter (e.g. `bump('golfAce')`). */
export function bump(key, amount = 1) {
  state.stats.records[key] = (state.stats.records[key] || 0) + amount;
  touch('counter');
  return state.stats.records[key];
}

/** Record a "best" style counter — only rises. */
export function best(key, value) {
  const current = state.stats.records[key] || 0;
  if (value > current) {
    state.stats.records[key] = value;
    touch('counter');
  }
  return state.stats.records[key];
}

export const counter = (key) => state.stats.records[key] || 0;

/* ------------------------------------------------------------------ *
 * Summary helpers for UI                                              *
 * ------------------------------------------------------------------ */

export function achievementSummary() {
  const total = ACHIEVEMENTS.length;
  const done = ACHIEVEMENTS.filter((a) => state.achievements[a.id]?.at).length;
  const byTier = {};
  for (const a of ACHIEVEMENTS) {
    byTier[a.tier] ??= { total: 0, done: 0 };
    byTier[a.tier].total++;
    if (state.achievements[a.id]?.at) byTier[a.tier].done++;
  }
  return { total, done, pct: total ? done / total : 0, byTier };
}

/** Achievements attached to a specific game, for the game detail panel. */
export function achievementsForGame(gameId) {
  return ACHIEVEMENTS.filter((a) => a.game === gameId || a.id.startsWith(`${gameId}_`));
}

export function recentUnlocks(limit = 5) {
  return ACHIEVEMENTS
    .filter((a) => state.achievements[a.id]?.at)
    .sort((a, b) => state.achievements[b.id].at - state.achievements[a.id].at)
    .slice(0, limit);
}

/** Seed empty per-game stat rows so the stats screen isn't full of holes. */
export function ensureGameRows() {
  for (const g of GAMES) gameStats(g.id);
}
