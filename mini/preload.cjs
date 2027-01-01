'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// 迷你播放器只拿到两条通道：接收状态、发送白名单命令。
// 不暴露 ipcRenderer、Node、文件系统或任意通道名。
contextBridge.exposeInMainWorld('vexMini', Object.freeze({
  onState(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('mini:state');
    ipcRenderer.on('mini:state', (_event, state) => {
      try {
        callback(state);
      } catch (_err) {
        // 页面自身异常不影响主进程
      }
    });
  },
  requestState() {
    ipcRenderer.send('mini:command', { name: 'requestState' });
  },
  command(name, payload) {
    if (typeof name !== 'string' || name.length > 32) return;
    ipcRenderer.send('mini:command', { name, payload });
  },
  close() {
    ipcRenderer.send('mini:command', { name: 'closeMini' });
  }
}));
