/** Achievements — filterable trophy wall with tier progress and a showcase. */

import { el, clear, formatNumber, relTime } from '../core/util.js';
import { state } from '../core/store.js';
import { screen, sectionTitle, emptyState, progressBar, statBox } from '../ui/common.js';
import { ACHIEVEMENTS, TIERS, TIER_ORDER } from '../data/achievements.js';
import { achievementSummary, progressOf } from '../systems/achievements.js';
import { GAME_MAP } from '../data/games.js';
import { sfx } from '../core/audio.js';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unlocked', label: 'Unlocked' },
  { id: 'locked', label: 'In progress' },
  { id: 'close', label: 'Nearly there' },
  { id: 'secret', label: 'Hidden' },
  ...TIER_ORDER.map((t) => ({ id: t, label: TIERS[t].label })),
];

let activeFilter = 'all';
let query = '';

export function achievementsScreen() {
  const summary = achievementSummary();
  const grid = el('div.ach-grid.stagger');

  const search = el('input.input.search', { type: 'search', placeholder: 'Search achievements…', value: query });
  search.addEventListener('input', () => { query = search.value; render(); });

  const filterTabs = el('div.tabs', null, FILTERS.map((f) =>
    el(`div.tab${f.id === activeFilter ? '.active' : ''}`, {
      text: f.label,
      onclick: (e) => {
        activeFilter = f.id;
        [...filterTabs.children].forEach((n) => n.classList.remove('active'));
        e.target.classList.add('active');
        sfx('click');
        render();
      },
    })));

  const tierStrip = el('div.stat-strip', null, TIER_ORDER.map((t) => {
    const data = summary.byTier[t] || { done: 0, total: 0 };
    return el(`div.stat-box.panel.tier-${t}`, null, [
      el('div.v', { text: `${data.done}/${data.total}`, style: { color: 'var(--tier)' } }),
      el('div.k', { text: TIERS[t].label }),
    ]);
  }));

  const overall = el('div.panel.panel-pad', null, [
    el('div.row', null, [
      el('h2', { text: `${summary.done} of ${summary.total} unlocked` }),
      el('div.grow'),
      el('span.chip.gold', { text: `${Math.round(summary.pct * 100)}%` }),
    ]),
    el('div.mt-sm', null, [progressBar(summary.pct, { gold: true })]),
  ]);

  const node = screen('Achievements', 'Bronze to Legendary, plus hidden and seasonal trophies', [
    overall,
    el('div.mt', null, [tierStrip]),
    sectionTitle('Browse'),
    el('div.row.wrap.gap-sm', null, [search, filterTabs]),
    el('div.mt', null, [grid]),
  ]);

  function render() {
    clear(grid);
    const list = filtered();
    if (!list.length) {
      grid.appendChild(emptyState('🏆', 'Nothing here yet', 'Try another filter.'));
      return;
    }
    list.slice(0, 400).forEach((a, i) => grid.appendChild(achCard(a, i)));
    if (list.length > 400) {
      grid.appendChild(el('div.dim.center', { text: `+ ${list.length - 400} more — narrow your filter to see them.` }));
    }
  }

  render();
  return node;
}

function filtered() {
  const q = query.trim().toLowerCase();
  let list = ACHIEVEMENTS.filter((a) => {
    const p = progressOf(a.id);
    switch (activeFilter) {
      case 'unlocked': return p.done;
      case 'locked': return !p.done;
      case 'close': return !p.done && p.pct >= 0.5;
      case 'secret': return a.secret;
      case 'all': return true;
      default: return a.tier === activeFilter;
    }
  });

  if (q) {
    list = list.filter((a) => a.name.toLowerCase().includes(q) || a.desc.toLowerCase().includes(q));
  }

  // Unlocked first within a tier ordering, then by progress.
  return list.sort((a, b) => {
    const pa = progressOf(a.id);
    const pb = progressOf(b.id);
    if (pa.done !== pb.done) return pa.done ? -1 : 1;
    if (pa.done && pb.done) return pb.at - pa.at;
    return pb.pct - pa.pct;
  });
}

function achCard(a, index) {
  const p = progressOf(a.id);
  const hidden = a.secret && !p.done;

  return el(`div.card.ach.tier-${a.tier}${p.done ? '.unlocked' : '.locked'}${hidden ? '.secret' : ''}`, {
    style: { animationDelay: `${Math.min(index, 24) * 18}ms` },
  }, [
    el('div.ico', { text: hidden ? '❔' : a.icon }),
    el('div.body', null, [
      el('b', { text: hidden ? 'Hidden achievement' : a.name }),
      el('small', { text: hidden ? 'Unlock it to reveal what it was.' : a.desc }),
      !p.done ? el('div.bar.thin.mt-sm', null, [el('i', { style: { width: `${Math.round(p.pct * 100)}%` } })]) : null,
      !p.done && !hidden
        ? el('div.when', { text: `${formatNumber(p.value)} / ${formatNumber(p.target)}` })
        : null,
      p.done ? el('div.when', { text: `Unlocked ${relTime(p.at)} · +${a.xp} XP · +${a.coins} coins` }) : null,
    ]),
  ]);
}
