'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// 灵动岛只拿三条固定能力：接收状态、请求状态、发白名单命令。
contextBridge.exposeInMainWorld('vexIsland', Object.freeze({
  onState(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('island:state');
    ipcRenderer.on('island:state', (_event, state) => {
      try {
        callback(state);
      } catch (_err) {
        // 页面自身异常不影响主进程
      }
    });
  },
  requestState() {
    ipcRenderer.send('island:command', { name: 'requestState' });
  },
  command(name, payload) {
    if (typeof name !== 'string' || name.length > 32) return;
    ipcRenderer.send('island:command', { name, payload });
  },
  setExpanded(expanded) {
    ipcRenderer.send('island:command', { name: 'setExpanded', expanded: !!expanded });
  }
}));
