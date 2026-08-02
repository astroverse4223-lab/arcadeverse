/**
 * On-screen touch controls.
 *
 * Games declare a scheme in their `config.touch`; this module renders the
 * matching overlay and feeds it into the same action layer the keyboard and
 * gamepad use, so no game contains touch-specific logic.
 *
 *   touch: {
 *     pad: 'dpad' | 'dpad-h' | 'dpad-v' | 'stick' | null,
 *     buttons: [{ action, label, hint }],
 *     swipe: boolean,        // flick anywhere = a directional press
 *     tap: 'action',         // tapping the play area presses this action
 *     hint: 'Swipe to steer',
 *     landscape: boolean,    // suggest rotating the device
 *   }
 */

import { el, clamp, TAU } from '../core/util.js';
import { setVirtualAction, setVirtualAxis, setSwipeEnabled, clearVirtual, isTouchDevice, pushTyped } from '../core/input.js';
import { state } from '../core/store.js';

const DPAD_ACTIONS = { up: 'up', down: 'down', left: 'left', right: 'right' };

export class TouchControls {
  /**
   * @param {HTMLElement} host element the overlay is appended to
   * @param {object} scheme  the game's `config.touch`
   */
  constructor(host, scheme = {}) {
    this.host = host;
    this.scheme = scheme || {};
    this.root = null;
    this.stick = null;
    this.activePointers = new Map();
    this.build();
  }

  static shouldShow(scheme) {
    if (state.settings.touchControls === 'never') return false;
    if (state.settings.touchControls === 'always') return true;
    return isTouchDevice;
  }

  build() {
    const s = this.scheme;
    setSwipeEnabled(!!s.swipe);

    if (!TouchControls.shouldShow(s)) return;

    this.root = el('div.touch-controls');

    if (s.pad === 'stick') this.root.appendChild(this.buildStick());
    else if (s.pad) this.root.appendChild(this.buildDpad(s.pad));

    if (s.buttons?.length) {
      const cluster = el('div.tc-buttons');
      for (const b of s.buttons) cluster.appendChild(this.buildButton(b));
      this.root.appendChild(cluster);
    }

    if (s.keyboard) this.root.appendChild(this.buildKeyboardProxy());

    if (s.hint) {
      this.root.appendChild(el('div.tc-hint', { text: s.hint }));
    }

    this.host.appendChild(this.root);
  }

  /**
   * Typing games need the phone's soft keyboard. A focusable off-screen input
   * summons it; its `input` events are forwarded into the typed-character
   * buffer, so the game reads them exactly as it reads physical keystrokes.
   *
   * Only built on touch devices — focusing an input on desktop would swallow
   * the real keystrokes the game is waiting for.
   */
  buildKeyboardProxy() {
    const wrap = el('div.tc-keyboard');
    const field = el('input.tc-field', {
      type: 'text',
      autocomplete: 'off',
      autocorrect: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      'aria-label': 'Typing input',
    });

    field.addEventListener('input', () => {
      if (field.value) pushTyped(field.value);
      field.value = '';
    });
    // Chrome fires deleteContentBackward without an input value to diff.
    field.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'deleteContentBackward') pushTyped('\b');
      if (e.inputType === 'insertLineBreak') pushTyped('\n');
    });
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') pushTyped('\n');
    });

    const button = el('div.tc-btn.tc-kb', { text: '⌨' });
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      field.focus();
    });

    wrap.append(field, button);
    this.keyboardField = field;
    // Opening the keyboard immediately is what a player expects here.
    setTimeout(() => field.focus(), 350);
    return wrap;
  }

  /* ---------------- d-pad ---------------- */

  buildDpad(kind) {
    const pad = el(`div.tc-dpad.tc-${kind}`);
    const dirs = kind === 'dpad-h' ? ['left', 'right']
      : kind === 'dpad-v' ? ['up', 'down']
        : ['up', 'down', 'left', 'right'];

    for (const dir of dirs) {
      const key = el(`div.tc-key.tc-${dir}`, {
        'aria-label': dir,
        html: ARROWS[dir],
      });
      this.bindHold(key, DPAD_ACTIONS[dir]);
      pad.appendChild(key);
    }
    return pad;
  }

  /* ---------------- thumbstick ---------------- */

  buildStick() {
    const base = el('div.tc-stick');
    const knob = el('div.tc-knob');
    base.appendChild(knob);

    let pointerId = null;
    const radius = 52;

    const move = (e) => {
      if (pointerId !== e.pointerId) return;
      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) {
        dx = (dx / dist) * radius;
        dy = (dy / dist) * radius;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const nx = dx / radius;
      const ny = dy / radius;
      setVirtualAxis(nx, ny);
      // Mirror onto the digital actions so games that only read down() work.
      setVirtualAction('left', nx < -0.35);
      setVirtualAction('right', nx > 0.35);
      setVirtualAction('up', ny < -0.35);
      setVirtualAction('down', ny > 0.35);
    };

    const release = (e) => {
      if (pointerId !== e.pointerId) return;
      pointerId = null;
      knob.style.transform = '';
      setVirtualAxis(0, 0);
      for (const a of ['left', 'right', 'up', 'down']) setVirtualAction(a, false);
    };

    base.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pointerId = e.pointerId;
      base.setPointerCapture(e.pointerId);
      move(e);
    });
    base.addEventListener('pointermove', move);
    base.addEventListener('pointerup', release);
    base.addEventListener('pointercancel', release);

    this.stick = base;
    return base;
  }

  /* ---------------- buttons ---------------- */

  buildButton({ action, label, hint }) {
    const btn = el('div.tc-btn', { 'aria-label': hint || action, text: label || '' });
    this.bindHold(btn, action);
    return btn;
  }

  /** Press-and-hold binding that survives fingers sliding off the control. */
  bindHold(node, action) {
    const press = (e) => {
      e.preventDefault();
      e.stopPropagation();
      node.classList.add('active');
      node.setPointerCapture?.(e.pointerId);
      this.activePointers.set(e.pointerId, action);
      setVirtualAction(action, true);
    };
    const release = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.delete(e.pointerId);
      node.classList.remove('active');
      setVirtualAction(action, false);
    };
    node.addEventListener('pointerdown', press);
    node.addEventListener('pointerup', release);
    node.addEventListener('pointercancel', release);
    node.addEventListener('pointerleave', release);
  }

  destroy() {
    clearVirtual();
    setSwipeEnabled(false);
    this.root?.remove();
    this.root = null;
  }
}

const ARROWS = {
  up: '&#9650;',
  down: '&#9660;',
  left: '&#9664;',
  right: '&#9654;',
};

/* ------------------------------------------------------------------ *
 * Shared scheme presets, so games stay declarative                    *
 * ------------------------------------------------------------------ */

export const TOUCH = {
  /** Grid movement: d-pad plus flick-to-turn. */
  dpad: (buttons = []) => ({ pad: 'dpad', swipe: true, buttons, hint: 'Swipe or use the pad to steer' }),

  /** Free movement: analog thumbstick plus action buttons. */
  stick: (buttons = []) => ({ pad: 'stick', buttons, hint: 'Drag the stick to move' }),

  /** One-button games. */
  tap: (label = 'Tap anywhere to play') => ({ tap: 'action', hint: label }),

  /** Paddle games driven by pointer position. */
  drag: (hint = 'Drag to move the paddle') => ({ tap: 'action', hint }),

  /** Slide-to-merge puzzles. */
  swipe: (hint = 'Swipe to slide the board') => ({ swipe: true, hint }),

  /** Pure pointer games (tap the thing you mean). */
  pointer: (hint = null) => (hint ? { hint } : {}),
};
