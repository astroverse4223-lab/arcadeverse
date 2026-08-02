/** Shared UI widgets: screen scaffolding, player card, modals, confirm dialogs. */

import { el, clear, formatNumber, escapeHtml } from '../core/util.js';
import { state } from '../core/store.js';
import { sfx } from '../core/audio.js';
import { back, go } from './router.js';
import { levelProgress } from '../systems/progression.js';
import { getItem } from '../data/items.js';

/** Standard screen shell: header with back button + scrollable body. */
export function screen(title, subtitle, bodyChildren, { actions = null, onBack = null, scroll = true } = {}) {
  const node = el('div.screen');
  const head = el('div.screen-head', null, [
    el('button.back', { onclick: () => (onBack ? onBack() : back()), 'aria-label': 'Back' }, ['←']),
    el('div.titles', null, [
      el('h1', { text: title }),
      subtitle ? el('div.sub', { text: subtitle }) : null,
    ]),
    actions ? el('div.head-actions', null, [].concat(actions)) : null,
  ]);
  node.appendChild(head);

  const body = el(scroll ? 'div.screen-scroll' : 'div.grow', null, [].concat(bodyChildren));
  node.appendChild(body);
  node.__body = body;
  return node;
}

export function sectionTitle(text, extra = null) {
  return el('div.section-title', null, [
    el('h2', { text }),
    el('div.rule'),
    extra,
  ]);
}

/** Compact player identity chip used on the home screen and profile. */
export function playerCard({ onClick } = {}) {
  const p = levelProgress();
  const frame = getItem(state.equipped.frame);
  const titleItem = getItem(state.equipped.title);

  const avatar = el(`div.avatar${frame?.spin ? '.frame-spin' : ''}${state.equipped.frame === 'frame-none' ? '.frame-none' : ''}`, {
    text: state.equipped.avatar || '👾',
    style: { '--frame-color': frame?.color || 'var(--neon-1)' },
  });

  return el('div.player-card', {
    onclick: onClick || (() => go('profile')),
    tabindex: '0',
    onkeydown: (e) => { if (e.key === 'Enter') (onClick || (() => go('profile')))(); },
  }, [
    avatar,
    el('div.who', null, [
      el('div.name', { text: state.profile.name }),
      el('div.title-txt', { text: titleItem?.label || 'Newcomer' }),
    ]),
    el('div.lvl', null, [el('b', { text: String(p.level) }), el('small', { text: 'LVL' })]),
    el('div.xp', null, [
      el('div.bar', null, [el('i', { style: { width: `${Math.round(p.pct * 100)}%` } })]),
      el('small', { text: `${formatNumber(p.have)} / ${formatNumber(p.need)} XP` }),
    ]),
  ]);
}

export function currencyChip() {
  return el('div.currency', null, [
    el('span.coin', { text: `🪙 ${formatNumber(state.progress.coins)}` }),
    el('span', { text: '·', style: { opacity: .3 } }),
    el('span.gem', { text: `💎 ${formatNumber(state.progress.gems)}` }),
  ]);
}

export function statBox(label, value) {
  return el('div.stat-box.panel', null, [
    el('div.v', { text: String(value) }),
    el('div.k', { text: label }),
  ]);
}

export function progressBar(pct, { gold = false, thin = false } = {}) {
  return el(`div.bar${gold ? '.gold' : ''}${thin ? '.thin' : ''}`, null, [
    el('i', { style: { width: `${Math.round(Math.max(0, Math.min(1, pct)) * 100)}%` } }),
  ]);
}

export function emptyState(icon, title, body) {
  return el('div.empty', null, [
    el('div.big', { text: icon }),
    el('b', { text: title }),
    body ? el('small', { text: body }) : null,
  ]);
}

/* ------------------------------------------------------------------ *
 * Modals                                                              *
 * ------------------------------------------------------------------ */

let openModal = null;

export function modal(content, { wide = false, onClose = null, dismissable = true } = {}) {
  closeModal(true);
  const root = document.getElementById('modal-root');
  const panel = el(`div.modal.panel${wide ? '.wide' : ''}`, null, [].concat(content));
  const backdrop = el('div.modal-backdrop', {
    onclick: (e) => { if (e.target === backdrop && dismissable) closeModal(); },
  }, [panel]);

  root.appendChild(backdrop);
  openModal = { backdrop, onClose, dismissable };

  const escHandler = (e) => {
    if (e.key === 'Escape' && dismissable) { e.stopPropagation(); closeModal(); }
  };
  document.addEventListener('keydown', escHandler, true);
  openModal.escHandler = escHandler;

  sfx('click');
  return { close: () => closeModal(true), panel };
}

/**
 * @param {boolean} force close even a modal marked `dismissable: false`.
 *
 * A non-dismissable modal is mid-transaction — the spin wheel has not paid out
 * yet — so a stray Escape must not tear it down and hand back a free spin.
 * Only the modal's own controls may force it closed.
 */
export function closeModal(force = false) {
  if (!openModal) return false;
  if (!openModal.dismissable && !force) return false;
  document.removeEventListener('keydown', openModal.escHandler, true);
  openModal.backdrop.remove();
  openModal.onClose?.();
  openModal = null;
  return true;
}

export const isModalOpen = () => !!openModal;

export function confirmDialog({ title, body, confirmText = 'Confirm', danger = false, onConfirm }) {
  modal([
    el('h2', { text: title }),
    el('p.dim.mt-sm', { text: body }),
    el('div.modal-actions', null, [
      el('button.btn.ghost', { onclick: () => closeModal() }, ['Cancel']),
      el(`button.btn.${danger ? 'danger' : 'primary'}`, {
        onclick: () => { closeModal(); onConfirm?.(); },
      }, [confirmText]),
    ]),
  ]);
}

export function promptDialog({ title, label, value = '', maxLength = 24, onSubmit }) {
  const input = el('input.input', { value, maxlength: String(maxLength), autofocus: true });
  const submit = () => {
    const v = input.value.trim();
    if (!v) return;
    closeModal();
    onSubmit?.(v);
  };
  modal([
    el('h2', { text: title }),
    el('div.field.mt', null, [el('label', { text: label }), input]),
    el('div.modal-actions', null, [
      el('button.btn.ghost', { onclick: () => closeModal() }, ['Cancel']),
      el('button.btn.primary', { onclick: submit }, ['Save']),
    ]),
  ]);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  setTimeout(() => input.focus(), 60);
}

/* ------------------------------------------------------------------ *
 * Controls                                                            *
 * ------------------------------------------------------------------ */

export function toggleRow(label, description, getValue, setValue) {
  const btn = el('div.toggle', {
    role: 'switch',
    tabindex: '0',
    'aria-checked': getValue() ? 'true' : 'false',
  });
  const flip = () => {
    const next = !getValue();
    setValue(next);
    btn.setAttribute('aria-checked', next ? 'true' : 'false');
    sfx('toggle');
  };
  btn.addEventListener('click', flip);
  btn.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });

  return el('div.setting-row', null, [
    el('div.label', null, [el('b', { text: label }), description ? el('small', { text: description }) : null]),
    el('div.control', null, [btn]),
  ]);
}

export function sliderRow(label, description, { min = 0, max = 1, step = 0.05, format = (v) => `${Math.round(v * 100)}%` }, getValue, setValue) {
  const valueNode = el('span.value', { text: format(getValue()) });
  const input = el('input', {
    type: 'range',
    min: String(min),
    max: String(max),
    step: String(step),
    value: String(getValue()),
  });
  const paint = () => {
    const pct = ((Number(input.value) - min) / (max - min)) * 100;
    input.style.setProperty('--fill', `${pct}%`);
  };
  paint();
  input.addEventListener('input', () => {
    const v = Number(input.value);
    setValue(v);
    valueNode.textContent = format(v);
    paint();
  });

  return el('div.setting-row', null, [
    el('div.label', null, [el('b', { text: label }), description ? el('small', { text: description }) : null]),
    el('div.control', null, [input, valueNode]),
  ]);
}

export function selectRow(label, description, options, getValue, setValue) {
  const select = el('select.select');
  for (const opt of options) {
    select.appendChild(el('option', { value: opt.value, selected: opt.value === getValue() }, [opt.label]));
  }
  select.addEventListener('change', () => { setValue(select.value); sfx('click'); });

  return el('div.setting-row', null, [
    el('div.label', null, [el('b', { text: label }), description ? el('small', { text: description }) : null]),
    el('div.control', null, [select]),
  ]);
}

export function buttonRow(label, description, buttons) {
  return el('div.setting-row', null, [
    el('div.label', null, [el('b', { text: label }), description ? el('small', { text: description }) : null]),
    el('div.control', null, [].concat(buttons)),
  ]);
}

/** Tab strip that swaps the content of a container. */
export function tabs(items, onSelect, initial = 0) {
  const strip = el('div.tabs');
  const buttons = items.map((item, i) => {
    const b = el(`div.tab${i === initial ? '.active' : ''}`, {
      text: item.label,
      tabindex: '0',
      onclick: () => select(i),
      onkeydown: (e) => { if (e.key === 'Enter') select(i); },
    });
    strip.appendChild(b);
    return b;
  });

  function select(i) {
    buttons.forEach((b, j) => b.classList.toggle('active', i === j));
    sfx('click');
    onSelect(items[i], i);
  }

  strip.select = select;
  return strip;
}
