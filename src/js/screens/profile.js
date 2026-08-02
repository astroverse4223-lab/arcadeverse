/** Profile — identity, banner, badges, showcase and save management. */

import { el, formatNumber, formatTime, formatDate, relTime } from '../core/util.js';
import { state, touch, replaceState, resetState, flush } from '../core/store.js';
import { screen, sectionTitle, statBox, promptDialog, confirmDialog, emptyState } from '../ui/common.js';
import { getItem } from '../data/items.js';
import { levelProgress } from '../systems/progression.js';
import { achievementSummary, recentUnlocks, bump, evaluateAchievements } from '../systems/achievements.js';
import { favouriteGame } from '../systems/runs.js';
import { GAME_MAP } from '../data/games.js';
import { toast } from '../core/fx.js';
import { sfx } from '../core/audio.js';
import { go, refresh } from '../ui/router.js';
import { personalBests } from '../systems/leaderboard.js';
import { EGGS } from '../systems/rewards.js';

export function profileScreen() {
  const p = levelProgress();
  const ach = achievementSummary();
  const fav = favouriteGame();
  const banner = getItem(state.equipped.banner);
  const frame = getItem(state.equipped.frame);
  const titleItem = getItem(state.equipped.title);

  const bannerNode = el('div', {
    style: {
      height: '150px',
      borderRadius: 'var(--radius)',
      background: banner?.css || 'linear-gradient(135deg,#00e5ff33,#ff2fd033)',
      position: 'relative',
      overflow: 'hidden',
      border: '1px solid var(--line)',
    },
  }, [
    el('div', {
      style: {
        position: 'absolute', inset: '0',
        background: 'radial-gradient(80% 120% at 20% 100%, rgba(0,0,0,.55), transparent)',
      },
    }),
  ]);

  const identity = el('div.panel.panel-pad', null, [
    bannerNode,
    el('div.row.mt', null, [
      el(`div.avatar${frame?.spin ? '.frame-spin' : ''}`, {
        text: state.equipped.avatar,
        style: { '--frame-color': frame?.color || 'var(--neon-1)', width: '82px', height: '82px', fontSize: '2.6rem' },
      }),
      el('div.grow', null, [
        el('h2', { text: state.profile.name }),
        el('div', { style: { color: 'var(--neon-3)', letterSpacing: '.1em', textTransform: 'uppercase', fontSize: '.8rem' }, text: titleItem?.label || 'Newcomer' }),
        el('div.dim.mt-sm', { style: { fontSize: '.82rem' }, text: state.profile.bio || 'No bio set.' }),
      ]),
      el('div.lvl', { style: { minWidth: '80px', padding: '10px 14px' } }, [
        el('b', { style: { fontSize: '1.8rem' }, text: String(p.level) }),
        el('small', { text: 'LEVEL' }),
      ]),
    ]),
    el('div.mt', null, [
      el('div.bar.gold', null, [el('i', { style: { width: `${Math.round(p.pct * 100)}%` } })]),
      el('div.dim.mt-sm', { style: { fontSize: '.78rem' }, text: `${formatNumber(p.have)} / ${formatNumber(p.need)} XP · ${formatNumber(state.progress.totalXp)} lifetime XP` }),
    ]),
    el('div.row.wrap.mt', null, [
      el('button.btn.small', { onclick: renameProfile }, ['✏️ Rename']),
      el('button.btn.small', { onclick: editBio }, ['📝 Edit bio']),
      el('button.btn.small', { onclick: () => go('customize') }, ['🎨 Customise']),
      el('button.btn.small', { onclick: () => go('shop') }, ['🛒 Shop']),
    ]),
  ]);

  const body = [
    identity,

    sectionTitle('At a glance'),
    el('div.stat-strip', null, [
      statBox('Games played', formatNumber(state.stats.gamesPlayed)),
      statBox('Hours played', (state.stats.timePlayed / 3600).toFixed(1)),
      statBox('Achievements', `${ach.done}/${ach.total}`),
      statBox('Coins', formatNumber(state.progress.coins)),
      statBox('Gems', formatNumber(state.progress.gems)),
      statBox('Login streak', state.login.streak || 0),
      statBox('Favourite', fav ? fav.name : '—'),
      statBox('Member since', formatDate(state.createdAt)),
    ]),

    sectionTitle('Achievement showcase'),
    showcase(),

    sectionTitle('Personal bests'),
    bestsGrid(),

    sectionTitle('Easter eggs', el('span.dim', { style: { fontSize: '.78rem' }, text: `${state.easterEggs.length}/${EGGS.length} found` })),
    el('div.game-grid', null, EGGS.map((egg) => {
      const found = state.easterEggs.includes(egg.id);
      return el(`div.card${found ? '' : ''}`, { style: found ? { borderColor: 'var(--neon-3)' } : null }, [
        el('div.row', null, [
          el('div', { text: found ? '🥚' : '❔', style: { fontSize: '1.5rem' } }),
          el('div.grow', null, [
            el('b', { text: found ? `Found: ${egg.id}` : 'Undiscovered' }),
            el('div.dim', { style: { fontSize: '.8rem' }, text: egg.hint }),
          ]),
        ]),
      ]);
    })),

    sectionTitle('Save data'),
    el('div.panel.panel-pad', null, [
      el('p.dim', { text: 'Progress saves automatically. Export a backup to move your profile to another machine — this is the "cloud backup" hook and writes a plain JSON file you control.' }),
      el('div.row.wrap.mt', null, [
        el('button.btn', { onclick: exportSave }, ['⬆️ Export backup']),
        el('button.btn', { onclick: importSave }, ['⬇️ Import backup']),
        el('button.btn.danger', { onclick: hardReset }, ['🗑️ Reset everything']),
      ]),
      el('div.dim.mt-sm', { style: { fontSize: '.78rem' }, text: `Last played ${relTime(state.stats.lastPlayed)} · ${state.stats.sessions} sessions` }),
    ]),
  ];

  return screen('Profile', 'Your identity across the arcade', body);
}

function showcase() {
  const recent = recentUnlocks(8);
  if (!recent.length) return emptyState('🏆', 'No achievements yet', 'Your showcase fills up as you unlock trophies.');
  return el('div.ach-grid', null, recent.map((a) => el(`div.card.ach.tier-${a.tier}.unlocked`, null, [
    el('div.ico', { text: a.icon }),
    el('div.body', null, [
      el('b', { text: a.name }),
      el('small', { text: a.desc }),
      el('div.when', { text: relTime(state.achievements[a.id]?.at) }),
    ]),
  ])));
}

function bestsGrid() {
  const bests = personalBests(10);
  if (!bests.length) return emptyState('🎮', 'No records yet', 'Play a few games to fill this in.');
  return el('div.stat-strip', null, bests.map((b) =>
    el('div.stat-box.panel', null, [
      el('div.v', { text: formatNumber(b.best) }),
      el('div.k', { text: `${GAME_MAP[b.id]?.emoji ?? ''} ${b.name}` }),
    ])));
}

function renameProfile() {
  promptDialog({
    title: 'Change username',
    label: 'Username',
    value: state.profile.name,
    onSubmit: (name) => {
      state.profile.name = name;
      bump('renames');
      touch('profile');
      sfx('confirm');
      evaluateAchievements();
      toast({ title: 'Username updated', body: name, icon: '🪪' });
      refresh();
    },
  });
}

function editBio() {
  promptDialog({
    title: 'Edit bio',
    label: 'Short bio',
    value: state.profile.bio,
    maxLength: 120,
    onSubmit: (bio) => {
      state.profile.bio = bio;
      touch('profile');
      refresh();
    },
  });
}

async function exportSave() {
  await flush();
  if (window.arcade?.save?.export) {
    const res = await window.arcade.save.export(JSON.parse(JSON.stringify(state)));
    if (res?.ok) toast({ title: 'Backup saved', body: res.path, icon: '💾' });
  } else {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: 'arcadeverse-backup.json' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({ title: 'Backup downloaded', icon: '💾' });
  }
}

async function importSave() {
  if (!window.arcade?.save?.import) {
    toast({ title: 'Import needs the desktop app', icon: '⚠️' });
    return;
  }
  const res = await window.arcade.save.import();
  if (!res?.ok) {
    if (res?.error) toast({ title: 'Import failed', body: res.error, icon: '⚠️' });
    return;
  }
  confirmDialog({
    title: 'Replace your current save?',
    body: 'Importing overwrites all local progress, unlocks and statistics. This cannot be undone.',
    confirmText: 'Import and replace',
    danger: true,
    onConfirm: async () => {
      replaceState(res.data);
      await flush();
      toast({ title: 'Backup imported', icon: '✅' });
      window.location.reload();
    },
  });
}

function hardReset() {
  confirmDialog({
    title: 'Reset everything?',
    body: 'This erases your level, coins, unlocks, achievements, statistics and high scores. There is no undo.',
    confirmText: 'Erase my save',
    danger: true,
    onConfirm: async () => {
      resetState();
      await flush();
      window.location.reload();
    },
  });
}
