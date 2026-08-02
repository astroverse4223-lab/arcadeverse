/** Home — the animated hub: player card, hero, navigation tiles and side rail. */

import { el, formatNumber, formatTime, pick, dayKey } from '../core/util.js';
import { state, touch } from '../core/store.js';
import { go } from '../ui/router.js';
import { playerCard, currencyChip, progressBar } from '../ui/common.js';
import { GAMES, GAME_MAP } from '../data/games.js';
import { dailySummary, timeUntilReset } from '../systems/challenges.js';
import { loginStatus, canSpin, activeSeason, SEASON_INFO } from '../systems/rewards.js';
import { achievementSummary, recentUnlocks } from '../systems/achievements.js';
import { favouriteGame } from '../systems/runs.js';
import { sfx } from '../core/audio.js';
import { findEgg } from '../systems/rewards.js';

const TILES = [
  { id: 'library', label: 'Games', icon: '🕹️', tint: '#00e5ff', sub: `${GAMES.length} titles`, route: 'library' },
  { id: 'achievements', label: 'Achievements', icon: '🏆', tint: '#ffc93c', route: 'achievements' },
  { id: 'daily', label: 'Daily', icon: '📅', tint: '#b4ff39', route: 'daily' },
  { id: 'stats', label: 'Statistics', icon: '📊', tint: '#7aa6ff', route: 'stats' },
  { id: 'shop', label: 'Shop', icon: '🛒', tint: '#ff2fd0', route: 'shop' },
  { id: 'customize', label: 'Customise', icon: '🎨', tint: '#c77dff', route: 'customize' },
  { id: 'leaderboards', label: 'Leaderboards', icon: '🥇', tint: '#34e5a1', route: 'leaderboards' },
  { id: 'arcade', label: 'Arcade Room', icon: '🏛️', tint: '#ff8a1e', route: 'arcade' },
  { id: 'profile', label: 'Profile', icon: '🪪', tint: '#7dfce0', route: 'profile' },
  { id: 'mods', label: 'Mods', icon: '🧩', tint: '#9aa3b8', route: 'mods' },
  { id: 'editor', label: 'Game Editor', icon: '🛠️', tint: '#ffd93d', route: 'editor' },
  { id: 'settings', label: 'Settings', icon: '⚙️', tint: '#8983b5', route: 'settings' },
];

let logoClicks = 0;

export function homeScreen() {
  const node = el('div.screen');
  const daily = dailySummary();
  const login = loginStatus();
  const achievements = achievementSummary();
  const fav = favouriteGame();
  const season = activeSeason();

  const lastGame = mostRecentGame();

  /* ---------- top bar ---------- */
  const top = el('div.home-top', null, [
    playerCard(),
    currencyChip(),
    el('div.grow'),
    !login.claimedToday
      ? el('button.btn.primary', { onclick: () => go('daily', { claim: true }) }, ['🎁 Claim daily reward'])
      : null,
    canSpin() ? el('button.btn', { onclick: () => go('daily', { spin: true }) }, ['🎡 Lucky spin']) : null,
    season ? el('span.chip.n2', { text: `${SEASON_INFO[season].icon} ${SEASON_INFO[season].name}` }) : null,
  ]);

  /* ---------- hero ---------- */
  const wordmark = el('div.wordmark', null, [
    el('span.a', { text: 'ARCADE' }),
    el('span.b', { text: 'VERSE' }),
  ]);
  wordmark.addEventListener('click', () => {
    logoClicks++;
    sfx('blip');
    if (logoClicks >= 10) { logoClicks = 0; findEgg('logo'); }
  });

  const hero = el('div.hero', null, [
    wordmark,
    el('p.tagline', {
      text: lastGame
        ? `Welcome back. You last played ${GAME_MAP[lastGame]?.name ?? lastGame}. ${GAMES.length} games, ${achievements.total} achievements, and one more run waiting.`
        : `${GAMES.length} arcade games, hundreds of achievements, and a cabinet that never closes.`,
    }),
    el('div.hero-actions', null, [
      el('button.btn.primary.huge', {
        onclick: () => go('game', { id: lastGame || pickFeatured() }),
      }, [lastGame ? '▶ Continue' : '▶ Play', el('span.kbd-hint', { text: 'Enter' })]),
      el('button.btn.huge', { onclick: () => go('library') }, ['Browse games']),
      el('button.btn.huge', {
        onclick: () => go('game', { id: pick(GAMES.filter((g) => (g.unlockLevel ?? 1) <= state.progress.level)).id }),
      }, ['🎲 Surprise me']),
    ]),
  ]);

  /* ---------- nav tiles ---------- */
  const grid = el('div.nav-grid.stagger');
  TILES.forEach((tile, i) => {
    const badge = tileBadge(tile.id, { daily, achievements, login });
    const t = el('div.nav-tile', {
      tabindex: '0',
      style: { '--tint': tile.tint, animationDelay: `${i * 26}ms` },
      onclick: () => go(tile.route),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(tile.route); } },
      onmouseenter: () => sfx('hover'),
    }, [
      el('div.ico', { text: tile.icon }),
      el('div.lbl', { text: tile.label }),
      el('div.sub', { text: tile.sub || tileSub(tile.id, { daily, achievements, fav }) }),
      badge ? el('div.badge-count', { text: String(badge) }) : null,
    ]);
    grid.appendChild(t);
  });

  /* ---------- side rail ---------- */
  const side = el('div.home-side', null, [
    el('div.side-card.panel', null, [
      el('h3', { text: `Daily challenges · ${daily.done}/${daily.total}` }),
      ...daily.challenges.slice(0, 5).map((c) => el(`div.challenge-row${c.done ? '.done' : ''}`, null, [
        el('div.tick', { text: c.done ? '✅' : '⬜' }),
        el('div.cr-body', null, [
          el('b', { text: c.text }),
          progressBar(Math.min(1, c.progress / c.target), { thin: true }),
        ]),
      ])),
      el('div.dim.mt-sm', { style: { fontSize: '.75rem' }, text: `Resets in ${formatTime(timeUntilReset())}` }),
      el('button.btn.small.block.mt-sm', { onclick: () => go('daily') }, ['View all']),
    ]),

    el('div.side-card.panel', null, [
      el('h3', { text: `Login streak · ${login.streak} day${login.streak === 1 ? '' : 's'}` }),
      el('div.streak-strip', null, Array.from({ length: 7 }, (_, i) => {
        const day = i + 1;
        const got = day <= (login.streak % 7 || (login.streak ? 7 : 0));
        const today = day === login.nextDay && !login.claimedToday;
        return el(`div.streak-day${got ? '.got' : ''}${today ? '.today' : ''}`, { text: String(day) });
      })),
      login.claimedToday
        ? el('div.dim.mt-sm', { style: { fontSize: '.78rem' }, text: 'Claimed today — come back tomorrow.' })
        : el('button.btn.primary.small.block.mt-sm', { onclick: () => go('daily', { claim: true }) }, ['Claim reward']),
    ]),

    el('div.side-card.panel', null, [
      el('h3', { text: 'Recent unlocks' }),
      ...(recentUnlocks(4).length
        ? recentUnlocks(4).map((a) => el('div.challenge-row', null, [
          el('div.tick', { text: a.icon }),
          el('div.cr-body', null, [el('b', { text: a.name }), el('small.dim', { text: a.desc })]),
        ]))
        : [el('div.dim', { style: { fontSize: '.82rem' }, text: 'Play a game to start unlocking.' })]),
      el('div.mt-sm', null, [progressBar(achievements.pct, { gold: true })]),
      el('div.dim', { style: { fontSize: '.75rem', marginTop: '6px' }, text: `${achievements.done} / ${achievements.total} achievements` }),
    ]),
  ]);

  const body = el('div.home', null, [
    top,
    el('div.home-body', null, [
      el('div.home-main', null, [hero, grid]),
      side,
    ]),
  ]);

  node.appendChild(body);
  node.appendChild(ticker(achievements, fav));

  // Idle detection for the "Away From Keyboard" easter egg achievement.
  const idleTimer = setTimeout(() => {
    state.stats.records.idleMenu = 1;
    touch('idle');
  }, 10 * 60 * 1000);
  node.onLeave = () => clearTimeout(idleTimer);

  return node;
}

function pickFeatured() {
  const unlocked = GAMES.filter((g) => (g.unlockLevel ?? 1) <= state.progress.level);
  return pick(unlocked.length ? unlocked : GAMES).id;
}

function mostRecentGame() {
  let bestId = null;
  let bestAt = 0;
  for (const [id, s] of Object.entries(state.stats.byGame)) {
    if (s.lastPlayed > bestAt) { bestAt = s.lastPlayed; bestId = id; }
  }
  return bestId;
}

function tileBadge(id, { daily, login }) {
  if (id === 'daily') {
    const pending = daily.total - daily.done;
    const claim = login.claimedToday ? 0 : 1;
    return pending + claim || null;
  }
  if (id === 'shop') {
    const unseen = Object.keys(state.unlocks.seenNew || {}).length;
    return unseen || null;
  }
  return null;
}

function tileSub(id, { daily, achievements, fav }) {
  switch (id) {
    case 'achievements': return `${achievements.done} / ${achievements.total}`;
    case 'daily': return `${daily.done} / ${daily.total} done`;
    case 'stats': return fav ? `Top: ${fav.name}` : 'No games yet';
    case 'shop': return `🪙 ${formatNumber(state.progress.coins)}`;
    case 'customize': return `${Object.keys(state.unlocks.items).length} owned`;
    case 'leaderboards': return 'Global · Weekly';
    case 'arcade': return `${state.arcade.machines?.length || 0} machines`;
    case 'profile': return state.profile.name;
    case 'mods': return `${state.mods.installed?.length || 0} installed`;
    case 'editor': return 'Build your own';
    case 'settings': return 'Graphics · Audio · Keys';
    default: return '';
  }
}

function ticker(achievements, fav) {
  const bits = [
    `Level ${state.progress.level}`,
    `${formatNumber(state.stats.gamesPlayed)} games played`,
    `${formatTime(state.stats.timePlayed)} on the cabinet`,
    `${achievements.done}/${achievements.total} achievements`,
    fav ? `Favourite: ${fav.name} (${fav.plays} plays)` : 'No favourite game yet',
    `${formatNumber(state.stats.totalScore)} lifetime points`,
    'Tip: press F2 for a screenshot, F9 to record a clip',
    'Tip: hold Shift in Dodge Storm to shrink your hitbox',
    'Tip: every game awards XP — even the ones you lose',
    'Secret: the arcade remembers everything you do',
  ];
  return el('div.ticker', null, [
    el('span', { html: bits.map((b) => `<b>◆</b> ${b}`).join(' &nbsp;&nbsp;&nbsp; ') }),
  ]);
}
