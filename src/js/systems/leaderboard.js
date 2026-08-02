/**
 * Leaderboards.
 *
 * ArcadeVerse is an offline app, so "Global" and "Friends" boards are
 * populated by a deterministic offline rival roster rather than a server.
 * Rival scores are seeded per game + period, so they are stable between
 * launches and scale to roughly the difficulty band you are playing in.
 * The UI labels these boards as offline rivals — nothing here pretends to be
 * a live network ranking.
 */

import { state, touch } from '../core/store.js';
import { GAME_MAP, gameName } from '../data/games.js';
import { mulberry32, hashString, dayKey, weekKey, monthKey, currentSeason } from '../core/util.js';

export const SCOPES = [
  { id: 'local', label: 'Local', desc: 'Your own runs on this machine' },
  { id: 'friends', label: 'Rivals', desc: 'Your offline rival roster' },
  { id: 'global', label: 'Global', desc: 'Offline global ladder' },
];

export const PERIODS = [
  { id: 'all', label: 'All Time' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'seasonal', label: 'Seasonal' },
];

const RIVAL_NAMES = [
  'PixelWraith', 'NeonFox', 'QuarterMuncher', 'GhostByte', 'SynthLord', 'BitCrusher',
  'VectorVicky', 'ArcadeRat', 'ChipTuneKid', 'GlitchMoth', 'ZeroCool', 'HighScoreHana',
  'CrtBurnIn', 'JoyStickJo', 'MegaBlast', 'TurboTron', 'LaserLily', 'FrameSkip',
  'ComboQueen', 'Nybble', 'PolyGon', 'RasterRay', 'SpriteSpite', 'TokenTaker',
  'WarpZone', 'Xenolith', 'YoloYuki', 'ZapDancer', 'DoubleDash', 'EchoPulse',
  'FuseBox', 'GridRunner', 'HexHex', 'IdleHands', 'JumpCut', 'KiloByte',
];

/**
 * Ranking direction. Golf counts strokes and Mine Grid counts seconds, so for
 * those a *lower* score is the better one. Every sort, "best" and truncation
 * below has to agree, or the boards rank backwards and — worse — trimming the
 * history to 200 throws away exactly the runs worth keeping.
 */
const lowerWins = (gameId) => !!GAME_MAP[gameId]?.lowerIsBetter;
const bestOf = (gameId, scores) => (lowerWins(gameId) ? Math.min(...scores) : Math.max(...scores));
/** Comparator that puts the best run first. */
const byRank = (gameId) => (lowerWins(gameId) ? (a, b) => a.score - b.score : (a, b) => b.score - a.score);
const beats = (gameId, score, previous) => (lowerWins(gameId) ? score < previous : score > previous);

/** Add a score to the local board and return its rank + whether it's a record. */
export function submitScore(gameId, score, meta = {}) {
  if (!Number.isFinite(score)) return { rank: null, record: false };
  const list = (state.scores[gameId] ??= []);
  const previousBest = list.length ? bestOf(gameId, list.map((e) => e.score)) : null;

  list.push({
    score: Math.round(score),
    mode: meta.mode || 'default',
    at: Date.now(),
    day: dayKey(),
    week: weekKey(),
    month: monthKey(),
    season: currentSeason() || 'none',
    duration: Math.round(meta.duration || 0),
  });

  // Keep the board bounded — 200 runs per game is plenty of history. Best
  // first, so the trim drops the weakest runs rather than the strongest.
  list.sort(byRank(gameId));
  if (list.length > 200) list.length = 200;

  touch('scores');
  const rank = list.findIndex((e) => e.score === Math.round(score)) + 1;
  return {
    rank,
    record: previousBest === null || beats(gameId, score, previousBest),
    previousBest,
  };
}

function filterPeriod(entries, period) {
  if (period === 'all') return entries;
  const key = period === 'weekly' ? weekKey() : period === 'monthly' ? monthKey() : currentSeason() || 'none';
  const field = period === 'weekly' ? 'week' : period === 'monthly' ? 'month' : 'season';
  return entries.filter((e) => e[field] === key);
}

export function localBoard(gameId, { period = 'all', mode = null, limit = 50 } = {}) {
  let entries = (state.scores[gameId] || []).slice();
  if (mode) entries = entries.filter((e) => e.mode === mode);
  entries = filterPeriod(entries, period);
  entries.sort(byRank(gameId));
  return entries.slice(0, limit).map((e, i) => ({
    rank: i + 1,
    name: state.profile.name,
    score: e.score,
    at: e.at,
    mode: e.mode,
    isPlayer: true,
  }));
}

/**
 * Build the offline rival ladder. Scores are generated around a band derived
 * from the game's own difficulty curve and the player's best, so the board
 * stays meaningful whether you are new or very good.
 */
function rivalRoster(gameId, period, size) {
  const seedKey = `${gameId}|${period}|${period === 'weekly' ? weekKey() : period === 'monthly' ? monthKey() : period === 'seasonal' ? currentSeason() || 'none' : 'all'}`;
  const rng = mulberry32(hashString(seedKey));

  const own = (state.scores[gameId] || []).map((e) => e.score);
  const playerBest = own.length ? bestOf(gameId, own) : 0;
  const baseline = playerBest > 0 ? playerBest : defaultBaseline(gameId);

  const rivals = [];
  const names = RIVAL_NAMES.slice();
  for (let i = 0; i < size; i++) {
    const idx = Math.floor(rng() * names.length);
    const name = names.splice(idx, 1)[0] || `Player${i}`;
    // A long tail below the player's level plus a handful genuinely above it.
    // Where lower wins, "better" means a smaller number, so the curve has to
    // run the other way — otherwise the top rival posts an impossible round
    // (0.12 × par is a hole-in-one on every hole).
    const rank01 = i / size;
    const factor = lowerWins(gameId)
      ? 0.72 + 1.8 * rank01 ** 1.6 + rng() * 0.2
      : 1.9 * (1 - rank01) ** 1.8 + 0.12 + rng() * 0.25;
    rivals.push({
      name,
      score: Math.max(1, Math.round(baseline * factor)),
      at: Date.now() - Math.floor(rng() * 86400000 * (period === 'weekly' ? 7 : 30)),
      isPlayer: false,
    });
  }
  return rivals;
}

function defaultBaseline(gameId) {
  const g = GAME_MAP[gameId];
  if (!g) return 1000;
  const byLabel = { Score: 2500, Wave: 12, Level: 14, Time: 60, WPM: 55, Depth: 8, Height: 3000, Distance: 3500, Pipes: 18, Par: 6, Round: 14 };
  return byLabel[g.scoreLabel] ?? 1500;
}

export function rivalBoard(gameId, { scope = 'global', period = 'all', limit = 50 } = {}) {
  const size = scope === 'friends' ? 9 : 40;
  const rivals = rivalRoster(gameId, period, size);

  const playerEntries = filterPeriod(state.scores[gameId] || [], period);
  const playerBest = playerEntries.length ? bestOf(gameId, playerEntries.map((e) => e.score)) : null;
  if (playerBest !== null) {
    rivals.push({ name: state.profile.name, score: playerBest, at: Date.now(), isPlayer: true });
  }

  rivals.sort(byRank(gameId));
  return rivals.slice(0, limit).map((e, i) => ({ ...e, rank: i + 1 }));
}

export function getBoard(gameId, { scope = 'local', period = 'all', mode = null, limit = 50 } = {}) {
  return scope === 'local'
    ? localBoard(gameId, { period, mode, limit })
    : rivalBoard(gameId, { scope, period, limit });
}

/** Your rank on a given board, or null if you have no qualifying score. */
export function playerRank(gameId, opts = {}) {
  const board = getBoard(gameId, { ...opts, limit: 999 });
  const row = board.find((e) => e.isPlayer);
  return row ? { rank: row.rank, of: board.length, score: row.score } : null;
}

/** Cross-game "best of" list for the profile and home screens. */
export function personalBests(limit = 8) {
  return Object.entries(state.stats.byGame)
    .filter(([, s]) => s.best > 0)
    .map(([id, s]) => ({ id, name: gameName(id), best: s.best, plays: s.plays, label: GAME_MAP[id]?.scoreLabel || 'Score' }))
    .sort((a, b) => b.plays - a.plays)
    .slice(0, limit);
}
