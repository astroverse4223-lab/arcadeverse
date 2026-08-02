/** Game library — search, filter, sort, favourites, and the game host screen. */

import { el, clear, formatNumber, formatTime, escapeHtml } from '../core/util.js';
import { state, touch } from '../core/store.js';
import { go, back } from '../ui/router.js';
import { screen, emptyState, currencyChip } from '../ui/common.js';
import { GAMES, GAME_MAP, CATEGORIES } from '../data/games.js';
import { sfx } from '../core/audio.js';
import { GameHost } from '../engine/host.js';
import { achievementsForGame, progressOf } from '../systems/achievements.js';
import { playerRank } from '../systems/leaderboard.js';

const SORTS = [
  { id: 'name', label: 'A–Z' },
  { id: 'played', label: 'Most played' },
  { id: 'recent', label: 'Recently played' },
  { id: 'score', label: 'Best score' },
];

let filterState = { cat: 'all', query: '', sort: 'name', favouritesOnly: false };

export function libraryScreen() {
  const grid = el('div.game-grid.stagger');

  const search = el('input.input.search', {
    type: 'search',
    placeholder: 'Search games…',
    value: filterState.query,
  });
  search.addEventListener('input', () => { filterState.query = search.value; render(); });

  const catTabs = el('div.tabs', null, CATEGORIES.map((c) =>
    el(`div.tab${filterState.cat === c.id ? '.active' : ''}`, {
      text: c.label,
      onclick: (e) => {
        filterState.cat = c.id;
        [...catTabs.children].forEach((n) => n.classList.remove('active'));
        e.target.classList.add('active');
        sfx('click');
        render();
      },
    })));

  const sortSelect = el('select.select', null, SORTS.map((s) =>
    el('option', { value: s.id, selected: s.id === filterState.sort }, [s.label])));
  sortSelect.addEventListener('change', () => { filterState.sort = sortSelect.value; render(); });

  const favToggle = el(`button.btn.small${filterState.favouritesOnly ? '.primary' : ''}`, {
    onclick: () => {
      filterState.favouritesOnly = !filterState.favouritesOnly;
      favToggle.classList.toggle('primary', filterState.favouritesOnly);
      sfx('click');
      render();
    },
  }, ['★ Favourites']);

  const toolbar = el('div.library-toolbar', null, [search, catTabs, el('div.grow'), favToggle, sortSelect]);

  const node = screen('Game Library', `${GAMES.length} games · ${state.favorites.length} favourites`, [grid], {
    actions: [currencyChip()],
  });
  node.insertBefore(toolbar, node.__body);

  function render() {
    clear(grid);
    const list = filtered();
    if (!list.length) {
      grid.appendChild(emptyState('🔍', 'No games match', 'Try a different search or category.'));
      return;
    }
    list.forEach((game, i) => grid.appendChild(gameCard(game, i, render)));
  }

  render();
  return node;
}

function filtered() {
  let list = GAMES.slice();
  const q = filterState.query.trim().toLowerCase();

  if (filterState.cat !== 'all') list = list.filter((g) => g.cat === filterState.cat);
  if (filterState.favouritesOnly) list = list.filter((g) => state.favorites.includes(g.id));
  if (q) {
    list = list.filter((g) =>
      g.name.toLowerCase().includes(q) ||
      g.desc.toLowerCase().includes(q) ||
      g.modes.some((m) => m.name.toLowerCase().includes(q)));
  }

  const stats = (id) => state.stats.byGame[id] || { plays: 0, best: 0, lastPlayed: 0 };
  switch (filterState.sort) {
    case 'played': list.sort((a, b) => stats(b.id).plays - stats(a.id).plays); break;
    case 'recent': list.sort((a, b) => stats(b.id).lastPlayed - stats(a.id).lastPlayed); break;
    case 'score': list.sort((a, b) => stats(b.id).best - stats(a.id).best); break;
    default: list.sort((a, b) => a.name.localeCompare(b.name));
  }
  return list;
}

function gameCard(game, index, rerender) {
  const s = state.stats.byGame[game.id] || { plays: 0, best: 0 };
  const locked = (game.unlockLevel ?? 1) > state.progress.level;
  const isFav = state.favorites.includes(game.id);

  const fav = el(`div.fav${isFav ? '.on' : ''}`, {
    text: isFav ? '★' : '☆',
    title: isFav ? 'Remove from favourites' : 'Add to favourites',
    onclick: (e) => {
      e.stopPropagation();
      const i = state.favorites.indexOf(game.id);
      if (i >= 0) state.favorites.splice(i, 1);
      else state.favorites.push(game.id);
      touch('favorites');
      sfx('click');
      rerender();
    },
  });

  return el(`div.card.game-card.interactive${locked ? '.locked' : ''}`, {
    tabindex: '0',
    style: { animationDelay: `${Math.min(index, 20) * 24}ms` },
    onclick: () => (locked ? sfx('error') : go('game', { id: game.id })),
    onkeydown: (e) => { if (e.key === 'Enter' && !locked) go('game', { id: game.id }); },
    onmouseenter: () => sfx('hover'),
  }, [
    el('div.game-art', { style: { '--g1': game.g1, '--g2': game.g2, '--tint': game.tint } }, [
      el('div.emoji', { text: game.emoji }),
    ]),
    fav,
    s.best > 0 ? el('div.hi', { text: `${game.scoreLabel || 'Best'} ${formatNumber(s.best)}` }) : null,
    el('div.game-info', null, [
      el('div.nm', { text: game.name }),
      el('div.meta', null, [
        el('span', { text: locked ? `🔒 Level ${game.unlockLevel}` : `${game.modes.length} modes` }),
        el('span', { text: '·' }),
        el('span', { text: s.plays ? `${s.plays} plays` : 'Never played' }),
      ]),
    ]),
  ]);
}

/* ------------------------------------------------------------------ *
 * Game host screen                                                    *
 * ------------------------------------------------------------------ */

export async function gameScreen({ id, mode }) {
  const game = GAME_MAP[id];
  const node = el('div.screen');

  if (!game) {
    node.appendChild(emptyState('❓', 'Unknown game', `No game registered with id "${id}".`));
    return node;
  }
  if ((game.unlockLevel ?? 1) > state.progress.level) {
    node.appendChild(emptyState('🔒', `${game.name} is locked`, `Reach level ${game.unlockLevel} to unlock it.`));
    node.appendChild(el('div.center', null, [el('button.btn.primary', { onclick: () => back() }, ['Back'])]));
    return node;
  }

  const host = new GameHost(node, id, {
    mode,
    onExit: () => back(),
  });
  node.classList.add('game-host');
  node.onLeave = () => host.destroy();
  await host.mount();
  return node;
}

/* ------------------------------------------------------------------ *
 * Game detail (achievements + records for a single game)              *
 * ------------------------------------------------------------------ */

export function gameDetailScreen({ id }) {
  const game = GAME_MAP[id];
  if (!game) return screen('Unknown game', '', [emptyState('❓', 'Not found', '')]);

  const s = state.stats.byGame[id] || { plays: 0, best: 0, time: 0, bestByMode: {} };
  const rank = playerRank(id, { scope: 'global' });

  const body = [
    el('div.stat-strip', null, [
      statTile('Plays', formatNumber(s.plays)),
      statTile(game.scoreLabel || 'Best', formatNumber(s.best)),
      statTile('Time played', formatTime(s.time)),
      statTile('Global rank', rank ? `#${rank.rank}` : '—'),
    ]),

    el('div.section-title', null, [el('h2', { text: 'Modes' }), el('div.rule')]),
    el('div.modes', null, game.modes.map((m) => el('button.mode-btn', {
      onclick: () => go('game', { id, mode: m.id }),
    }, [
      el('b', { text: m.name }),
      el('small', { text: m.desc }),
      el('small.dim', { text: s.bestByMode?.[m.id] ? `Best: ${formatNumber(s.bestByMode[m.id])}` : 'No record yet' }),
    ]))),

    el('div.section-title', null, [el('h2', { text: 'Achievements' }), el('div.rule')]),
    el('div.ach-grid', null, achievementsForGame(id).map((a) => {
      const p = progressOf(a.id);
      return el(`div.card.ach.tier-${a.tier}${p.done ? '.unlocked' : '.locked'}`, null, [
        el('div.ico', { text: a.icon }),
        el('div.body', null, [
          el('b', { text: a.name }),
          el('small', { text: a.desc }),
          el('div.bar.thin', null, [el('i', { style: { width: `${Math.round(p.pct * 100)}%` } })]),
        ]),
      ]);
    })),
  ];

  return screen(game.name, game.desc, body, {
    actions: [el('button.btn.primary', { onclick: () => go('game', { id }) }, ['▶ Play'])],
  });
}

function statTile(label, value) {
  return el('div.stat-box.panel', null, [el('div.v', { text: value }), el('div.k', { text: label })]);
}
