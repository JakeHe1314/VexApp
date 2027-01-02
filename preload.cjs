'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// 只暴露只读的运行环境信息、桌面灵动岛开关/设置桥和只读更新状态订阅。
// 不向页面开放 ipcRenderer、require 或文件系统；更新操作只在主进程托盘里进行。
contextBridge.exposeInMainWorld('vexDesktop', Object.freeze({
  isDesktop: true,
  app: 'VexApp',
  platform: process.platform,
  versions: Object.freeze({
    electron: process.versions.electron,
    chrome: process.versions.chrome
  }),
  toggleIsland() {
    ipcRenderer.send('desktop:toggle-island');
  },
  onIslandState(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('desktop:island-state');
    ipcRenderer.on('desktop:island-state', (_event, enabled) => {
      try {
        callback(!!enabled);
      } catch (_err) {
        // 页面自身异常不影响主进程
      }
    });
  },
  getIslandSettings() {
    return ipcRenderer.invoke('desktop:get-island-settings');
  },
  updateIslandSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return Promise.resolve(null);
    return ipcRenderer.invoke('desktop:update-island-settings', patch);
  },
  previewIsland() {
    return ipcRenderer.invoke('desktop:preview-island');
  },
  resetIslandPosition() {
    return ipcRenderer.invoke('desktop:reset-island-position');
  },
  onIslandSettingsChanged(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('desktop:island-settings-changed');
    ipcRenderer.on('desktop:island-settings-changed', (_event, snapshot) => {
      try {
        callback(snapshot);
      } catch (_err) {
        // 页面自身异常不影响主进程
      }
    });
  },
  getUpdateStatus() {
    return ipcRenderer.invoke('desktop:get-update-status');
  },
  // 只接受纯数字歌曲 ID，由主进程代取歌词，返回 { ok, lrc, yrc, source } / { ok:false, error }
  fetchLyric(id) {
    const sid = String(id == null ? '' : id).trim();
    if (!/^\d{1,20}$/.test(sid)) return Promise.resolve({ ok: false, error: 'invalid-id' });
    return ipcRenderer.invoke('desktop:get-lyric', sid);
  },
  onUpdateStatus(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('desktop:update-status');
    ipcRenderer.on('desktop:update-status', (_event, snapshot) => {
      try {
        callback(snapshot);
      } catch (_err) {
        // 页面自身异常不影响主进程
      }
    });
  }
}));
