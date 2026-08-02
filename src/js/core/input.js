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

/**
 * Unified pointer. Fed by Pointer Events, so a finger, a stylus and a mouse all
 * land here identically and every "click" game works on touch unchanged.
 */
export const mouse = { x: 0, y: 0, dx: 0, dy: 0, down: false, justDown: false, justUp: false, wheel: 0, inside: false };

/** Live touch points, keyed by pointerId — the virtual stick needs multi-touch. */
export const touches = new Map();
export let isTouchDevice = false;

/* On-screen controls push into these; down()/pressed()/axis() read them so a
 * game never has to know whether input came from a key, a pad or a thumb. */
const virtualDown = new Set();
const virtualPressed = new Set();
const virtualReleased = new Set();
const virtualAxis = { x: 0, y: 0 };
let swipeStart = null;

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
  // Pointer Events cover mouse, touch and pen in one path.
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('wheel', (e) => { mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
  window.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('input, textarea')) e.preventDefault();
  });

  isTouchDevice = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
  document.body.classList.toggle('touch-device', isTouchDevice);

  // A double-tap zooms by default on iOS and ruins fast tapping in games.
  document.addEventListener('dblclick', (e) => {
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
  touches.clear();
  clearVirtual();
}

/** True when the event started on an on-screen control rather than the game. */
function isControlTarget(target) {
  return !!(target && target.closest && target.closest('.touch-controls'));
}

function onPointerMove(e) {
  if (touches.has(e.pointerId)) {
    const t = touches.get(e.pointerId);
    t.x = e.clientX;
    t.y = e.clientY;
  }
  if (isControlTarget(e.target)) return;

  mouse.dx += e.clientX - mouse.x;
  mouse.dy += e.clientY - mouse.y;
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.inside = true;
}

function onPointerDown(e) {
  unlockAudio();
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, at: performance.now() });

  // Controls handle their own presses; don't also move the game pointer.
  if (isControlTarget(e.target)) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  // A finger has no hover, so jump the pointer to the touch before pressing —
  // otherwise the first tap registers wherever the pointer happened to be.
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.inside = true;
  mouse.down = true;
  mouse.justDown = true;
  swipeStart = { x: e.clientX, y: e.clientY, at: performance.now() };
}

function onPointerUp(e) {
  touches.delete(e.pointerId);
  if (isControlTarget(e.target)) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  mouse.down = false;
  mouse.justUp = true;
  detectSwipe(e);
  swipeStart = null;
}

/** Turn a quick directional drag into a one-frame directional press. */
function detectSwipe(e) {
  if (!swipeEnabled || !swipeStart) return;
  const dx = e.clientX - swipeStart.x;
  const dy = e.clientY - swipeStart.y;
  const dist = Math.hypot(dx, dy);
  const elapsed = performance.now() - swipeStart.at;
  if (dist < 34 || elapsed > 700) return;

  if (Math.abs(dx) > Math.abs(dy)) virtualPressed.add(dx > 0 ? 'right' : 'left');
  else virtualPressed.add(dy > 0 ? 'down' : 'up');
}

let swipeEnabled = false;
export function setSwipeEnabled(on) { swipeEnabled = !!on; }

/* ------------------------------------------------------------------ *
 * Per-frame polling                                                   *
 * ------------------------------------------------------------------ */

function update() {
  pollGamepad();
}

function endFrame() {
  pressedThisFrame.clear();
  releasedThisFrame.clear();
  virtualPressed.clear();
  virtualReleased.clear();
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
  if (virtualDown.has(action)) return true;
  for (const code of keysFor(action)) if (held.has(code)) return true;
  return padDown(action);
}

/** Did the action go down this frame? */
export function pressed(action) {
  if (virtualPressed.has(action)) return true;
  for (const code of keysFor(action)) if (pressedThisFrame.has(code)) return true;
  return padPressed(action);
}

export function released(action) {
  if (virtualReleased.has(action)) return true;
  for (const code of keysFor(action)) if (releasedThisFrame.has(code)) return true;
  return false;
}

/* ---------- On-screen control input ---------- */

/** Called by the touch overlay when a virtual button changes state. */
export function setVirtualAction(action, isDown) {
  if (!action) return;
  if (isDown) {
    if (!virtualDown.has(action)) virtualPressed.add(action);
    virtualDown.add(action);
  } else if (virtualDown.delete(action)) {
    virtualReleased.add(action);
  }
}

/** Analog vector from a virtual thumbstick, in -1..1. */
export function setVirtualAxis(x, y) {
  virtualAxis.x = clamp(x, -1, 1);
  virtualAxis.y = clamp(y, -1, 1);
}

export function clearVirtual() {
  virtualDown.clear();
  virtualPressed.clear();
  virtualReleased.clear();
  virtualAxis.x = 0;
  virtualAxis.y = 0;
}

export const keyDown = (code) => held.has(code);
export const keyPressed = (code) => pressedThisFrame.has(code);
export const anyPressed = () => pressedThisFrame.size > 0 || virtualPressed.size > 0 || mouse.justDown
  || pad.buttons.some((b, i) => b && !pad.prevButtons[i]);
export const takeTyped = () => typedThisFrame.slice();

/**
 * Inject typed characters from a source that is not the physical keyboard —
 * the on-screen keyboard proxy used by the typing and maths games on touch.
 */
export function pushTyped(text) {
  for (const ch of text) typedThisFrame.push(ch);
}

/** Analog axis pair with keyboard fallback — returns a normalised vector. */
export function axis() {
  let x = (down('right') ? 1 : 0) - (down('left') ? 1 : 0);
  let y = (down('down') ? 1 : 0) - (down('up') ? 1 : 0);
  if (pad.connected) {
    if (Math.abs(pad.axes[0]) > 0) x = pad.axes[0];
    if (Math.abs(pad.axes[1]) > 0) y = pad.axes[1];
  }
  // A thumbstick outranks the digital fallbacks it also sets.
  if (virtualAxis.x !== 0 || virtualAxis.y !== 0) {
    x = virtualAxis.x;
    y = virtualAxis.y;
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
