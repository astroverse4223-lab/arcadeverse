/**
 * Unified input: keyboard, mouse, and Gamepad API behind one action layer.
 *
 * Games ask for actions ("left", "action") rather than raw keys, so rebinding
 * and controller remapping work everywhere without per-game code.
 */

import { bus } from './bus.js';
import { state, DEFAULT_KEYBINDS } from './store.js';
import { onTick } from './ticker.js';
import { unlockAudio } from './audio.js';
import { clamp } from './util.js';

const held = new Set();          // key codes currently down
const pressedThisFrame = new Set();
const releasedThisFrame = new Set();
const typedThisFrame = [];       // printable characters, for typing games

export const mouse = { x: 0, y: 0, dx: 0, dy: 0, down: false, justDown: false, justUp: false, wheel: 0, inside: false };

export const pad = {
  connected: false,
  index: -1,
  id: '',
  axes: [0, 0, 0, 0],
  buttons: [],
  prevButtons: [],
  vibrate: null,
};

/** Standard-layout gamepad button → action. Overridable in settings.gamepadMap. */
const DEFAULT_PAD_MAP = {
  0: 'action',    // A
  1: 'back',      // B
  2: 'action2',   // X
  3: 'action3',   // Y
  4: 'lb',
  5: 'rb',
  6: 'lt',
  7: 'rt',
  8: 'select',
  9: 'pause',     // Start
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
};

let listening = null;            // active key-capture callback for rebinding
const sequence = [];             // recent key codes, for cheat codes
const cheatCodes = [];

/* ------------------------------------------------------------------ *
 * Setup                                                               *
 * ------------------------------------------------------------------ */

export function initInput() {
  window.addEventListener('keydown', onKeyDown, { capture: true });
  window.addEventListener('keyup', onKeyUp, { capture: true });
  window.addEventListener('blur', releaseAll);
  window.addEventListener('mousemove', onMouseMove, { passive: true });
  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('wheel', (e) => { mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
  window.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('input, textarea')) e.preventDefault();
  });

  window.addEventListener('gamepadconnected', (e) => {
    pad.connected = true;
    pad.index = e.gamepad.index;
    pad.id = e.gamepad.id;
    bus.emit('input:gamepad', { connected: true, id: e.gamepad.id });
  });
  window.addEventListener('gamepaddisconnected', () => {
    pad.connected = false;
    pad.index = -1;
    bus.emit('input:gamepad', { connected: false });
  });

  // Input polling has to happen before anything reads it.
  onTick(update, -100);
  onTick(endFrame, 1000);
}

function isTypingTarget(target) {
  return target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
}

function onKeyDown(e) {
  unlockAudio();

  if (listening) {
    e.preventDefault();
    e.stopPropagation();
    const cb = listening;
    listening = null;
    cb(e.code);
    return;
  }

  if (isTypingTarget(e.target)) {
    if (e.code === 'Escape') e.target.blur();
    return;
  }

  // Space/arrows must not scroll the shell or re-trigger focused buttons.
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();

  if (!e.repeat) {
    held.add(e.code);
    pressedThisFrame.add(e.code);
    pushSequence(e.code);
    state.stats.inputs = (state.stats.inputs || 0) + 1;
  }

  if (e.key.length === 1) typedThisFrame.push(e.key);
  else if (e.code === 'Backspace') typedThisFrame.push('\b');
  else if (e.code === 'Enter') typedThisFrame.push('\n');

  bus.emit('input:key', { code: e.code, key: e.key, repeat: e.repeat });
}

function onKeyUp(e) {
  if (isTypingTarget(e.target)) return;
  held.delete(e.code);
  releasedThisFrame.add(e.code);
}

function releaseAll() {
  for (const code of held) releasedThisFrame.add(code);
  held.clear();
  mouse.down = false;
}

function onMouseMove(e) {
  mouse.dx += e.clientX - mouse.x;
  mouse.dy += e.clientY - mouse.y;
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.inside = true;
}

function onMouseDown(e) {
  unlockAudio();
  if (e.button !== 0) return;
  mouse.down = true;
  mouse.justDown = true;
}

function onMouseUp(e) {
  if (e.button !== 0) return;
  mouse.down = false;
  mouse.justUp = true;
}

/* ------------------------------------------------------------------ *
 * Per-frame polling                                                   *
 * ------------------------------------------------------------------ */

function update() {
  pollGamepad();
}

function endFrame() {
  pressedThisFrame.clear();
  releasedThisFrame.clear();
  typedThisFrame.length = 0;
  mouse.justDown = false;
  mouse.justUp = false;
  mouse.dx = 0;
  mouse.dy = 0;
  mouse.wheel = 0;
  pad.prevButtons = pad.buttons.slice();
}

function pollGamepad() {
  if (!navigator.getGamepads) return;
  const pads = navigator.getGamepads();
  let gp = pad.index >= 0 ? pads[pad.index] : null;
  if (!gp) {
    gp = [...pads].find(Boolean) || null;
    if (gp) { pad.index = gp.index; pad.id = gp.id; pad.connected = true; }
  }
  if (!gp) { pad.connected = false; pad.buttons = []; return; }

  const dz = state.settings.gamepadDeadzone ?? 0.28;
  pad.axes = gp.axes.map((v) => (Math.abs(v) < dz ? 0 : (v - Math.sign(v) * dz) / (1 - dz)));
  pad.buttons = gp.buttons.map((b) => b.pressed || b.value > 0.55);
  pad.vibrate = gp.vibrationActuator || null;

  // Any fresh button press counts as the gesture that unlocks audio.
  for (let i = 0; i < pad.buttons.length; i++) {
    if (pad.buttons[i] && !pad.prevButtons[i]) {
      unlockAudio();
      bus.emit('input:padbutton', { index: i, action: padAction(i) });
    }
  }
}

function padAction(index) {
  const custom = state.settings.gamepadMap || {};
  return custom[index] ?? DEFAULT_PAD_MAP[index] ?? null;
}

export function rumble(strength = 0.5, ms = 160) {
  if (!pad.vibrate?.playEffect) return;
  pad.vibrate.playEffect('dual-rumble', {
    duration: ms,
    strongMagnitude: clamp(strength, 0, 1),
    weakMagnitude: clamp(strength * 0.7, 0, 1),
  }).catch(() => {});
}

/* ------------------------------------------------------------------ *
 * Action queries                                                      *
 * ------------------------------------------------------------------ */

function keysFor(action) {
  return state.settings.keybinds?.[action] || DEFAULT_KEYBINDS[action] || [];
}

function padDown(action) {
  if (!pad.connected) return false;
  for (let i = 0; i < pad.buttons.length; i++) {
    if (pad.buttons[i] && padAction(i) === action) return true;
  }
  // Left stick + d-pad both drive directional actions.
  const [lx, ly] = pad.axes;
  if (action === 'left' && lx < -0.4) return true;
  if (action === 'right' && lx > 0.4) return true;
  if (action === 'up' && ly < -0.4) return true;
  if (action === 'down' && ly > 0.4) return true;
  return false;
}

function padPressed(action) {
  if (!pad.connected) return false;
  for (let i = 0; i < pad.buttons.length; i++) {
    if (pad.buttons[i] && !pad.prevButtons[i] && padAction(i) === action) return true;
  }
  return false;
}

/** Is the action currently held? */
export function down(action) {
  for (const code of keysFor(action)) if (held.has(code)) return true;
  return padDown(action);
}

/** Did the action go down this frame? */
export function pressed(action) {
  for (const code of keysFor(action)) if (pressedThisFrame.has(code)) return true;
  return padPressed(action);
}

export function released(action) {
  for (const code of keysFor(action)) if (releasedThisFrame.has(code)) return true;
  return false;
}

export const keyDown = (code) => held.has(code);
export const keyPressed = (code) => pressedThisFrame.has(code);
export const anyPressed = () => pressedThisFrame.size > 0 || mouse.justDown || pad.buttons.some((b, i) => b && !pad.prevButtons[i]);
export const takeTyped = () => typedThisFrame.slice();

/** Analog axis pair with keyboard fallback — returns a normalised vector. */
export function axis() {
  let x = (down('right') ? 1 : 0) - (down('left') ? 1 : 0);
  let y = (down('down') ? 1 : 0) - (down('up') ? 1 : 0);
  if (pad.connected) {
    if (Math.abs(pad.axes[0]) > 0) x = pad.axes[0];
    if (Math.abs(pad.axes[1]) > 0) y = pad.axes[1];
  }
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  return { x, y, len: Math.min(len, 1) };
}

/* ------------------------------------------------------------------ *
 * Rebinding + cheat codes                                             *
 * ------------------------------------------------------------------ */

/** Capture the next key press and hand back its code. */
export function captureKey(callback) {
  listening = callback;
  return () => { listening = null; };
}

export const isCapturing = () => !!listening;

function pushSequence(code) {
  sequence.push(code);
  if (sequence.length > 24) sequence.shift();
  const tail = sequence.join(',');
  for (const cheat of cheatCodes) {
    if (tail.endsWith(cheat.pattern)) {
      sequence.length = 0;
      cheat.fn(cheat.id);
      break;
    }
  }
}

/** @param {string[]} codes e.g. ['ArrowUp','ArrowUp','KeyB','KeyA'] */
export function registerCheat(id, codes, fn) {
  cheatCodes.push({ id, pattern: codes.join(','), fn });
}

/** Human-readable label for a key code. */
export function keyLabel(code) {
  if (!code) return '—';
  return code
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/^Arrow/, '')
    .replace(/^Numpad/, 'Num ')
    .replace('ShiftLeft', 'L Shift').replace('ShiftRight', 'R Shift')
    .replace('ControlLeft', 'L Ctrl').replace('ControlRight', 'R Ctrl')
    .replace('AltLeft', 'L Alt').replace('AltRight', 'R Alt')
    .replace('Space', 'Space').replace('Escape', 'Esc');
}
