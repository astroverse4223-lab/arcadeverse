/** Statistics — lifetime totals, per-game breakdown, records and a play heatmap. */

import { el, formatNumber, formatTime, relTime, dayKey, clamp } from '../core/util.js';
import { state } from '../core/store.js';
import { screen, sectionTitle, statBox, emptyState, progressBar } from '../ui/common.js';
import { GAMES, GAME_MAP } from '../data/games.js';
import { avgReaction, accuracyPct, favouriteGame } from '../systems/runs.js';
import { achievementSummary } from '../systems/achievements.js';
import { levelProgress, totalXpForLevel } from '../systems/progression.js';
import { go } from '../ui/router.js';

export function statsScreen() {
  const s = state.stats;
  const fav = favouriteGame();
  const ach = achievementSummary();
  const p = levelProgress();

  const played = Object.entries(s.byGame).filter(([, g]) => g.plays > 0);
  const maxPlays = Math.max(1, ...played.map(([, g]) => g.plays));

  const body = [
    el('div.stat-strip', null, [
      statBox('Games played', formatNumber(s.gamesPlayed)),
      statBox('Time played', formatTime(s.timePlayed)),
      statBox('Total score', formatNumber(s.totalScore)),
      statBox('Level', p.level),
      statBox('Wins', formatNumber(s.wins)),
      statBox('Losses', formatNumber(s.losses)),
      statBox('Perfect games', formatNumber(s.perfectGames)),
      statBox('Achievements', `${ach.done}/${ach.total}`),
    ]),

    sectionTitle('Precision'),
    el('div.stat-strip', null, [
      statBox('Avg reaction', avgReaction() ? `${Math.round(avgReaction())} ms` : '—'),
      statBox('Best reaction', Number.isFinite(s.reaction.best) ? `${Math.round(s.reaction.best)} ms` : '—'),
      statBox('Accuracy', s.accuracy.shots ? `${accuracyPct().toFixed(1)}%` : '—'),
      statBox('Best WPM', s.typing.bestWpm || '—'),
      statBox('Longest serpent', s.records.snakeLength || '—'),
      statBox('Best combo', s.records.bestCombo || '—'),
      statBox('Deaths', formatNumber(s.deaths)),
      statBox('Sessions', formatNumber(s.sessions)),
    ]),

    sectionTitle('Progress'),
    el('div.panel.panel-pad', null, [
      el('div.row', null, [
        el('b', { text: `Level ${p.level}` }),
        el('div.grow'),
        el('span.dim', { text: `${formatNumber(p.have)} / ${formatNumber(p.need)} XP to level ${p.level + 1}` }),
      ]),
      el('div.mt-sm', null, [progressBar(p.pct, { gold: true })]),
      el('div.dim.mt-sm', { style: { fontSize: '.8rem' }, text: `${formatNumber(state.progress.totalXp)} XP earned all time · ${formatNumber(totalXpForLevel(p.level))} XP needed to reach this level` }),
    ]),

    sectionTitle('Play heatmap', el('span.dim', { style: { fontSize: '.78rem' }, text: 'last 26 weeks' })),
    heatmap(),

    sectionTitle('Most played'),
    played.length
      ? el('div.panel.panel-pad', null, [
        el('div.bar-chart', null, played
          .sort((a, b) => b[1].plays - a[1].plays)
          .slice(0, 14)
          .map(([id, g]) => el('div.row', null, [
            el('div.nm', { text: GAME_MAP[id]?.name ?? id }),
            el('div.bar', null, [el('i', { style: { width: `${(g.plays / maxPlays) * 100}%` } })]),
            el('div.n', { text: formatNumber(g.plays) }),
          ]))),
      ])
      : emptyState('📊', 'No games played yet', 'Your statistics will fill in as you play.'),

    sectionTitle('Personal records'),
    el('div.panel.panel-pad', null, [
      el('table.lb-table', null, [
        el('thead', null, [el('tr', null, [
          el('th', { text: 'Game' }),
          el('th', { text: 'Best' }),
          el('th', { text: 'Plays' }),
          el('th', { text: 'Time' }),
          el('th', { text: 'Last played' }),
        ])]),
        el('tbody', null, GAMES.map((game) => {
          const g = state.stats.byGame[game.id];
          if (!g || !g.plays) return null;
          return el('tr', {
            style: { cursor: 'pointer' },
            onclick: () => go('gameDetail', { id: game.id }),
          }, [
            el('td', null, [el('span', { text: `${game.emoji} ${game.name}` })]),
            el('td.score', { text: formatNumber(g.best) }),
            el('td', { text: formatNumber(g.plays) }),
            el('td', { text: formatTime(g.time) }),
            el('td.dim', { text: relTime(g.lastPlayed) }),
          ]);
        }).filter(Boolean)),
      ]),
    ]),

    fav ? el('div.dim.center.mt', { text: `Favourite game: ${fav.name} — ${formatNumber(fav.plays)} plays` }) : null,
  ];

  return screen('Statistics', 'Everything the cabinet remembers about you', body);
}

/** GitHub-style contribution grid over the last 26 weeks. */
function heatmap() {
  const cells = [];
  const today = new Date();
  const weeks = 26;
  const values = [];

  for (let w = weeks - 1; w >= 0; w--) {
    for (let d = 0; d < 7; d++) {
      const date = new Date(today);
      date.setDate(today.getDate() - (w * 7 + (6 - d)));
      const key = dayKey(date);
      values.push({ key, minutes: state.stats.heatmap[key] || 0, date });
    }
  }

  const max = Math.max(1, ...values.map((v) => v.minutes));
  // Column-major so weeks read left to right.
  const grid = el('div.heatmap');
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const v = values[w * 7 + d];
      const level = v.minutes === 0 ? 0 : clamp(Math.ceil((v.minutes / max) * 4), 1, 4);
      grid.appendChild(el('div.heat-cell', {
        dataset: { l: String(level) },
        title: `${v.key}: ${v.minutes.toFixed(0)} min`,
        style: { gridColumn: String(w + 1), gridRow: String(d + 1) },
      }));
    }
  }

  // 26 weeks never fits a phone; let the grid scroll inside its own box
  // rather than pushing the page sideways.
  return el('div.panel.panel-pad', null, [
    el('div.heatmap-scroll', null, [grid]),
    el('div.row.mt-sm', null, [
      el('span.dim', { style: { fontSize: '.74rem' }, text: 'Less' }),
      ...[0, 1, 2, 3, 4].map((l) => el('div.heat-cell', { dataset: { l: String(l) }, style: { width: '12px', height: '12px' } })),
      el('span.dim', { style: { fontSize: '.74rem' }, text: 'More' }),
    ]),
  ]);
}
