'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
  status: () => invoke('vault:status'),
  setup: (password) => invoke('vault:setup', password),
  unlock: (password) => invoke('vault:unlock', password),
  lock: () => invoke('vault:lock'),

  list: () => invoke('vault:list'),
  save: (entry) => invoke('vault:save', entry),
  remove: (id) => invoke('vault:delete', id),
  touch: (id) => invoke('vault:touch', id),
  changePassword: (payload) => invoke('vault:changePassword', payload),

  copy: (text, secret = false) => invoke('clip:write', { text, secret }),
  readClipboard: () => invoke('clip:read'),
  captureBrowser: () => invoke('browser:capture'),

  getSettings: () => invoke('settings:get'),
  setSettings: (patch) => invoke('settings:set', patch),

  openExternal: (url) => invoke('app:openExternal', url),
  openDataDir: () => invoke('app:openDataDir'),
  exportBackup: () => invoke('app:export'),
  importBackup: () => invoke('app:import'),

  minimize: () => invoke('win:minimize'),
  maximize: () => invoke('win:maximize'),
  close: () => invoke('win:close'),
  raise: () => invoke('win:raise'),

  captureAndSave: () => invoke('app:captureAndSave'),

  // 事件
  onLocked: (cb) => ipcRenderer.on('vault:locked', (_e, payload) => cb(payload)),
  onPrefill: (cb) => ipcRenderer.on('capture:prefill', (_e, payload) => cb(payload))
});
