'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createUpdater } = require('../lib/updater.cjs');

test('未打包、非 Windows 或禁用时不启动更新', () => {
  for (const options of [
    { app: { isPackaged: false }, platform: 'win32', env: {} },
    { app: { isPackaged: true }, platform: 'linux', env: {} },
    { app: { isPackaged: true }, platform: 'win32', env: { VEXAPP_DISABLE_UPDATE: '1' } }
  ]) {
    const events = [];
    const updater = createUpdater({ ...options, onStatus: (s) => events.push(s) });
    assert.equal(updater.enabled, false);
    updater.check();
    updater.quitAndInstall();
    updater.dispose();
    assert.deepEqual(events, []);
    assert.equal(updater.getStatus().state, 'idle');
  }
});

test('Windows 安装版监听更新状态并转发 onStatus', () => {
  class FakeUpdater extends EventEmitter {
    constructor() {
      super();
      this.autoDownload = false;
      this.autoInstallOnAppQuit = false;
      this.checks = 0;
      this.installs = 0;
    }
    checkForUpdates() {
      this.checks += 1;
      this.emit('checking-for-update');
      return Promise.resolve();
    }
    quitAndInstall() {
      this.installs += 1;
    }
  }

  const fake = new FakeUpdater();
  const seen = [];
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    onStatus: (s) => seen.push({ ...s })
  });

  assert.equal(updater.enabled, true);
  assert.equal(fake.autoDownload, true);
  assert.equal(fake.autoInstallOnAppQuit, true);
  assert.equal(fake.listenerCount('update-downloaded'), 1);

  fake.emit('checking-for-update');
  fake.emit('update-available', { version: '0.2.0' });
  fake.emit('update-downloaded', { version: '0.2.0' });
  assert.equal(updater.getStatus().state, 'downloaded');
  assert.equal(updater.getStatus().version, '0.2.0');
  assert.deepEqual(seen.map((s) => s.state), ['checking', 'available', 'downloaded']);

  updater.check();
  assert.equal(fake.checks, 1);

  updater.quitAndInstall();
  assert.equal(fake.installs, 1);

  updater.dispose();
  assert.equal(fake.listenerCount('update-downloaded'), 0);
  updater.dispose();
});
