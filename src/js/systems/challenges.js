/**
 * Daily challenges.
 *
 * Generated from a date-derived seed so the same day always produces the same
 * set, then filtered by what the player has actually unlocked and weighted by
 * their measured skill in each game ("AI-generated daily challenges based on
 * player skill" — the model here is a per-game percentile of your own history).
 */

import { state, touch, addCoins, addGems } from '../core/store.js';
import { bus, EV } from '../core/bus.js';
import { GAMES, GAME_MAP, gameName } from '../data/games.js';
import { mulberry32, hashString, dayKey, clamp, shuffle } from '../core/util.js';
import { addXp } from './progression.js';
import { bump, evaluateAchievements } from './achievements.js';
import { toast, confetti } from '../core/fx.js';
import { sfx } from '../core/audio.js';

export const CHALLENGE_COUNT = 5;

/**
 * Challenge kinds. `check(run)` receives the finished-run summary, so a single
 * pass after each game can resolve every active challenge.
 */
const KINDS = [
  {
    id: 'score',
    weight: 3,
    make: (rng, game, skill) => {
      const base = skillTarget(game.id, skill, rng);
      return {
        text: `Score ${base.toLocaleString('en-US')} in ${game.name}`,
        game: game.id,
        target: base,
        metric: 'score',
      };
    },
  },
  {
    id: 'plays',
    weight: 2,
    make: (rng, game) => {
      const n = 2 + Math.floor(rng() * 3);
      return { text: `Play ${n} rounds of ${game.name}`, game: game.id, target: n, metric: 'plays' };
    },
  },
  {
    id: 'survive',
    weight: 2,
    make: (rng, game, skill) => {
      const secs = [30, 45, 60, 90, 120][Math.floor(rng() * 5)] * (skill > 0.6 ? 1.5 : 1);
      return {
        text: `Survive ${Math.round(secs)}s in ${game.name}`,
        game: game.id,
        target: Math.round(secs),
        metric: 'duration',
      };
    },
  },
  {
    id: 'total',
    weight: 1,
    make: (rng) => {
      const n = [3, 5, 8][Math.floor(rng() * 3)];
      return { text: `Play ${n} games of anything`, game: null, target: n, metric: 'anyPlays' };
    },
  },
  {
    id: 'variety',
    weight: 1,
    make: (rng) => {
      const n = 3 + Math.floor(rng() * 3);
      return { text: `Play ${n} different games today`, game: null, target: n, metric: 'variety' };
    },
  },
  {
    id: 'combo',
    weight: 1,
    make: (rng, game) => {
      const n = [8, 12, 16, 20][Math.floor(rng() * 4)];
      return { text: `Reach a ${n}× combo in ${game.name}`, game: game.id, target: n, metric: 'combo' };
    },
  },
  {
    id: 'flawless',
    weight: 1,
    make: (rng, game) => ({
      text: `Finish ${game.name} without taking damage`,
      game: game.id,
      target: 1,
      metric: 'flawless',
    }),
  },
  {
    id: 'xp',
    weight: 1,
    make: (rng) => {
      const n = [400, 800, 1500][Math.floor(rng() * 3)];
      return { text: `Earn ${n} XP today`, game: null, target: n, metric: 'xp' };
    },
  },
];

/**
 * Skill estimate in 0..1 from the player's own history with a game — used to
 * scale targets so challenges stay reachable but never trivial.
 */
function skillOf(gameId) {
  const s = state.stats.byGame[gameId];
  if (!s || !s.plays) return 0.2;
  const experience = clamp(s.plays / 40, 0, 1);
  return clamp(0.15 + experience * 0.85, 0, 1);
}

function skillTarget(gameId, skill, rng) {
  const s = state.stats.byGame[gameId];
  const personalBest = s?.best || 0;
  if (personalBest > 0) {
    // 45%–90% of your own best, nudged by the day's seed.
    const factor = 0.45 + skill * 0.3 + rng() * 0.18;
    return Math.max(10, Math.round((personalBest * factor) / 10) * 10);
  }
  const fallback = { snake: 200, flappy: 5, chomp: 800, blocks: 1500, shooter: 2000 };
  return fallback[gameId] ?? 500;
}

const REWARD_TABLE = [
  { xp: 120, coins: 90 },
  { xp: 160, coins: 120 },
  { xp: 200, coins: 160 },
  { xp: 260, coins: 210 },
  { xp: 340, coins: 280 },
];

/** Generate (or fetch) today's challenge set. */
export function ensureDailyChallenges() {
  const today = dayKey();
  if (state.daily.date === today && state.daily.challenges?.length) return state.daily.challenges;

  const rng = mulberry32(hashString(`arcadeverse-${today}`));
  const level = state.progress.level;
  const pool = GAMES.filter((g) => (g.unlockLevel ?? 1) <= level);
  const games = shuffle(pool, rng);

  const weighted = [];
  for (const kind of KINDS) for (let i = 0; i < kind.weight; i++) weighted.push(kind);

  const challenges = [];
  const usedKinds = new Set();
  let gameIndex = 0;

  while (challenges.length < CHALLENGE_COUNT && gameIndex < games.length + 12) {
    const kind = weighted[Math.floor(rng() * weighted.length)];
    // Allow a kind twice at most, so the list stays varied.
    const kindUses = challenges.filter((c) => c.kind === kind.id).length;
    if (kindUses >= 2) { gameIndex++; continue; }
    const game = games[gameIndex % games.length];
    gameIndex++;

    const spec = kind.make(rng, game, skillOf(game.id));
    if (challenges.some((c) => c.text === spec.text)) continue;
    const reward = REWARD_TABLE[challenges.length] || REWARD_TABLE[0];
    challenges.push({
      id: `${today}-${challenges.length}`,
      kind: kind.id,
      progress: 0,
      done: false,
      claimed: false,
      ...spec,
      ...reward,
    });
    usedKinds.add(kind.id);
  }

  state.daily = { date: today, challenges, claimedBonus: false, todayGames: [], todayXp: 0 };
  touch('daily');
  return challenges;
}

/** Feed a finished run into today's challenges. */
export function reportRun(run) {
  ensureDailyChallenges();
  const daily = state.daily;
  daily.todayGames ??= [];
  if (run.gameId && !daily.todayGames.includes(run.gameId)) daily.todayGames.push(run.gameId);

  let anyCompleted = false;

  for (const c of daily.challenges) {
    if (c.done) continue;
    if (c.game && c.game !== run.gameId && c.metric !== 'anyPlays' && c.metric !== 'variety' && c.metric !== 'xp') continue;

    switch (c.metric) {
      case 'score':
        c.progress = Math.max(c.progress, run.score || 0);
        break;
      case 'plays':
        c.progress += 1;
        break;
      case 'duration':
        c.progress = Math.max(c.progress, Math.floor(run.duration || 0));
        break;
      case 'anyPlays':
        c.progress += 1;
        break;
      case 'variety':
        c.progress = daily.todayGames.length;
        break;
      case 'combo':
        c.progress = Math.max(c.progress, run.bestCombo || 0);
        break;
      case 'flawless':
        if (run.flawless) c.progress = 1;
        break;
      case 'xp':
        c.progress = daily.todayXp || 0;
        break;
      default:
        break;
    }

    if (c.progress >= c.target) {
      c.done = true;
      anyCompleted = true;
      completeChallenge(c);
    }
  }

  touch('daily');
  if (anyCompleted) checkBonus();
  return anyCompleted;
}

/** XP-based challenges need a separate hook since XP is not per-run. */
export function reportXp(amount) {
  const daily = state.daily;
  if (!daily?.challenges) return;
  daily.todayXp = (daily.todayXp || 0) + amount;
  for (const c of daily.challenges) {
    if (c.metric === 'xp' && !c.done) {
      c.progress = daily.todayXp;
      if (c.progress >= c.target) { c.done = true; completeChallenge(c); checkBonus(); }
    }
  }
}

function completeChallenge(c) {
  addXp(c.xp, 'challenge');
  addCoins(c.coins);
  bump('dailiesDone');
  sfx('unlock');
  toast({ title: 'Challenge complete', body: `${c.text} · +${c.xp} XP · +${c.coins} coins`, icon: '✅', duration: 4200 });
  bus.emit(EV.CHALLENGE_DONE, c);
  evaluateAchievements();
}

function checkBonus() {
  const daily = state.daily;
  if (daily.claimedBonus) return;
  if (!daily.challenges.every((c) => c.done)) return;
  daily.claimedBonus = true;
  addXp(600, 'daily-bonus');
  addCoins(500);
  addGems(3);
  bump('dailyBonus');
  confetti({ count: 200 });
  sfx('win');
  toast({ title: 'All challenges cleared!', body: '+600 XP · +500 coins · +3 gems', icon: '🌟', kind: 'achievement', duration: 6000 });
  touch('daily');
  evaluateAchievements();
}

export function dailySummary() {
  const challenges = ensureDailyChallenges();
  const done = challenges.filter((c) => c.done).length;
  return { challenges, done, total: challenges.length, bonus: state.daily.claimedBonus };
}

/** Seconds until the next daily reset (local midnight). */
export function timeUntilReset() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, (next - now) / 1000);
}
