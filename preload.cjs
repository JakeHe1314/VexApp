'use strict';

const { contextBridge } = require('electron');

// 只暴露只读的运行环境信息，不向页面开放 ipcRenderer、require 或文件系统
contextBridge.exposeInMainWorld('vexDesktop', Object.freeze({
  isDesktop: true,
  app: 'VexApp',
  platform: process.platform,
  versions: Object.freeze({
    electron: process.versions.electron,
    chrome: process.versions.chrome
  })
}));
