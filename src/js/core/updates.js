/**
 * Update detection for the browser build.
 *
 * ES modules are cached by URL, so a long-lived tab happily keeps running the
 * JavaScript it loaded days ago — which looks exactly like "the fix was never
 * deployed". The server stamps every start with a build id; when it changes we
 * offer a reload rather than silently serving stale code.
 */

import { el } from './util.js';
import { toast } from './fx.js';
import { sfx } from './audio.js';

const CHECK_INTERVAL = 5 * 60 * 1000;
let currentBuild = null;
let notified = false;
let timer = null;

async function fetchBuild() {
  try {
    const res = await fetch('/version', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return data.build || null;
  } catch {
    return null;   // offline, or the desktop build where /version is not served
  }
}

export async function initUpdates() {
  // Only meaningful for the hosted build; the desktop app updates by install.
  if (typeof window === 'undefined' || window.IS_ELECTRON) return;

  currentBuild = await fetchBuild();
  if (!currentBuild) return;

  timer = setInterval(check, CHECK_INTERVAL);
  // A tab left open overnight should check the moment it is looked at again.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}

async function check() {
  if (notified) return;
  const build = await fetchBuild();
  if (!build || build === currentBuild) return;
  notified = true;
  clearInterval(timer);
  showBanner();
}

function showBanner() {
  sfx('reveal');
  const banner = el('div.update-banner', null, [
    el('span', { text: '✨ A new version of ArcadeVerse is available' }),
    el('button.btn.small.primary', {
      onclick: () => window.location.reload(true),
    }, ['Reload']),
    el('button.btn.small.ghost', {
      onclick: () => banner.remove(),
      'aria-label': 'Dismiss',
    }, ['Later']),
  ]);
  document.body.appendChild(banner);

  toast({
    title: 'Update available',
    body: 'Reload to get the latest fixes.',
    icon: '✨',
    duration: 8000,
  });
}
