'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// 只暴露只读的运行环境信息、桌面歌词开关桥和更新状态订阅。
// 不向页面开放 ipcRenderer、require 或文件系统；更新操作只在主进程托盘里进行。
contextBridge.exposeInMainWorld('vexDesktop', Object.freeze({
  isDesktop: true,
  app: 'VexApp',
  platform: process.platform,
  versions: Object.freeze({
    electron: process.versions.electron,
    chrome: process.versions.chrome
  }),
  toggleLyrics() {
    ipcRenderer.send('desktop:toggle-lyrics');
  },
  onLyricsState(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('desktop:lyrics-state');
    ipcRenderer.on('desktop:lyrics-state', (_event, open) => {
      try {
        callback(!!open);
      } catch (_err) {
        // 页面自身异常不影响主进程
      }
    });
  },
  getUpdateStatus() {
    return ipcRenderer.invoke('desktop:get-update-status');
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
