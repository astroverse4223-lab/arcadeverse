/** Screenshots, video clips and GIF highlights. */

import { captureGif } from './gif.js';
import { toast } from '../core/fx.js';
import { sfx } from '../core/audio.js';
import { bump, evaluateAchievements } from '../systems/achievements.js';
import { el } from '../core/util.js';

const bridge = () => window.arcade?.media;

async function saveBinary(bytes, ext, name) {
  if (bridge()) {
    const res = await bridge().save(bytes, ext, name);
    return res?.path || null;
  }
  // Browser fallback — trigger a download.
  const blob = new Blob([bytes], { type: ext === 'gif' ? 'image/gif' : ext === 'webm' ? 'video/webm' : 'image/png' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: `arcadeverse-${Date.now()}.${ext}` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return null;
}

/** Screenshot of the whole window (Electron) or the given canvas. */
export async function screenshot(canvas, name = 'screenshot') {
  sfx('blip');
  let bytes = null;

  // In the browser there is no window capture, so fall back to whichever
  // canvas is on screen rather than silently doing nothing.
  const source = canvas
    || (bridge()?.capturePage ? null : document.getElementById('game-canvas') || document.getElementById('bg-canvas'));

  if (bridge()?.capturePage && !canvas) {
    bytes = await bridge().capturePage();
  } else if (source) {
    const blob = await new Promise((res) => source.toBlob(res, 'image/png'));
    if (blob) bytes = new Uint8Array(await blob.arrayBuffer());
  }
  if (!bytes) {
    toast({ title: 'Nothing to capture', body: 'Open a game first', icon: '📸' });
    return null;
  }
  const path = await saveBinary(bytes, 'png', name);
  bump('screenshots');
  evaluateAchievements();
  toast({ title: 'Screenshot saved', body: path || 'Downloaded', icon: '📸' });
  return path;
}

/* ------------------------------------------------------------------ *
 * Clip recording                                                      *
 * ------------------------------------------------------------------ */

let active = null;

export const isRecording = () => !!active;

export function startClip(canvas, { mode = 'video', name = 'clip', fps = 30, maxSeconds = 30 } = {}) {
  if (active) return active;

  if (mode === 'gif') {
    const gif = captureGif(canvas, { fps: 12, maxSeconds: Math.min(maxSeconds, 10) });
    active = { mode: 'gif', gif, name, startedAt: performance.now() };
    toast({ title: 'Recording GIF', body: 'Press the record key again to stop', icon: '🎬' });
    return active;
  }

  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    toast({ title: 'Recording unavailable', body: 'Falling back to GIF capture', icon: '⚠️' });
    return startClip(canvas, { mode: 'gif', name, maxSeconds });
  }

  const stream = canvas.captureStream(fps);
  const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    .find((t) => MediaRecorder.isTypeSupported(t)) || 'video/webm';
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.start(250);

  const autoStop = setTimeout(() => stopClip(), maxSeconds * 1000);
  active = { mode: 'video', rec, chunks, name, autoStop, startedAt: performance.now() };
  toast({ title: 'Recording', body: 'Press the record key again to stop', icon: '🔴' });
  return active;
}

export async function stopClip() {
  if (!active) return null;
  const session = active;
  active = null;

  let bytes = null;
  let ext = 'webm';

  if (session.mode === 'gif') {
    bytes = await session.gif.stop();
    ext = 'gif';
    if (session.gif.frames() < 2) {
      toast({ title: 'Clip too short', body: 'Record for at least a second', icon: '⚠️' });
      return null;
    }
  } else {
    clearTimeout(session.autoStop);
    await new Promise((resolve) => {
      session.rec.onstop = resolve;
      if (session.rec.state !== 'inactive') session.rec.stop();
      else resolve();
    });
    const blob = new Blob(session.chunks, { type: 'video/webm' });
    bytes = new Uint8Array(await blob.arrayBuffer());
  }

  const path = await saveBinary(bytes, ext, session.name);
  bump('clips');
  evaluateAchievements();
  sfx('confirm');
  toast({ title: `${ext.toUpperCase()} saved`, body: path || 'Downloaded', icon: '🎬', duration: 5000 });
  return path;
}

export async function toggleClip(canvas, opts) {
  return active ? stopClip() : startClip(canvas, opts);
}

/* ------------------------------------------------------------------ *
 * Recording indicator                                                 *
 * ------------------------------------------------------------------ */

let indicator = null;
let indicatorTimer = null;

export function updateIndicator() {
  if (active && !indicator) {
    indicator = el('div.rec-dot', { text: 'REC 0:00' });
    document.body.appendChild(indicator);
    indicatorTimer = setInterval(() => {
      if (!active || !indicator) return;
      const s = Math.floor((performance.now() - active.startedAt) / 1000);
      indicator.textContent = `REC ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 500);
  } else if (!active && indicator) {
    clearInterval(indicatorTimer);
    indicator.remove();
    indicator = null;
  }
}
