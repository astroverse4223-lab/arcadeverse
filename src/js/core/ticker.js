/**
 * The single requestAnimationFrame loop for the whole app.
 *
 * Background, input polling, FX and the active game all hang off this, so
 * there is exactly one rAF callback no matter how much is on screen.
 */

import { state } from './store.js';
import { clamp } from './util.js';

const subscribers = [];
let running = false;
let last = 0;
let accumulatorGuard = 0;

const fps = { frames: 0, since: 0, value: 0, sampleMs: 0 };

/**
 * @param {(dt: number, now: number) => void} fn  dt in seconds, clamped.
 * @param {number} order lower runs first (input = -100, game = 0, fx = 100).
 */
export function onTick(fn, order = 0) {
  const entry = { fn, order, paused: false };
  subscribers.push(entry);
  subscribers.sort((a, b) => a.order - b.order);
  return () => {
    const i = subscribers.indexOf(entry);
    if (i >= 0) subscribers.splice(i, 1);
  };
}

export function startTicker() {
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(frame);
}

export function stopTicker() {
  running = false;
}

function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);

  const limit = state.settings?.fpsLimit || 0;
  if (limit > 0) {
    const minDelta = 1000 / limit - 0.6; // small bias so we don't drop a whole frame
    if (now - last < minDelta) return;
  }

  let dt = (now - last) / 1000;
  last = now;

  // A long stall (alt-tab, dragging the window) must not teleport entities.
  if (dt > 0.25) { dt = 1 / 60; accumulatorGuard++; }

  fps.frames++;
  fps.sampleMs += dt * 1000;
  if (fps.sampleMs >= 500) {
    fps.value = Math.round((fps.frames * 1000) / fps.sampleMs);
    fps.frames = 0;
    fps.sampleMs = 0;
  }

  for (let i = 0; i < subscribers.length; i++) {
    const sub = subscribers[i];
    if (sub.paused) continue;
    try {
      sub.fn(dt, now);
    } catch (err) {
      console.error('[ticker] subscriber threw — removing it', err);
      subscribers.splice(i--, 1);
    }
  }
}

export const currentFps = () => fps.value;
export const stallCount = () => accumulatorGuard;

/** Fixed-step helper for physics that must not vary with framerate. */
export function makeFixedStep(step = 1 / 120, maxSteps = 8) {
  let acc = 0;
  return (dt, fn) => {
    acc += clamp(dt, 0, 0.25);
    let n = 0;
    while (acc >= step && n < maxSteps) {
      fn(step);
      acc -= step;
      n++;
    }
    if (n >= maxSteps) acc = 0;
    return acc / step;
  };
}
