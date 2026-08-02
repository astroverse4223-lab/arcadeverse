/** Leaderboards — per game, per scope, per period. */

import { el, clear, formatNumber, relTime } from '../core/util.js';
import { state } from '../core/store.js';
import { screen, sectionTitle, emptyState } from '../ui/common.js';
import { GAMES, GAME_MAP } from '../data/games.js';
import { getBoard, SCOPES, PERIODS, playerRank, personalBests } from '../systems/leaderboard.js';
import { sfx } from '../core/audio.js';
import { go } from '../ui/router.js';

let selection = { game: null, scope: 'global', period: 'all' };

export function leaderboardsScreen(params = {}) {
  if (params.game) selection.game = params.game;
  if (!selection.game) {
    selection.game = GAMES.find((g) => state.stats.byGame[g.id]?.plays > 0)?.id ?? GAMES[0].id;
  }

  const table = el('div');

  const gameSelect = el('select.select', null, GAMES.map((g) =>
    el('option', { value: g.id, selected: g.id === selection.game }, [`${g.emoji} ${g.name}`])));
  gameSelect.addEventListener('change', () => { selection.game = gameSelect.value; sfx('click'); render(); });

  const scopeTabs = el('div.tabs', null, SCOPES.map((s) =>
    el(`div.tab${s.id === selection.scope ? '.active' : ''}`, {
      text: s.label,
      title: s.desc,
      onclick: (e) => {
        selection.scope = s.id;
        [...scopeTabs.children].forEach((n) => n.classList.remove('active'));
        e.target.classList.add('active');
        sfx('click');
        render();
      },
    })));

  const periodTabs = el('div.tabs', null, PERIODS.map((p) =>
    el(`div.tab${p.id === selection.period ? '.active' : ''}`, {
      text: p.label,
      onclick: (e) => {
        selection.period = p.id;
        [...periodTabs.children].forEach((n) => n.classList.remove('active'));
        e.target.classList.add('active');
        sfx('click');
        render();
      },
    })));

  const node = screen('Leaderboards', 'Local runs plus an offline rival ladder — ArcadeVerse has no online play', [
    el('div.row.wrap.gap-sm', null, [gameSelect, scopeTabs, periodTabs]),
    el('div.mt', null, [table]),
    sectionTitle('Your best runs'),
    bestsPanel(),
  ]);

  function render() {
    clear(table);
    const game = GAME_MAP[selection.game];
    const rows = getBoard(selection.game, { scope: selection.scope, period: selection.period, limit: 50 });
    const rank = playerRank(selection.game, { scope: selection.scope, period: selection.period });

    if (!rows.length) {
      table.appendChild(emptyState('🥇', 'No scores yet', `Play ${game.name} to put yourself on the board.`));
      table.appendChild(el('div.center.mt', null, [
        el('button.btn.primary', { onclick: () => go('game', { id: selection.game }) }, [`▶ Play ${game.name}`]),
      ]));
      return;
    }

    table.appendChild(el('div.panel.panel-pad', null, [
      el('div.row', null, [
        el('h2', { text: `${game.emoji} ${game.name}` }),
        el('div.grow'),
        rank ? el('span.chip.gold', { text: `Your rank: #${rank.rank}` }) : el('span.chip', { text: 'Unranked' }),
        selection.scope !== 'local' ? el('span.chip', { text: 'offline rivals' }) : null,
      ]),
      el('table.lb-table.mt', null, [
        el('thead', null, [el('tr', null, [
          el('th', { text: '#' }),
          el('th', { text: 'Player' }),
          el('th', { text: 'When' }),
          el('th', { text: game.scoreLabel || 'Score', style: { textAlign: 'right' } }),
        ])]),
        el('tbody', null, rows.map((r) => el(`tr${r.isPlayer ? '.me' : ''}`, null, [
          el(`td.rank${r.rank <= 3 ? `.r${r.rank}` : ''}`, { text: r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : `#${r.rank}` }),
          el('td', { text: r.name }),
          el('td.dim', { text: relTime(r.at) }),
          el('td.score', { text: formatNumber(r.score) }),
        ]))),
      ]),
    ]));
  }

  render();
  return node;
}

function bestsPanel() {
  const bests = personalBests(12);
  if (!bests.length) return emptyState('🎮', 'No records yet', 'Every game you play records a personal best.');

  return el('div.game-grid', null, bests.map((b) => el('div.card.interactive', {
    onclick: () => { selection.game = b.id; go('leaderboards', { game: b.id }, { replace: true }); },
  }, [
    el('div.row', null, [
      el('div', { text: GAME_MAP[b.id]?.emoji ?? '🎮', style: { fontSize: '1.6rem' } }),
      el('div.grow', null, [
        el('b', { text: b.name }),
        el('div.dim', { style: { fontSize: '.78rem' }, text: `${b.plays} plays` }),
      ]),
      el('div', null, [
        el('div.mono', { style: { color: 'var(--neon-3)', fontWeight: '700' }, text: formatNumber(b.best) }),
        el('div.dim', { style: { fontSize: '.7rem', textAlign: 'right' }, text: b.label }),
      ]),
    ]),
  ])));
}
