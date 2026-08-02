'use strict';

const { app, BrowserWindow, protocol, net, ipcMain, dialog, shell, screen, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', 'src');
const IS_DEV = process.argv.includes('--dev');

/* ------------------------------------------------------------------ *
 * Paths                                                               *
 * ------------------------------------------------------------------ */

const userData = () => app.getPath('userData');
const savePath = () => path.join(userData(), 'save.json');
const prefsPath = () => path.join(userData(), 'window.json');
const modsDir = () => path.join(userData(), 'mods');
const mediaDir = () => path.join(app.getPath('pictures'), 'ArcadeVerse');

/* Hardware acceleration has to be decided before `ready`, so it lives in a
 * tiny separate file rather than the (renderer-owned) save blob. */
const bootFlagsPath = () => path.join(app.getPath('userData'), 'boot.json');

function readJSONSync(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const bootFlags = readJSONSync(bootFlagsPath(), { hardwareAcceleration: true, vsync: true });

if (bootFlags.hardwareAcceleration === false) {
  app.disableHardwareAcceleration();
} else {
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('canvas-oop-rasterization');
}
if (bootFlags.vsync === false) {
  // Lets the FPS limiter run the show instead of the compositor.
  app.commandLine.appendSwitch('disable-frame-rate-limit');
  app.commandLine.appendSwitch('disable-gpu-vsync');
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Without these, Chromium stops producing frames the moment another window
// covers ours — which freezes a running game instead of just pausing it.
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// On Windows the browser process also stops the compositor for windows it
// believes are covered; this is the switch that actually turns that off.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

/* ------------------------------------------------------------------ *
 * Custom scheme — lets us use real ES modules + a strict CSP          *
 * ------------------------------------------------------------------ */

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';

    // Mods are served from userData so user content never mixes with app code.
    let base = ROOT;
    if (rel.startsWith('/@mods/')) {
      base = modsDir();
      rel = rel.slice('/@mods'.length);
    }

    const target = path.normalize(path.join(base, rel));
    if (!target.startsWith(path.normalize(base))) {
      return new Response('Forbidden', { status: 403 });
    }
    try {
      const res = await net.fetch(pathToFileURL(target).toString());
      // Everything is on local disk, so caching buys nothing and only risks
      // serving stale modules after an update.
      const headers = new Headers(res.headers);
      headers.set('Cache-Control', 'no-store');
      return new Response(res.body, { status: res.status, headers });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

/* ------------------------------------------------------------------ *
 * Window                                                              *
 * ------------------------------------------------------------------ */

let win = null;

function createWindow() {
  const stored = readJSONSync(prefsPath(), null);
  const area = screen.getPrimaryDisplay().workAreaSize;
  const width = stored?.width ?? Math.min(1440, area.width - 60);
  const height = stored?.height ?? Math.min(900, area.height - 60);

  win = new BrowserWindow({
    width,
    height,
    x: stored?.x,
    y: stored?.y,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#05030f',
    autoHideMenuBar: true,
    title: 'ArcadeVerse',
    // Hidden frame + native overlay: we draw our own title bar but keep the
    // real minimise/maximise/close buttons.
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0a0618',
      symbolColor: '#c9c4ec',
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  if (stored?.maximized) win.maximize();
  if (stored?.fullscreen) win.setFullScreen(true);

  // `ready-to-show` waits on the renderer's first paint, which never arrives if
  // the compositor is idle. Show on whichever signal lands first so the window
  // can never get stuck invisible.
  let shown = false;
  const reveal = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    win.show();
    win.focus();
    if (IS_DEV) win.webContents.openDevTools({ mode: 'detach' });
  };
  win.once('ready-to-show', reveal);
  win.webContents.once('did-finish-load', reveal);
  setTimeout(reveal, 4000);

  if (IS_DEV) {
    // Mirror renderer logs into the terminal so `npm run dev` shows everything.
    win.webContents.on('console-message', (_e, level, message, line, source) => {
      const tag = ['LOG', 'WARN', 'ERROR', 'DEBUG'][level] || 'LOG';
      const file = source ? source.split('/').pop() : '';
      console.log(`[renderer:${tag}] ${message}${file ? `  (${file}:${line})` : ''}`);
    });
  }

  win.on('close', saveWindowState);
  win.on('enter-full-screen', () => send('window:fullscreen', true));
  win.on('leave-full-screen', () => send('window:fullscreen', false));
  win.on('focus', () => send('window:focus', true));
  win.on('blur', () => send('window:focus', false));

  // Nothing in this app should ever navigate away or spawn a second window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) e.preventDefault();
  });

  win.loadURL('app://arcadeverse/index.html');
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getNormalBounds();
  try {
    fs.writeFileSync(
      prefsPath(),
      JSON.stringify({ ...bounds, maximized: win.isMaximized(), fullscreen: win.isFullScreen() })
    );
  } catch { /* non-fatal */ }
}

/* ------------------------------------------------------------------ *
 * Save file — atomic write, keeps one rolling backup                  *
 * ------------------------------------------------------------------ */

let writeQueue = Promise.resolve();

function queueWrite(job) {
  writeQueue = writeQueue.then(job, job);
  return writeQueue;
}

async function writeSave(data) {
  const file = savePath();
  const tmp = `${file}.tmp`;
  const text = JSON.stringify(data);
  await fsp.writeFile(tmp, text, 'utf8');
  try {
    await fsp.copyFile(file, `${file}.bak`);
  } catch { /* first run — no previous save */ }
  await fsp.rename(tmp, file);
  return true;
}

/* ------------------------------------------------------------------ *
 * IPC                                                                 *
 * ------------------------------------------------------------------ */

function registerIPC() {
  ipcMain.handle('save:read', async () => {
    for (const file of [savePath(), `${savePath()}.bak`]) {
      try {
        return JSON.parse(await fsp.readFile(file, 'utf8'));
      } catch { /* try the backup next */ }
    }
    return null;
  });

  ipcMain.handle('save:write', (_e, data) => queueWrite(() => writeSave(data)).then(() => true).catch(() => false));

  ipcMain.handle('save:export', async (_e, data) => {
    const stamp = new Date().toISOString().slice(0, 10);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export ArcadeVerse backup',
      defaultPath: path.join(app.getPath('documents'), `arcadeverse-backup-${stamp}.json`),
      filters: [{ name: 'ArcadeVerse backup', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { ok: false };
    await fsp.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
    return { ok: true, path: filePath };
  });

  ipcMain.handle('save:import', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Import ArcadeVerse backup',
      properties: ['openFile'],
      filters: [{ name: 'ArcadeVerse backup', extensions: ['json'] }],
    });
    if (canceled || !filePaths[0]) return { ok: false };
    try {
      return { ok: true, data: JSON.parse(await fsp.readFile(filePaths[0], 'utf8')) };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  ipcMain.handle('window:setFullScreen', (_e, value) => {
    if (!win) return false;
    win.setFullScreen(!!value);
    return win.isFullScreen();
  });
  ipcMain.handle('window:toggleFullScreen', () => {
    if (!win) return false;
    win.setFullScreen(!win.isFullScreen());
    return win.isFullScreen();
  });
  ipcMain.handle('window:isFullScreen', () => !!win?.isFullScreen());
  ipcMain.handle('window:minimize', () => win?.minimize());
  ipcMain.handle('window:close', () => win?.close());

  ipcMain.handle('app:setBootFlags', async (_e, flags) => {
    const next = { ...bootFlags, ...flags };
    await fsp.writeFile(bootFlagsPath(), JSON.stringify(next), 'utf8');
    return next;
  });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    userData: userData(),
    modsDir: modsDir(),
    mediaDir: mediaDir(),
    bootFlags,
    dev: IS_DEV,
  }));

  ipcMain.handle('media:save', async (_e, { data, ext, name }) => {
    await fsp.mkdir(mediaDir(), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const safe = String(name || 'arcadeverse').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
    const file = path.join(mediaDir(), `${safe}-${stamp}.${ext || 'png'}`);
    await fsp.writeFile(file, Buffer.from(data));
    return { ok: true, path: file };
  });

  ipcMain.handle('media:reveal', async (_e, file) => {
    const target = file || mediaDir();
    await fsp.mkdir(mediaDir(), { recursive: true });
    if (file) shell.showItemInFolder(target);
    else shell.openPath(target);
    return true;
  });

  ipcMain.handle('mods:list', async () => {
    await fsp.mkdir(modsDir(), { recursive: true });
    const out = [];
    for (const entry of await fsp.readdir(modsDir(), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = path.join(modsDir(), entry.name, 'mod.json');
      try {
        const meta = JSON.parse(await fsp.readFile(manifest, 'utf8'));
        out.push({ ...meta, id: meta.id || entry.name, folder: entry.name });
      } catch {
        out.push({ id: entry.name, folder: entry.name, name: entry.name, broken: true });
      }
    }
    return out;
  });

  ipcMain.handle('mods:open', async () => {
    await fsp.mkdir(modsDir(), { recursive: true });
    shell.openPath(modsDir());
    return true;
  });

  ipcMain.handle('mods:install', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Select a mod folder',
      properties: ['openDirectory'],
    });
    if (canceled || !filePaths[0]) return { ok: false };
    const src = filePaths[0];
    const dest = path.join(modsDir(), path.basename(src));
    await fsp.mkdir(modsDir(), { recursive: true });
    await fsp.cp(src, dest, { recursive: true });
    return { ok: true, folder: path.basename(src) };
  });

  ipcMain.handle('capture:page', async () => {
    if (!win) return null;
    const image = await win.webContents.capturePage();
    return image.toPNG();
  });
}

/* ------------------------------------------------------------------ *
 * Lifecycle                                                           *
 * ------------------------------------------------------------------ */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(async () => {
    // All assets are local, so a stale HTTP cache can only ever serve outdated
    // code after an update. Start every launch from a clean cache.
    await session.defaultSession.clearCache().catch(() => {});
    registerAppProtocol();
    registerIPC();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
