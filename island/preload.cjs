'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Vex Island 只拿固定白名单能力：状态/设置/提示订阅、状态请求、白名单命令、鼠标穿透切换。
// 不暴露 ipcRenderer、Node、文件系统或任意通道名；主进程逐个校验消息来源。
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
  command(name, payload) {
    if (typeof name !== 'string' || name.length > 32) return;
    ipcRenderer.send('island:command', { name, payload });
  },
  setInteractive(interactive) {
    ipcRenderer.send('island:set-interactive', !!interactive);
  },
  showMain() {
    ipcRenderer.send('island:command', { name: 'showMain' });
  }
}));
