'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/** Narrow, explicit surface — the renderer never touches Node or ipcRenderer directly. */
const api = {
  save: {
    read: () => ipcRenderer.invoke('save:read'),
    write: (data) => ipcRenderer.invoke('save:write', data),
    export: (data) => ipcRenderer.invoke('save:export', data),
    import: () => ipcRenderer.invoke('save:import'),
  },
  window: {
    setFullScreen: (v) => ipcRenderer.invoke('window:setFullScreen', !!v),
    toggleFullScreen: () => ipcRenderer.invoke('window:toggleFullScreen'),
    isFullScreen: () => ipcRenderer.invoke('window:isFullScreen'),
    minimize: () => ipcRenderer.invoke('window:minimize'),
    close: () => ipcRenderer.invoke('window:close'),
    onFullScreen: (fn) => subscribe('window:fullscreen', fn),
    onFocus: (fn) => subscribe('window:focus', fn),
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    setBootFlags: (flags) => ipcRenderer.invoke('app:setBootFlags', flags),
  },
  media: {
    save: (data, ext, name) => ipcRenderer.invoke('media:save', { data, ext, name }),
    reveal: (file) => ipcRenderer.invoke('media:reveal', file),
    capturePage: () => ipcRenderer.invoke('capture:page'),
  },
  mods: {
    list: () => ipcRenderer.invoke('mods:list'),
    open: () => ipcRenderer.invoke('mods:open'),
    install: () => ipcRenderer.invoke('mods:install'),
  },
};

function subscribe(channel, fn) {
  if (typeof fn !== 'function') return () => {};
  const handler = (_event, payload) => fn(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('arcade', api);
contextBridge.exposeInMainWorld('IS_ELECTRON', true);
