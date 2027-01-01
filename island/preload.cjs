'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Vex Island（v0.1.4 起纯展示）：只保留状态 / 设置 / 提示订阅、状态请求和鼠标穿透切换。
// 不再暴露任何播放控制命令或打开主窗口入口；不暴露 ipcRenderer、Node、文件系统或任意通道名。
contextBridge.exposeInMainWorld('vexIsland', Object.freeze({
  onState(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('island:state');
    ipcRenderer.on('island:state', (_event, state) => {
      try { callback(state); } catch (_err) {}
    });
  },
  onSettings(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('island:settings');
    ipcRenderer.on('island:settings', (_event, settings) => {
      try { callback(settings); } catch (_err) {}
    });
  },
  onEvent(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('island:event');
    ipcRenderer.on('island:event', (_event, event) => {
      try { callback(event); } catch (_err) {}
    });
  },
  requestState() {
    ipcRenderer.send('island:command', { name: 'requestState' });
  },
  requestSettings() {
    ipcRenderer.send('island:command', { name: 'requestSettings' });
  },
  setInteractive(interactive) {
    ipcRenderer.send('island:set-interactive', !!interactive);
  }
}));
