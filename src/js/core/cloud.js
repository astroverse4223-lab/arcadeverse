/**
 * Cloud account, save sync and online leaderboards.
 *
 * Every call degrades quietly: if there is no backend, or the player is not
 * signed in, the app keeps working entirely from local storage. Nothing here
 * is allowed to break the game.
 */

import { state, touch } from './store.js';
import { bus } from './bus.js';
import { toast } from './fx.js';
import { debounce } from './util.js';

const TOKEN_KEY = 'arcadeverse.token';

/** Desktop builds talk to the hosted API; the web build uses its own origin. */
const API_BASE = (() => {
  if (typeof window === 'undefined') return '';
  if (window.IS_ELECTRON) return 'https://arcadeverse-production-529b.up.railway.app';
  return '';
})();

export const cloud = {
  available: false,     // backend reachable
  player: null,         // { id, username, displayName, avatar, level }
  syncing: false,
  lastSync: 0,
  lastError: null,
};

const token = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (v) => { try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } },
};

export const isSignedIn = () => !!cloud.player;

function emit() {
  bus.emit('cloud:changed', { ...cloud });
}

async function request(path, { method = 'GET', body, auth = true, timeout = 12000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const headers = { Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    const t = token.get();
    if (auth && t) headers.Authorization = `Bearer ${t}`;

    const res = await fetch(`${API_BASE}/api${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && auth && t) {
      // The session expired or was revoked elsewhere.
      signOutLocal();
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: 'offline', message: String(err.message || err) } };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Session                                                             *
 * ------------------------------------------------------------------ */

/** Called at boot: checks the backend and restores a session if there is one. */
export async function initCloud() {
  const status = await request('/status', { auth: false, timeout: 6000 });
  cloud.available = status.ok;
  if (!status.ok) { emit(); return cloud; }

  if (token.get()) {
    const me = await request('/me');
    if (me.ok) {
      cloud.player = me.data.player;
      await pullSave({ silent: true });
    }
  }
  emit();
  return cloud;
}

export async function register(username, password) {
  const res = await request('/auth/register', { method: 'POST', body: { username, password }, auth: false });
  if (!res.ok) return { error: res.data.message || res.data.error || 'Could not create the account.' };
  token.set(res.data.token);
  cloud.player = res.data.player;
  cloud.available = true;
  // A brand new account starts from whatever is already on this device.
  await pushSave({ force: true });
  emit();
  return { player: cloud.player };
}

export async function login(username, password) {
  const res = await request('/auth/login', { method: 'POST', body: { username, password }, auth: false });
  if (!res.ok) return { error: res.data.message || res.data.error || 'Could not sign in.' };
  token.set(res.data.token);
  cloud.player = res.data.player;
  cloud.available = true;
  emit();
  return { player: cloud.player, pulled: await pullSave({ silent: true }) };
}

export async function signOut() {
  await request('/auth/logout', { method: 'POST' });
  signOutLocal();
}

function signOutLocal() {
  token.set(null);
  cloud.player = null;
  cloud.lastSync = 0;
  emit();
}

export async function changePassword(currentPassword, newPassword) {
  const res = await request('/account/password', { method: 'POST', body: { currentPassword, newPassword } });
  if (!res.ok) return { error: res.data.message || res.data.error || 'Could not change the password.' };
  token.set(res.data.token);
  return { ok: true };
}

export async function deleteAccount() {
  const res = await request('/account', { method: 'DELETE' });
  signOutLocal();
  return res.ok;
}

/* ------------------------------------------------------------------ *
 * Save sync                                                           *
 * ------------------------------------------------------------------ */

/** Fields worth syncing — everything the player earned. */
function saveBlob() {
  return {
    version: state.version,
    profile: state.profile,
    progress: state.progress,
    unlocks: state.unlocks,
    equipped: state.equipped,
    stats: state.stats,
    achievements: state.achievements,
    scores: state.scores,
    gameData: state.gameData,
    favorites: state.favorites,
    login: state.login,
    spin: state.spin,
    arcade: state.arcade,
    cheats: state.cheats,
    easterEggs: state.easterEggs,
    settings: state.settings,
  };
}

export async function pushSave({ force = false } = {}) {
  if (!cloud.player) return false;
  cloud.syncing = true;
  emit();
  const res = await request('/save', {
    method: 'PUT',
    body: {
      save: saveBlob(),
      displayName: state.profile.name,
      avatar: state.equipped.avatar,
      level: state.progress.level,
    },
  });
  cloud.syncing = false;
  cloud.lastError = res.ok ? null : (res.data.message || res.data.error);
  if (res.ok) cloud.lastSync = Date.now();
  emit();
  return res.ok;
}

/**
 * Pull the cloud save. The newer of the two wins on total XP, so signing in on
 * a fresh device restores progress without a stale device wiping it.
 */
export async function pullSave({ silent = false } = {}) {
  if (!cloud.player) return false;
  const res = await request('/save');
  if (!res.ok || !res.data.save || !Object.keys(res.data.save).length) return false;

  const remote = res.data.save;
  const localXp = state.progress?.totalXp ?? 0;
  const remoteXp = remote.progress?.totalXp ?? 0;

  if (remoteXp < localXp) {
    // This device is ahead; keep it and push instead.
    if (!silent) toast({ title: 'Local progress is newer', body: 'Uploaded this device instead.', icon: '☁️' });
    await pushSave({ force: true });
    return false;
  }

  for (const [key, value] of Object.entries(remote)) {
    if (value === undefined || key === 'settings') continue;   // keep device settings local
    state[key] = value;
  }
  touch('cloud-pull');
  cloud.lastSync = Date.now();
  emit();
  if (!silent) toast({ title: 'Progress restored', body: `Level ${state.progress.level}`, icon: '☁️' });
  return true;
}

/** Debounced so a burst of state changes results in one upload. */
export const syncSoon = debounce(() => { pushSave().catch(() => {}); }, 8000);

/* ------------------------------------------------------------------ *
 * Scores                                                              *
 * ------------------------------------------------------------------ */

export async function submitScore({ game, mode, score, duration, lowerIsBetter }) {
  if (!cloud.player) return null;
  const res = await request('/score', {
    method: 'POST',
    body: { game, mode, score, duration, lowerIsBetter },
  });
  return res.ok ? res.data : null;
}

export async function fetchLeaderboard({ game, mode = 'all', period = 'all', limit = 50, lowerIsBetter = false }) {
  const params = new URLSearchParams({ game, mode, period, limit: String(limit), lowerIsBetter: String(lowerIsBetter) });
  const res = await request(`/leaderboard?${params}`, { auth: false });
  return res.ok ? res.data.entries : null;
}

export async function fetchGlobalBoard(limit = 50) {
  const res = await request(`/leaderboard/global?limit=${limit}`, { auth: false });
  return res.ok ? res.data.entries : null;
}

export async function fetchRank({ game, mode = 'all', period = 'all', lowerIsBetter = false }) {
  if (!cloud.player) return null;
  const params = new URLSearchParams({ game, mode, period, lowerIsBetter: String(lowerIsBetter) });
  const res = await request(`/rank?${params}`, {});
  return res.ok && res.data.rank ? res.data : null;
}
