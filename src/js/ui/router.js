/** Screen router with animated transitions and a navigation history stack. */

import { bus, EV } from '../core/bus.js';
import { sfx } from '../core/audio.js';
import { el, clear } from '../core/util.js';
import { state, touch } from '../core/store.js';
import { bump } from '../systems/achievements.js';

const routes = new Map();
const history = [];
let root = null;
let current = null;
let navigating = false;

/**
 * @param {string} name
 * @param {(params: object) => HTMLElement | Promise<HTMLElement>} factory
 *        The returned element may expose `onLeave()` for cleanup.
 */
export function register(name, factory) {
  routes.set(name, factory);
}

export function initRouter(mountPoint) {
  root = mountPoint;
  bus.on(EV.NAVIGATE, ({ name, params, replace }) => go(name, params, { replace }));
}

export async function go(name, params = {}, { replace = false, back = false, silent = false } = {}) {
  if (navigating) return;
  const factory = routes.get(name);
  if (!factory) {
    console.warn(`[router] unknown screen "${name}"`);
    return;
  }
  if (current?.name === name && !replace && JSON.stringify(current.params) === JSON.stringify(params)) return;

  navigating = true;
  if (!silent) sfx(back ? 'back' : 'confirm');

  // Track screen exploration for the "Menu Explorer" achievement.
  state.stats.seenScreens ??= {};
  if (!state.stats.seenScreens[name]) {
    state.stats.seenScreens[name] = true;
    state.stats.records.screensSeen = Object.keys(state.stats.seenScreens).length;
    touch('screens');
  }

  const previous = current;
  if (previous && !replace && !back) history.push({ name: previous.name, params: previous.params });

  let node;
  try {
    node = await factory(params);
  } catch (err) {
    console.error(`[router] failed to build "${name}"`, err);
    node = el('div.screen', null, [
      el('div.empty', null, [el('div.big', { text: '💥' }), el('b', { text: 'This screen failed to load' }), el('small', { text: String(err?.message || err) })]),
    ]);
  }

  node.classList.add('screen', back ? 'enter-back' : 'enter');
  root.appendChild(node);

  if (previous?.node) {
    const old = previous.node;
    old.classList.remove('enter', 'enter-back');
    old.classList.add('exit');
    previous.node.onLeave?.();
    setTimeout(() => old.remove(), 260);
  }

  current = { name, params, node };
  bus.emit(EV.SCREEN_CHANGED, { name, params });
  setTimeout(() => { navigating = false; }, 200);
}

export function back() {
  const previous = history.pop();
  if (previous) go(previous.name, previous.params, { back: true });
  else go('home', {}, { back: true });
}

export const currentScreen = () => current?.name ?? null;
export const canGoBack = () => history.length > 0;

/** Rebuild the active screen in place — used after settings that change layout. */
export function refresh() {
  if (!current) return;
  const { name, params } = current;
  current = null;
  go(name, params, { replace: true, silent: true });
}
