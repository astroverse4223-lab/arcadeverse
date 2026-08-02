/**
 * Achievement catalogue.
 *
 * Each entry is declarative: `{ type, ... }` describes how progress is read,
 * so the engine can evaluate every achievement generically after any event.
 *
 * Types:
 *   plays   — times a game (or any game) has been played
 *   score   — best score in a game / mode
 *   stat    — a dotted path into state.stats
 *   counter — a named counter in state.stats.records, bumped by games via award()
 *   level   — player level
 *   owned   — number of owned shop items
 *   ach     — number of unlocked achievements
 */

import { GAMES } from './games.js';

export const TIERS = {
  bronze:    { label: 'Bronze',    xp: 60,   coins: 40 },
  silver:    { label: 'Silver',    xp: 140,  coins: 90 },
  gold:      { label: 'Gold',      xp: 320,  coins: 220 },
  diamond:   { label: 'Diamond',   xp: 700,  coins: 500 },
  legendary: { label: 'Legendary', xp: 1500, coins: 1200 },
};

const list = [];
let autoId = 0;

function add(a) {
  const id = a.id || `ach_${++autoId}`;
  const tier = TIERS[a.tier] || TIERS.bronze;
  list.push({
    icon: '🏆',
    tier: 'bronze',
    target: 1,
    xp: tier.xp,
    coins: tier.coins,
    ...a,
    id,
  });
  return id;
}

/* ------------------------------------------------------------------ *
 * Milestones                                                          *
 * ------------------------------------------------------------------ */

add({ id: 'first_steps', name: 'First Steps', desc: 'Play your very first game.', icon: '👟', tier: 'bronze', type: 'plays', target: 1 });
add({ id: 'warmed_up', name: 'Warmed Up', desc: 'Play 25 games.', icon: '🔥', tier: 'bronze', type: 'plays', target: 25 });
add({ id: 'regular', name: 'Regular', desc: 'Play 100 games.', icon: '🎮', tier: 'silver', type: 'plays', target: 100 });
add({ id: 'devoted', name: 'Devoted', desc: 'Play 500 games.', icon: '💫', tier: 'gold', type: 'plays', target: 500 });
add({ id: 'no_life', name: 'Touch Grass (Optional)', desc: 'Play 2,000 games.', icon: '🌱', tier: 'legendary', type: 'plays', target: 2000 });

add({ id: 'hour_one', name: 'One Hour In', desc: 'Play for a total of 1 hour.', icon: '⏱️', tier: 'bronze', type: 'stat', path: 'timePlayed', target: 3600 });
add({ id: 'ten_hours', name: 'Ten Hour Club', desc: 'Play for a total of 10 hours.', icon: '🕙', tier: 'silver', type: 'stat', path: 'timePlayed', target: 36000 });
add({ id: 'hundred_hours', name: 'Cabinet Dweller', desc: 'Play for a total of 100 hours.', icon: '🏛️', tier: 'diamond', type: 'stat', path: 'timePlayed', target: 360000 });

add({ id: 'level_5', name: 'Getting Somewhere', desc: 'Reach level 5.', icon: '⭐', tier: 'bronze', type: 'level', target: 5 });
add({ id: 'level_15', name: 'Seasoned', desc: 'Reach level 15.', icon: '🌟', tier: 'silver', type: 'level', target: 15 });
add({ id: 'level_30', name: 'Arcade Veteran', desc: 'Reach level 30.', icon: '✨', tier: 'gold', type: 'level', target: 30 });
add({ id: 'level_50', name: 'Highscore Royalty', desc: 'Reach level 50.', icon: '👑', tier: 'diamond', type: 'level', target: 50 });
add({ id: 'level_100', name: 'The Hundredth Coin', desc: 'Reach level 100.', icon: '💯', tier: 'legendary', type: 'level', target: 100 });

add({ id: 'sampler', name: 'Sampler', desc: 'Play 5 different games.', icon: '🍱', tier: 'bronze', type: 'uniqueGames', target: 5 });
add({ id: 'connoisseur', name: 'Connoisseur', desc: 'Play 15 different games.', icon: '🎪', tier: 'silver', type: 'uniqueGames', target: 15 });
add({ id: 'completionist', name: 'The Full Cabinet', desc: `Play all ${GAMES.length} games at least once.`, icon: '🗄️', tier: 'gold', type: 'uniqueGames', target: GAMES.length });

add({ id: 'rich_1', name: 'Pocket Change', desc: 'Earn 1,000 coins total.', icon: '🪙', tier: 'bronze', type: 'counter', key: 'coinsEarned', target: 1000 });
add({ id: 'rich_2', name: 'Coin Pusher', desc: 'Earn 25,000 coins total.', icon: '💰', tier: 'silver', type: 'counter', key: 'coinsEarned', target: 25000 });
add({ id: 'rich_3', name: 'Arcade Tycoon', desc: 'Earn 250,000 coins total.', icon: '🏦', tier: 'gold', type: 'counter', key: 'coinsEarned', target: 250000 });

add({ id: 'shopper_1', name: 'Window Shopper', desc: 'Own 5 shop items.', icon: '🛍️', tier: 'bronze', type: 'owned', target: 5 });
add({ id: 'shopper_2', name: 'Collector', desc: 'Own 25 shop items.', icon: '📦', tier: 'silver', type: 'owned', target: 25 });
add({ id: 'shopper_3', name: 'Hoarder', desc: 'Own 60 shop items.', icon: '🏺', tier: 'gold', type: 'owned', target: 60 });

add({ id: 'ach_10', name: 'Trophy Shelf', desc: 'Unlock 10 achievements.', icon: '🏅', tier: 'bronze', type: 'ach', target: 10 });
add({ id: 'ach_50', name: 'Trophy Room', desc: 'Unlock 50 achievements.', icon: '🏆', tier: 'silver', type: 'ach', target: 50 });
add({ id: 'ach_150', name: 'Trophy Museum', desc: 'Unlock 150 achievements.', icon: '🏛️', tier: 'diamond', type: 'ach', target: 150 });

/* ---------- Streaks, dailies, login ---------- */

add({ id: 'daily_1', name: 'Daily Grind', desc: 'Complete a daily challenge.', icon: '📅', tier: 'bronze', type: 'counter', key: 'dailiesDone', target: 1 });
add({ id: 'daily_10', name: 'Ten Down', desc: 'Complete 10 daily challenges.', icon: '🗓️', tier: 'silver', type: 'counter', key: 'dailiesDone', target: 10 });
add({ id: 'daily_100', name: 'Calendar Crusher', desc: 'Complete 100 daily challenges.', icon: '📆', tier: 'gold', type: 'counter', key: 'dailiesDone', target: 100 });
add({ id: 'daily_bonus', name: 'Perfect Day', desc: 'Complete all of one day\'s challenges.', icon: '🌞', tier: 'silver', type: 'counter', key: 'dailyBonus', target: 1 });

add({ id: 'streak_3', name: 'Three in a Row', desc: 'Log in 3 days running.', icon: '🔗', tier: 'bronze', type: 'stat', path: 'loginStreakBest', target: 3 });
add({ id: 'streak_7', name: 'Full Week', desc: 'Log in 7 days running.', icon: '🎁', tier: 'silver', type: 'stat', path: 'loginStreakBest', target: 7 });
add({ id: 'streak_30', name: 'Monthly Regular', desc: 'Log in 30 days running.', icon: '💎', tier: 'diamond', type: 'stat', path: 'loginStreakBest', target: 30 });
add({ id: 'spin_1', name: 'Feeling Lucky', desc: 'Spin the wheel once.', icon: '🎡', tier: 'bronze', type: 'counter', key: 'spins', target: 1 });
add({ id: 'spin_50', name: 'Wheel Addict', desc: 'Spin the wheel 50 times.', icon: '🎰', tier: 'gold', type: 'counter', key: 'spins', target: 50 });

/* ---------- Skill / cross-game ---------- */

add({ id: 'perfect_1', name: 'Flawless', desc: 'Finish a game without taking damage.', icon: '🛡️', tier: 'silver', type: 'stat', path: 'perfectGames', target: 1 });
add({ id: 'perfect_10', name: 'Untouchable', desc: 'Finish 10 flawless games.', icon: '🕊️', tier: 'gold', type: 'stat', path: 'perfectGames', target: 10 });
add({ id: 'combo_10', name: 'Chain Reaction', desc: 'Hit a 10× combo.', icon: '⛓️', tier: 'bronze', type: 'counter', key: 'bestCombo', target: 10 });
add({ id: 'combo_25', name: 'Unbroken', desc: 'Hit a 25× combo.', icon: '🌪️', tier: 'gold', type: 'counter', key: 'bestCombo', target: 25 });
add({ id: 'combo_50', name: 'Combo Deity', desc: 'Hit a 50× combo.', icon: '☄️', tier: 'legendary', type: 'counter', key: 'bestCombo', target: 50 });
add({ id: 'reaction_fast', name: 'Twitch Reflexes', desc: 'Record a reaction under 200 ms.', icon: '⚡', tier: 'gold', type: 'reaction', target: 200 });
add({ id: 'score_100k', name: 'Six Figures', desc: 'Score 100,000 in a single run of any game.', icon: '💥', tier: 'diamond', type: 'counter', key: 'bestSingleScore', target: 100000 });
add({ id: 'deaths_100', name: 'Persistent', desc: 'Die 100 times. It builds character.', icon: '💀', tier: 'bronze', type: 'stat', path: 'deaths', target: 100 });
add({ id: 'deaths_1000', name: 'Unbreakable Spirit', desc: 'Die 1,000 times.', icon: '⚰️', tier: 'gold', type: 'stat', path: 'deaths', target: 1000 });

/* ---------- Funny / hidden ---------- */

add({ id: 'secret_konami', name: 'The Old Ways', desc: 'Enter a legendary cheat code.', icon: '🕹️', tier: 'gold', secret: true, type: 'counter', key: 'cheatKonami', target: 1 });
add({ id: 'secret_idle', name: 'Away From Keyboard', desc: 'Leave the menu running for 10 minutes.', icon: '😴', tier: 'silver', secret: true, type: 'counter', key: 'idleMenu', target: 1 });
add({ id: 'secret_night', name: 'Night Shift', desc: 'Play between 3 and 5 in the morning.', icon: '🦉', tier: 'silver', secret: true, type: 'counter', key: 'nightOwl', target: 1 });
add({ id: 'secret_instant', name: 'That Was Fast', desc: 'Lose a game in under three seconds.', icon: '🙈', tier: 'bronze', secret: true, type: 'counter', key: 'instantLoss', target: 1 });
add({ id: 'secret_theme', name: 'Interior Decorator', desc: 'Try every single theme.', icon: '🎨', tier: 'gold', secret: true, type: 'counter', key: 'themesTried', target: 9 });
add({ id: 'secret_rename', name: 'Identity Crisis', desc: 'Change your username five times.', icon: '🪪', tier: 'bronze', secret: true, type: 'counter', key: 'renames', target: 5 });
add({ id: 'secret_settings', name: 'Menu Explorer', desc: 'Open every screen in the app.', icon: '🗺️', tier: 'silver', secret: true, type: 'counter', key: 'screensSeen', target: 12 });
add({ id: 'secret_shot', name: 'Say Cheese', desc: 'Take a screenshot.', icon: '📸', tier: 'bronze', secret: true, type: 'counter', key: 'screenshots', target: 1 });
add({ id: 'secret_gif', name: 'Highlight Reel', desc: 'Record a gameplay clip.', icon: '🎬', tier: 'silver', secret: true, type: 'counter', key: 'clips', target: 1 });
add({ id: 'secret_shutterbug', name: 'Shutterbug', desc: 'Take 10 screenshots.', icon: '📷', tier: 'gold', secret: true, type: 'counter', key: 'screenshots', target: 10 });
add({ id: 'secret_director', name: 'Director', desc: 'Record 5 gameplay clips.', icon: '🎥', tier: 'gold', secret: true, type: 'counter', key: 'clips', target: 5 });
add({ id: 'secret_egg', name: 'Egg Hunter', desc: 'Find 5 easter eggs.', icon: '🥚', tier: 'legendary', secret: true, type: 'eggs', target: 5 });

/* ---------- Seasonal ---------- */

add({ id: 'season_halloween', name: 'Trick or Treat', desc: 'Play during the Halloween event.', icon: '🎃', tier: 'silver', seasonal: 'halloween', type: 'counter', key: 'seasonHalloween', target: 1 });
add({ id: 'season_christmas', name: 'Festive Spirit', desc: 'Play during the Christmas event.', icon: '🎄', tier: 'silver', seasonal: 'christmas', type: 'counter', key: 'seasonChristmas', target: 1 });
add({ id: 'season_easter', name: 'Spring Hop', desc: 'Play during the Easter event.', icon: '🐰', tier: 'silver', seasonal: 'easter', type: 'counter', key: 'seasonEaster', target: 1 });
add({ id: 'season_summer', name: 'Summer Session', desc: 'Play during the Summer event.', icon: '🏖️', tier: 'silver', seasonal: 'summer', type: 'counter', key: 'seasonSummer', target: 1 });
add({ id: 'season_all', name: 'Four Seasons', desc: 'Take part in all four seasonal events.', icon: '🗓️', tier: 'legendary', type: 'counter', key: 'seasonsAll', target: 4 });

/* ------------------------------------------------------------------ *
 * Per-game achievements — generated for every registered game         *
 * ------------------------------------------------------------------ */

const PLAY_TIERS = [
  { n: 1, tier: 'bronze', suffix: 'Initiate', desc: 'Play {game} once.' },
  { n: 25, tier: 'silver', suffix: 'Regular', desc: 'Play {game} 25 times.' },
  { n: 100, tier: 'gold', suffix: 'Devotee', desc: 'Play {game} 100 times.' },
];

/** Score thresholds are per-game because "good" means wildly different numbers. */
const SCORE_TARGETS = {
  snake: [500, 2500, 8000], flappy: [10, 40, 100], maze: [3, 10, 25],
  chomp: [2000, 12000, 40000], breakout: [1500, 9000, 30000], shooter: [5000, 30000, 120000],
  asteroids: [3000, 18000, 70000], blocks: [5000, 40000, 200000], crossing: [500, 3000, 10000],
  pong: [3, 12, 40], crusher: [5, 25, 60], jumper: [1000, 6000, 20000],
  memory: [400, 1600, 4000], simon: [8, 18, 30], mines: [3, 15, 40],
  g2048: [2000, 12000, 45000], whack: [800, 3500, 12000], reflex: [400, 2000, 7000],
  runner: [1000, 6000, 22000], fruit: [600, 3200, 12000], tank: [5, 15, 30],
  dodge: [30, 90, 200], zombie: [5, 15, 30], tower: [10, 25, 50],
  typing: [40, 70, 110], math: [500, 2500, 9000], path: [8, 18, 32],
  laser: [30, 80, 180], gravity: [5, 20, 45], golf: [3, 9, 18],
};

const SCORE_TIER_NAMES = [
  { tier: 'bronze', suffix: 'Rookie' },
  { tier: 'gold', suffix: 'Ace' },
  { tier: 'diamond', suffix: 'Master' },
];

for (const game of GAMES) {
  for (const t of PLAY_TIERS) {
    add({
      id: `${game.id}_plays_${t.n}`,
      name: `${game.name} ${t.suffix}`,
      desc: t.desc.replace('{game}', game.name),
      icon: game.emoji,
      tier: t.tier,
      type: 'plays',
      game: game.id,
      target: t.n,
    });
  }

  const targets = SCORE_TARGETS[game.id] || [1000, 5000, 20000];
  targets.forEach((target, i) => {
    const meta = SCORE_TIER_NAMES[i];
    add({
      id: `${game.id}_score_${i}`,
      name: `${game.name} ${meta.suffix}`,
      desc: `Reach ${target.toLocaleString('en-US')} ${(game.scoreLabel || 'points').toLowerCase()} in ${game.name}.`,
      icon: game.emoji,
      tier: meta.tier,
      type: 'score',
      game: game.id,
      target,
    });
  });

  // One "try every mode" achievement per game.
  if (game.modes.length > 2) {
    add({
      id: `${game.id}_modes`,
      name: `${game.name}: Every Angle`,
      desc: `Play all ${game.modes.length} modes of ${game.name}.`,
      icon: '🎛️',
      tier: 'gold',
      type: 'modes',
      game: game.id,
      target: game.modes.length,
    });
  }
}

/* ---------- Game-specific flavour achievements ---------- */

const FLAVOUR = [
  ['snake_selfbite', 'Ouroboros', 'Lose Neon Serpent by biting your own tail.', '🐍', 'bronze', 'snakeSelfBite'],
  ['snake_long', 'Absolute Unit', 'Reach a length of 100 segments.', '📏', 'diamond', 'snakeLength', 100],
  ['flappy_perfect', 'Threading the Needle', 'Pass 20 pipes without touching a wall.', '🪡', 'gold', 'flappyClean', 20],
  ['maze_speed', 'Rat Run', 'Escape a maze in under 30 seconds.', '🐀', 'gold', 'mazeFast'],
  ['chomp_ghosts', 'Ghostbuster', 'Eat four ghosts on one power pellet.', '👻', 'gold', 'chompQuad'],
  ['breakout_multi', 'Ball Pit', 'Have 6 balls in play at once.', '🔮', 'gold', 'breakoutBalls', 6],
  ['shooter_nomiss', 'Dead Eye', 'Clear a wave with 100% accuracy.', '🎯', 'gold', 'shooterPerfectWave'],
  ['blocks_tetris', 'Four at Once', 'Clear four lines with a single piece.', '🧊', 'silver', 'blocksQuad'],
  ['blocks_zen', 'Inner Peace', 'Spend 10 minutes in Zen mode.', '🧘', 'bronze', 'blocksZenTime', 600],
  ['pong_shutout', 'Shutout', 'Win a Pong match without conceding.', '🚫', 'gold', 'pongShutout'],
  ['tower_noleak', 'Not One Through', 'Clear 10 waves without leaking an enemy.', '🛡️', 'diamond', 'towerNoLeak'],
  ['zombie_boss', 'Head of the Horde', 'Kill a boss zombie.', '🧟', 'gold', 'zombieBoss'],
  ['typing_100', 'Century Typist', 'Hit 100 WPM.', '⌨️', 'diamond', 'typing100'],
  ['math_perfect', 'Human Calculator', 'Answer 50 in a row correctly.', '🧮', 'diamond', 'mathStreak', 50],
  ['golf_hio', 'Hole in One', 'Sink a hole in one.', '⛳', 'gold', 'golfAce'],
  ['golf_ace5', 'Trick Shot Artist', 'Sink five holes in one.', '🎱', 'legendary', 'golfAce', 5],
  ['fruit_combo', 'Fruit Salad', 'Slice 8 fruit in one swipe.', '🥗', 'gold', 'fruitSwipe', 8],
  ['mines_noflag', 'No Flags Needed', 'Clear an Expert board without flagging.', '🚩', 'diamond', 'minesNoFlag'],
  ['g2048_win', 'Two Zero Four Eight', 'Create the 2048 tile.', '🔢', 'gold', 'tile2048'],
  ['g2048_4096', 'Beyond', 'Create the 4096 tile.', '🚪', 'legendary', 'tile4096'],
  ['gravity_flip', 'Upside Down', 'Flip gravity 500 times.', '🌀', 'silver', 'gravityFlips', 500],
  ['laser_close', 'Too Close', 'Graze a laser 50 times.', '😰', 'gold', 'laserGraze', 50],
  ['runner_far', 'Long Haul', 'Run 10,000 metres in one attempt.', '🛣️', 'diamond', 'runnerDistance', 10000],
  ['tank_multi', 'Double Tap', 'Destroy two tanks with one shell.', '💣', 'gold', 'tankDouble'],
  ['whack_boss', 'Mole Slayer', 'Defeat the boss mole.', '🔨', 'gold', 'whackBoss'],
  ['dodge_long', 'Bullet Ballet', 'Survive 3 minutes in Bullet Hell.', '💃', 'diamond', 'dodgeLong'],
  ['memory_perfect', 'Photographic', 'Clear a board with no wrong flips.', '📷', 'diamond', 'memoryPerfect'],
  ['simon_20', 'Perfect Pitch', 'Reach round 20 in Music Mode.', '🎼', 'diamond', 'simonMusic20'],
  ['path_blind', 'Sixth Sense', 'Clear level 10 in Blind mode.', '🙈', 'diamond', 'pathBlind10'],
  ['crossing_five', 'Full House', 'Fill all five homes.', '🏠', 'gold', 'crossingFull'],
];

for (const [id, name, desc, icon, tier, key, target = 1] of FLAVOUR) {
  add({ id, name, desc, icon, tier, type: 'counter', key, target });
}

export const ACHIEVEMENTS = list;
export const ACH_MAP = Object.fromEntries(list.map((a) => [a.id, a]));
export const ACH_COUNT = list.length;

export const TIER_ORDER = ['bronze', 'silver', 'gold', 'diamond', 'legendary'];
