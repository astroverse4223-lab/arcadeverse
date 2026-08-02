/**
 * Run bookkeeping — the single place a finished game is turned into
 * stats, XP, coins, scores, challenge progress and achievements.
 */

import { state, touch, gameStats, addCoins, recordHeatmap } from '../core/store.js';
import { bus, EV } from '../core/bus.js';
import { addXp, coinsForRun, xpForRun } from './progression.js';
import { evaluateAchievements, bump, best } from './achievements.js';
import { submitScore, playerRank } from './leaderboard.js';
import { reportRun, reportXp } from './challenges.js';
import { seasonMultiplier, markSeasonParticipation } from './rewards.js';
import { GAME_MAP } from '../data/games.js';
import { submitScore as submitCloudScore, syncSoon } from '../core/cloud.js';

export function startRun(gameId, mode) {
  state.stats.lastPlayed = Date.now();
  markSeasonParticipation();

  const hour = new Date().getHours();
  if (hour >= 3 && hour < 5) bump('nightOwl');

  return { gameId, mode, startedAt: performance.now() };
}

/**
 * @param {object} run
 * @param {string} run.gameId
 * @param {string} run.mode
 * @param {number} run.score
 * @param {number} run.duration    seconds
 * @param {boolean} [run.won]
 * @param {boolean} [run.flawless]
 * @param {number} [run.bestCombo]
 * @param {boolean} [run.lowerIsBetter]  e.g. Minesweeper time, golf strokes
 */
export function finishRun(run) {
  const game = GAME_MAP[run.gameId];
  const duration = Math.max(0, run.duration || 0);
  const score = Math.round(run.score || 0);

  /* ---- stats ---- */
  const gs = gameStats(run.gameId);
  gs.plays++;
  gs.time += duration;
  gs.lastPlayed = Date.now();
  if (run.won) gs.wins++;
  else if (run.won === false) gs.losses++;

  const previousBest = gs.best || 0;
  const isRecord = run.lowerIsBetter
    ? (previousBest === 0 || score < previousBest) && score > 0
    : score > previousBest;
  if (isRecord) gs.best = score;

  if (run.mode) {
    const modeBest = gs.bestByMode[run.mode] || 0;
    if (run.lowerIsBetter ? (modeBest === 0 || score < modeBest) : score > modeBest) {
      gs.bestByMode[run.mode] = score;
    } else if (!modeBest) {
      gs.bestByMode[run.mode] = score;
    }
  }

  state.stats.gamesPlayed++;
  state.stats.totalScore += score;
  state.stats.timePlayed += duration;
  if (run.won) state.stats.wins++;
  if (run.won === false) { state.stats.losses++; state.stats.deaths++; }
  if (run.flawless) state.stats.perfectGames++;
  recordHeatmap(duration / 60);

  if (run.bestCombo) best('bestCombo', run.bestCombo);
  if (!run.lowerIsBetter) best('bestSingleScore', score);
  if (duration > 0 && duration < 3 && run.won === false) bump('instantLoss');

  if (run.accuracy) {
    state.stats.accuracy.hits += run.accuracy.hits || 0;
    state.stats.accuracy.shots += run.accuracy.shots || 0;
  }
  if (run.reaction) recordReaction(run.reaction);

  /* ---- rewards ---- */
  const multiplier = (run.rewardMultiplier ?? 1) * seasonMultiplier() * (run.won ? 1.35 : 1);
  const scoreForRewards = run.lowerIsBetter ? Math.max(0, 5000 - score * 20) : score;
  const xp = xpForRun({ score: scoreForRewards, duration, multiplier });
  const coins = coinsForRun({ score: scoreForRewards, duration, multiplier });

  addXp(xp, `game:${run.gameId}`);
  addCoins(coins);
  bump('coinsEarned', coins);
  reportXp(xp);

  /* ---- boards + challenges + achievements ---- */
  const submission = submitScore(run.gameId, score, { mode: run.mode, duration });

  // Fire-and-forget: a leaderboard post must never delay the results screen.
  submitCloudScore({
    game: run.gameId,
    mode: run.mode || 'default',
    score,
    duration,
    lowerIsBetter: !!run.lowerIsBetter,
  }).catch(() => {});
  syncSoon();
  reportRun({ ...run, score, duration });
  const unlocked = evaluateAchievements();
  touch('run');

  const summary = {
    game,
    gameId: run.gameId,
    mode: run.mode,
    score,
    duration,
    xp,
    coins,
    isRecord,
    previousBest,
    rank: submission.rank,
    globalRank: playerRank(run.gameId, { scope: 'global' })?.rank ?? null,
    unlocked,
    won: run.won,
    flawless: run.flawless,
    bestCombo: run.bestCombo || 0,
    extra: run.extra || null,
    lowerIsBetter: !!run.lowerIsBetter,
  };

  bus.emit(EV.GAME_OVER, summary);
  return summary;
}

function recordReaction(ms) {
  const r = state.stats.reaction;
  r.total += ms;
  r.count++;
  if (ms < (r.best ?? Infinity)) r.best = ms;
}

/** Average reaction time across every game that measures it. */
export function avgReaction() {
  const r = state.stats.reaction;
  return r.count ? r.total / r.count : 0;
}

export function accuracyPct() {
  const a = state.stats.accuracy;
  return a.shots ? (a.hits / a.shots) * 100 : 0;
}

export function favouriteGame() {
  let bestId = null;
  let bestPlays = 0;
  for (const [id, s] of Object.entries(state.stats.byGame)) {
    if (s.plays > bestPlays) { bestPlays = s.plays; bestId = id; }
  }
  return bestId ? { id: bestId, plays: bestPlays, name: GAME_MAP[bestId]?.name ?? bestId } : null;
}
