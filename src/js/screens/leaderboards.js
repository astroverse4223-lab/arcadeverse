/** Leaderboards — global (online), your own runs, and offline rivals. */

import { el, clear, formatNumber, relTime, formatTime } from '../core/util.js';
import { state } from '../core/store.js';
import { screen, sectionTitle, emptyState } from '../ui/common.js';
import { GAMES, GAME_MAP } from '../data/games.js';
import { localBoard, rivalBoard, PERIODS, personalBests } from '../systems/leaderboard.js';
import { cloud, isSignedIn, fetchLeaderboard, fetchGlobalBoard, fetchRank } from '../core/cloud.js';
import { sfx } from '../core/audio.js';
import { go } from '../ui/router.js';

const SCOPES = [
  { id: 'global', label: '🌍 Global', desc: 'Everyone with an ArcadeVerse account' },
  { id: 'local', label: '📍 Your runs', desc: 'Every run on this device' },
  { id: 'rivals', label: '🤖 Rivals', desc: 'Offline rival roster' },
];

let selection = { game: null, scope: 'global', period: 'all', mode: 'all' };

export function leaderboardsScreen(params = {}) {
  if (params.game) selection.game = params.game;
  if (!selection.game) {
    selection.game = GAMES.find((g) => state.stats.byGame[g.id]?.plays > 0)?.id ?? GAMES[0].id;
  }

  const table = el('div');
  const overall = el('div');

  const gameSelect = el('select.select', null, GAMES.map((g) =>
    el('option', { value: g.id, selected: g.id === selection.game }, [`${g.emoji} ${g.name}`])));
  gameSelect.addEventListener('change', () => { selection.game = gameSelect.value; selection.mode = 'all'; sfx('click'); render(); });

  const modeSelect = el('select.select');
  const rebuildModes = () => {
    clear(modeSelect);
    modeSelect.appendChild(el('option', { value: 'all', selected: selection.mode === 'all' }, ['All modes']));
    for (const m of GAME_MAP[selection.game]?.modes ?? []) {
      modeSelect.appendChild(el('option', { value: m.id, selected: selection.mode === m.id }, [m.name]));
    }
  };
  modeSelect.addEventListener('change', () => { selection.mode = modeSelect.value; sfx('click'); render(); });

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

  const node = screen('Leaderboards', 'Compete globally, or against your own records', [
    banner(),
    el('div.row.wrap.gap-sm.mt', null, [gameSelect, modeSelect, scopeTabs, periodTabs]),
    el('div.mt', null, [table]),
    sectionTitle('Global standings'),
    overall,
    sectionTitle('Your best runs'),
    bestsPanel(),
  ]);

  async function render() {
    rebuildModes();
    clear(table);
    table.appendChild(el('div.center', { style: { padding: '30px' } }, [el('div.spinner')]));

    const game = GAME_MAP[selection.game];
    // Read the direction from the registry, never from the display label:
    // Dodge Storm and Laser Dodge are labelled "Time" but score seconds
    // *survived*, so inferring from the label ranked their worst runs first.
    const lowerIsBetter = !!game.lowerIsBetter;
    let rows = [];
    let source = '';

    if (selection.scope === 'global') {
      const entries = await fetchLeaderboard({
        game: selection.game,
        mode: selection.mode,
        period: selection.period,
        lowerIsBetter,
      });
      if (entries === null) {
        clear(table);
        table.appendChild(offlineNotice());
        return;
      }
      rows = entries.map((e) => ({ ...e, isPlayer: e.playerId === cloud.player?.id }));
      source = 'online';
    } else if (selection.scope === 'local') {
      rows = localBoard(selection.game, { period: selection.period, mode: selection.mode === 'all' ? null : selection.mode });
      source = 'this device';
    } else {
      rows = rivalBoard(selection.game, { scope: 'global', period: selection.period });
      source = 'offline rivals';
    }

    clear(table);
    if (!rows.length) {
      table.appendChild(emptyState('🥇', 'No scores yet',
        selection.scope === 'global'
          ? 'Be the first to post a score in this game.'
          : `Play ${game.name} to put yourself on the board.`));
      table.appendChild(el('div.center.mt', null, [
        el('button.btn.primary', { onclick: () => go('game', { id: selection.game }) }, [`▶ Play ${game.name}`]),
      ]));
      return;
    }

    const rank = selection.scope === 'global'
      ? await fetchRank({ game: selection.game, mode: selection.mode, period: selection.period, lowerIsBetter })
      : null;

    table.appendChild(el('div.panel.panel-pad', null, [
      el('div.row.wrap', null, [
        el('h2', { text: `${game.emoji} ${game.name}` }),
        el('div.grow'),
        rank ? el('span.chip.gold', { text: `You: #${rank.rank} of ${rank.total}` }) : null,
        el('span.chip', { text: source }),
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
          el('td', null, [
            el('span', { text: `${r.avatar ? `${r.avatar} ` : ''}${r.name}` }),
            r.level ? el('span.chip', { style: { marginLeft: '8px' }, text: `Lv ${r.level}` }) : null,
          ]),
          el('td.dim', { text: relTime(typeof r.at === 'string' ? new Date(r.at).getTime() : r.at) }),
          // A score measured in seconds reads as a clock whichever way it ranks.
          el('td.score', { text: game.scoreLabel === 'Time' ? formatTime(r.score) : formatNumber(r.score) }),
        ]))),
      ]),
    ]));
  }

  async function renderOverall() {
    clear(overall);
    const entries = await fetchGlobalBoard(20);
    if (!entries) { overall.appendChild(offlineNotice()); return; }
    if (!entries.length) { overall.appendChild(emptyState('🌍', 'Nobody has posted a score yet', 'Sign in and play to claim first place.')); return; }

    overall.appendChild(el('div.panel.panel-pad', null, [
      el('p.dim', { style: { fontSize: '.84rem' }, text: 'Ranked by the sum of every game’s personal best.' }),
      el('table.lb-table.mt-sm', null, [
        el('thead', null, [el('tr', null, [
          el('th', { text: '#' }), el('th', { text: 'Player' }),
          el('th', { text: 'Games' }), el('th', { text: 'Total', style: { textAlign: 'right' } }),
        ])]),
        el('tbody', null, entries.map((e) => el(`tr${e.playerId === cloud.player?.id ? '.me' : ''}`, null, [
          el(`td.rank${e.rank <= 3 ? `.r${e.rank}` : ''}`, { text: e.rank <= 3 ? ['🥇', '🥈', '🥉'][e.rank - 1] : `#${e.rank}` }),
          el('td', { text: `${e.avatar || '👾'} ${e.name}` }),
          el('td', { text: String(e.games) }),
          el('td.score', { text: formatNumber(e.score) }),
        ]))),
      ]),
    ]));
  }

  render();
  renderOverall();
  return node;
}

function banner() {
  if (isSignedIn()) {
    return el('div.panel.panel-pad', null, [
      el('div.row', null, [
        el('div', { text: '☁️', style: { fontSize: '1.6rem' } }),
        el('div.grow', null, [
          el('b', { text: `Competing as ${cloud.player.username}` }),
          el('div.dim', { style: { fontSize: '.82rem' }, text: 'Your best score in each game and mode is posted automatically.' }),
        ]),
        el('button.btn.small', { onclick: () => go('account') }, ['Account']),
      ]),
    ]);
  }
  return el('div.panel.panel-pad', { style: { borderColor: 'var(--neon-1)' } }, [
    el('div.row.wrap', null, [
      el('div', { text: '🌍', style: { fontSize: '1.6rem' } }),
      el('div.grow', null, [
        el('b', { text: 'Sign in to join the global leaderboards' }),
        el('div.dim', { style: { fontSize: '.82rem' }, text: 'Free, no email needed. Your progress syncs across devices too.' }),
      ]),
      el('button.btn.primary.small', { onclick: () => go('account') }, ['Sign in']),
    ]),
  ]);
}

function offlineNotice() {
  return el('div.panel.panel-pad', null, [
    el('div.row', null, [
      el('div', { text: '📴', style: { fontSize: '1.5rem' } }),
      el('div.grow', null, [
        el('b', { text: 'Global boards are unreachable' }),
        el('div.dim', { style: { fontSize: '.82rem' }, text: 'Your scores are still saved on this device and will post when the connection returns.' }),
      ]),
    ]),
  ]);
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
