/**
 * The Arcade Room — a virtual venue that grows as you level up. Each machine
 * is a game you have unlocked; locked cabinets show what you still need.
 */

import { el, formatNumber, pick } from '../core/util.js';
import { state, touch } from '../core/store.js';
import { screen, sectionTitle, progressBar, emptyState } from '../ui/common.js';
import { GAMES } from '../data/games.js';
import { go } from '../ui/router.js';
import { sfx } from '../core/audio.js';
import { findEgg } from '../systems/rewards.js';
import { levelProgress } from '../systems/progression.js';

/** Room tiers unlock as the player levels, adding decor and capacity. */
const ROOM_TIERS = [
  { level: 1, name: 'Back Room', blurb: 'One flickering bulb and a sticky floor.' },
  { level: 8, name: 'Corner Arcade', blurb: 'Neon in the window and a working change machine.' },
  { level: 18, name: 'Downtown Arcade', blurb: 'Star-pattern carpet and a prize counter.' },
  { level: 30, name: 'Mega Arcade', blurb: 'Two floors, a snack bar, and a tournament stage.' },
  { level: 50, name: 'ArcadeVerse HQ', blurb: 'The whole building is yours now.' },
];

export function arcadeScreen() {
  const level = state.progress.level;
  const tierIndex = Math.max(0, ROOM_TIERS.findLastIndex((t) => level >= t.level));
  const tier = ROOM_TIERS[tierIndex];
  const nextTier = ROOM_TIERS[tierIndex + 1];

  const unlocked = GAMES.filter((g) => (g.unlockLevel ?? 1) <= level);
  const locked = GAMES.filter((g) => (g.unlockLevel ?? 1) > level);

  // One machine in the room is subtly different — an easter egg.
  const oddOne = unlocked.length ? unlocked[(level * 7) % unlocked.length] : null;

  const room = el('div.arcade-room', null, [
    ...unlocked.map((game) => machine(game, false, game === oddOne)),
    ...locked.map((game) => machine(game, true)),
  ]);

  const body = [
    el('div.panel.panel-pad', null, [
      el('div.row', null, [
        el('div', { text: '🏛️', style: { fontSize: '2.6rem' } }),
        el('div.grow', null, [
          el('h2', { text: tier.name }),
          el('p.dim', { text: tier.blurb }),
        ]),
        el('span.chip.gold', { text: `${unlocked.length}/${GAMES.length} machines` }),
      ]),
      nextTier
        ? el('div.mt', null, [
          el('div.dim', { style: { fontSize: '.82rem' }, text: `Next expansion: ${nextTier.name} at level ${nextTier.level}` }),
          el('div.mt-sm', null, [progressBar(Math.min(1, level / nextTier.level), { gold: true })]),
        ])
        : el('div.dim.mt', { text: 'You own the whole building. Nothing left to expand.' }),
    ]),

    sectionTitle('Your floor'),
    room,

    locked.length
      ? el('div.dim.center.mt', { style: { fontSize: '.84rem' }, text: `${locked.length} more cabinets arrive as you level up.` })
      : null,
  ];

  return screen('Arcade Room', 'Your venue grows with every level', body, {
    actions: [
      el('button.btn', { onclick: () => go('library') }, ['Game list']),
      el('button.btn.primary', {
        onclick: () => { const g = pick(unlocked); if (g) go('game', { id: g.id }); },
      }, ['🎲 Play something']),
    ],
  });
}

function machine(game, locked, odd = false) {
  const s = state.stats.byGame[game.id] || { plays: 0, best: 0 };

  return el(`div.machine${locked ? '.locked' : ''}`, {
    dataset: { req: locked ? `Lv ${game.unlockLevel}` : '' },
    tabindex: locked ? '-1' : '0',
    style: { '--m1': game.g1, '--m2': game.g2 },
    onmouseenter: () => { if (!locked) sfx('hover'); },
    onclick: () => {
      if (locked) { sfx('error'); return; }
      if (odd) findEgg('machine');
      go('game', { id: game.id });
    },
    onkeydown: (e) => { if (e.key === 'Enter' && !locked) go('game', { id: game.id }); },
    title: locked ? `Unlocks at level ${game.unlockLevel}` : `${game.name} — ${s.plays} plays`,
  }, [
    el('div.marquee', { text: odd ? `${game.name} ?` : game.name }),
    el('div.screen-mini', { text: game.emoji }),
    s.best > 0 ? el('div', { style: { fontSize: '.56rem', marginTop: '5px', color: 'var(--neon-3)' }, text: `HI ${formatNumber(s.best)}` }) : null,
    el('div.panel-btns', null, [el('i'), el('i'), el('i')]),
  ]);
}
