/** Shop and Customisation — buying cosmetics and equipping them. */

import { el, clear, formatNumber } from '../core/util.js';
import { state, touch, owns, unlockItem, addCoins } from '../core/store.js';
import { screen, sectionTitle, currencyChip, emptyState, confirmDialog } from '../ui/common.js';
import { ITEMS, ITEM_TYPES, itemsOfType, getItem, RARITY_CLASS } from '../data/items.js';
import { sfx } from '../core/audio.js';
import { toast, confetti } from '../core/fx.js';
import { applyTheme } from '../ui/theme.js';
import { evaluateAchievements, bump } from '../systems/achievements.js';
import { go, refresh } from '../ui/router.js';
import { playMusic } from '../core/audio.js';

let shopTab = 'theme';
let shopFilter = 'all';

export function shopScreen() {
  const grid = el('div.shop-grid.stagger');

  const typeTabs = el('div.tabs', null, ITEM_TYPES.map((t) =>
    el(`div.tab${t.id === shopTab ? '.active' : ''}`, {
      text: `${t.icon} ${t.label}`,
      onclick: (e) => {
        shopTab = t.id;
        [...typeTabs.children].forEach((n) => n.classList.remove('active'));
        e.target.classList.add('active');
        sfx('click');
        render();
      },
    })));

  const filterTabs = el('div.tabs', null, [
    { id: 'all', label: 'All' },
    { id: 'available', label: 'Can buy' },
    { id: 'owned', label: 'Owned' },
    { id: 'locked', label: 'Locked' },
  ].map((f) => el(`div.tab${f.id === shopFilter ? '.active' : ''}`, {
    text: f.label,
    onclick: (e) => {
      shopFilter = f.id;
      [...filterTabs.children].forEach((n) => n.classList.remove('active'));
      e.target.classList.add('active');
      sfx('click');
      render();
    },
  })));

  const node = screen('Shop', 'Spend coins on themes, avatars, trails, pets, music and game skins', [
    el('div.row.wrap.gap-sm', null, [typeTabs]),
    el('div.row.wrap.gap-sm.mt-sm', null, [filterTabs]),
    el('div.mt', null, [grid]),
  ], { actions: [currencyChip()] });

  function render() {
    clear(grid);
    const list = itemsOfType(shopTab).filter((item) => {
      const owned = owns(item.id);
      const affordable = state.progress.coins >= item.price;
      const levelOk = state.progress.level >= item.level;
      switch (shopFilter) {
        case 'owned': return owned;
        case 'available': return !owned && affordable && levelOk;
        case 'locked': return !owned && (!levelOk || !affordable);
        default: return true;
      }
    });

    if (!list.length) {
      grid.appendChild(emptyState('🛒', 'Nothing here', 'Try a different filter or category.'));
      return;
    }
    list.forEach((item, i) => grid.appendChild(shopCard(item, i, render)));
  }

  render();
  return node;
}

function shopCard(item, index, rerender) {
  const owned = owns(item.id);
  const levelOk = state.progress.level >= item.level;
  const affordable = state.progress.coins >= item.price;
  const equipped = state.equipped[item.type] === item.value;

  const buy = () => {
    if (owned || !levelOk) { sfx('error'); return; }
    if (!affordable) {
      sfx('error');
      toast({ title: 'Not enough coins', body: `You need ${formatNumber(item.price - state.progress.coins)} more`, icon: '🪙' });
      return;
    }
    confirmDialog({
      title: `Buy ${item.name}?`,
      body: `This costs ${formatNumber(item.price)} coins. You have ${formatNumber(state.progress.coins)}.`,
      confirmText: 'Buy',
      onConfirm: () => {
        addCoins(-item.price);
        unlockItem(item.id);
        sfx('unlock');
        confetti({ count: 60 });
        toast({ title: `${item.name} unlocked`, body: 'Equip it from Customise', icon: '✨' });
        evaluateAchievements();
        rerender();
      },
    });
  };

  return el(`div.card.shop-item.${RARITY_CLASS[item.rarity] || 'tier-common'}`, {
    style: { animationDelay: `${Math.min(index, 24) * 18}ms` },
  }, [
    el('div.preview', null, [preview(item)]),
    el('div.nm', { text: item.name }),
    el('div.row.center', { style: { justifyContent: 'center', gap: '6px' } }, [
      el('span.tier-dot'),
      el('span.dim', { style: { fontSize: '.72rem', textTransform: 'uppercase', letterSpacing: '.08em' }, text: item.rarity }),
    ]),
    el('div.price', { text: owned ? 'Owned' : item.price === 0 ? 'Free' : `🪙 ${formatNumber(item.price)}` }),
    owned
      ? el(`button.btn.small${equipped ? '.primary' : ''}`, {
        onclick: () => { equip(item); rerender(); },
      }, [equipped ? 'Equipped' : 'Equip'])
      : !levelOk
        ? el('button.btn.small.disabled', null, [`🔒 Level ${item.level}`])
        : el(`button.btn.small${affordable ? '.primary' : '.disabled'}`, { onclick: buy }, ['Buy']),
  ]);
}

function preview(item) {
  switch (item.type) {
    case 'theme':
      return el('div', {
        style: {
          width: '100%', height: '100%',
          background: `linear-gradient(135deg, ${item.c1}, ${item.c2})`,
          borderRadius: '8px',
        },
      });
    case 'banner':
      return el('div', { style: { width: '100%', height: '100%', background: item.css, borderRadius: '8px' } });
    case 'frame':
      return el('div', {
        style: {
          width: '46px', height: '46px', borderRadius: '50%',
          border: `3px ${item.spin ? 'dashed' : 'solid'} ${item.color}`,
          boxShadow: `0 0 16px ${item.color}`,
          animation: item.spin ? 'spin 6s linear infinite' : 'none',
        },
      });
    case 'trail':
    case 'snakeSkin':
      return el('div', {
        style: {
          width: '80%', height: '18px', borderRadius: '99px',
          background: item.colors ? `linear-gradient(90deg, ${item.colors.join(',')})` : 'rgba(255,255,255,.15)',
          boxShadow: item.colors ? `0 0 18px ${item.colors[0]}` : 'none',
        },
      });
    case 'bird':
    case 'ship':
    case 'paddle':
      return el('div', {
        style: {
          width: '44px', height: item.type === 'paddle' ? '14px' : '44px',
          borderRadius: item.type === 'paddle' ? '7px' : '50%',
          background: item.color || '#fff',
          boxShadow: `0 0 18px ${item.color || '#fff'}`,
        },
      });
    default:
      return el('span', { text: item.icon || item.glyph || '✨' });
  }
}

export function equip(item) {
  if (!owns(item.id)) { sfx('error'); return; }
  state.equipped[item.type] = item.value;

  if (item.type === 'theme') {
    state.settings.theme = item.value;
    applyTheme(item.value);
    const tried = new Set(state.stats.themesTried || []);
    tried.add(item.value);
    state.stats.themesTried = [...tried];
    state.stats.records.themesTried = tried.size;
  }
  if (item.type === 'avatar') state.profile.avatar = item.value;
  if (item.type === 'frame') state.profile.frame = item.value;
  if (item.type === 'title') state.profile.title = item.value;
  if (item.type === 'banner') state.profile.banner = item.value;
  if (item.type === 'music') playMusic(item.value, { restart: true });

  delete state.unlocks.seenNew[item.id];
  touch('equip');
  sfx('confirm');
  evaluateAchievements();
}

/* ------------------------------------------------------------------ *
 * Customisation screen — equip what you already own                   *
 * ------------------------------------------------------------------ */

export function customizeScreen() {
  const container = el('div');

  function render() {
    clear(container);
    for (const type of ITEM_TYPES) {
      const ownedItems = itemsOfType(type.id).filter((i) => owns(i.id));
      container.appendChild(sectionTitle(`${type.icon} ${type.label}`,
        el('span.dim', { style: { fontSize: '.78rem' }, text: `${ownedItems.length} of ${itemsOfType(type.id).length} owned` })));

      if (!ownedItems.length) {
        container.appendChild(el('div.dim', { style: { fontSize: '.86rem', marginBottom: '10px' }, text: 'Nothing owned yet — check the shop.' }));
        continue;
      }

      const grid = el('div.shop-grid');
      for (const item of ownedItems) {
        const equipped = state.equipped[type.id] === item.value;
        grid.appendChild(el(`div.card.shop-item.${RARITY_CLASS[item.rarity]}`, {
          style: equipped ? { boxShadow: '0 0 0 2px var(--neon-1)' } : null,
        }, [
          el('div.preview', null, [preview(item)]),
          el('div.nm', { text: item.name }),
          el(`button.btn.small${equipped ? '.primary' : ''}`, {
            onclick: () => { equip(item); render(); },
          }, [equipped ? '✓ Equipped' : 'Equip']),
        ]));
      }
      container.appendChild(grid);
    }
  }

  render();

  return screen('Customisation', 'Equip the items you own', [container], {
    actions: [
      currencyChip(),
      el('button.btn', { onclick: () => go('shop') }, ['🛒 Shop']),
    ],
  });
}
