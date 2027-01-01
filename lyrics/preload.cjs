'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// 桌面歌词窗只拿固定能力：状态订阅、白名单播放命令、锁定 / 关闭。
contextBridge.exposeInMainWorld('vexLyrics', Object.freeze({
  onState(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.removeAllListeners('lyrics:state');
    ipcRenderer.on('lyrics:state', (_event, state) => {
      try {
        callback(state);
      } catch (_err) {
        // 页面自身异常不影响主进程
      }
    });
  },
  requestState() {
    ipcRenderer.send('lyrics:command', { name: 'requestState' });
  },
  command(name, payload) {
    if (typeof name !== 'string' || name.length > 32) return;
    ipcRenderer.send('lyrics:command', { name, payload });
  },
  setLocked(locked) {
    ipcRenderer.send('lyrics:command', { name: 'setLocked', locked: !!locked });
  },
  close() {
    ipcRenderer.send('lyrics:command', { name: 'closeLyrics' });
  }
}));
