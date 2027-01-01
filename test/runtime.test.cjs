'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectRuntimeMode, getRuntimeInfo, RELEASES_URL } = require('../lib/runtime.cjs');

test('运行形态识别：dev / portable / installed', () => {
  assert.equal(detectRuntimeMode({ app: { isPackaged: false }, platform: 'win32', env: {} }), 'dev');
  assert.equal(detectRuntimeMode({ app: { isPackaged: true }, platform: 'linux', env: {} }), 'dev');
  assert.equal(detectRuntimeMode({
    app: { isPackaged: true }, platform: 'win32', env: { PORTABLE_EXECUTABLE_FILE: 'D:\\VexApp.exe' }
  }), 'portable');
  assert.equal(detectRuntimeMode({
    app: { isPackaged: true }, platform: 'win32', env: { PORTABLE_EXECUTABLE_DIR: 'D:\\' }
  }), 'portable');
  assert.equal(detectRuntimeMode({ app: { isPackaged: true }, platform: 'win32', env: {} }), 'installed');
});

test('只有安装版开启自动更新，其他形态给出手动下载地址', () => {
  const installed = getRuntimeInfo({ app: { isPackaged: true }, platform: 'win32', env: {} });
  assert.deepEqual(installed, { mode: 'installed', autoUpdate: true, manualDownloadUrl: RELEASES_URL });

  const portable = getRuntimeInfo({
    app: { isPackaged: true }, platform: 'win32', env: { PORTABLE_EXECUTABLE_FILE: 'D:\\VexApp.exe' }
  });
  assert.equal(portable.mode, 'portable');
  assert.equal(portable.autoUpdate, false);
  assert.equal(portable.manualDownloadUrl, RELEASES_URL);

  const dev = getRuntimeInfo({ app: { isPackaged: false }, platform: 'win32', env: {} });
  assert.equal(dev.mode, 'dev');
  assert.equal(dev.autoUpdate, false);
});
