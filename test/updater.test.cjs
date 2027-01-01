'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createUpdater, UPDATE_STATES } = require('../lib/updater.cjs');

function makeFakeUpdater(options = {}) {
  class FakeUpdater extends EventEmitter {
    constructor() {
      super();
      this.autoDownload = false;
      this.autoInstallOnAppQuit = false;
      this.checks = 0;
      this.installs = 0;
      this.throwOnInstall = !!options.throwOnInstall;
    }
    checkForUpdates() {
      this.checks += 1;
      this.emit('checking-for-update');
      return Promise.resolve();
    }
    quitAndInstall() {
      this.installs += 1;
      if (this.throwOnInstall) throw new Error('install failed');
    }
  }
  return new FakeUpdater();
}

test('更新状态机只包含约定的六种状态', () => {
  assert.deepEqual(UPDATE_STATES, ['idle', 'checking', 'available', 'downloading', 'downloaded', 'error']);
});

test('未打包、非 Windows 为 dev 模式，不加载也不触发自动更新', () => {
  for (const options of [
    { app: { isPackaged: false }, platform: 'win32', env: {} },
    { app: { isPackaged: true }, platform: 'linux', env: {} }
  ]) {
    const events = [];
    const updater = createUpdater({ ...options, onStatus: (s) => events.push(s) });
    assert.equal(updater.enabled, false);
    assert.equal(updater.mode, 'dev');
    assert.equal(updater.check(), false);
    assert.equal(updater.quitAndInstall(), false);
    updater.dispose();
    assert.deepEqual(events, []);
    const status = updater.getStatus();
    assert.equal(status.state, 'idle');
    assert.equal(status.mode, 'dev');
    assert.equal(status.supported, false);
    assert.equal(status.autoUpdate, false);
    assert.equal(status.message, '开发模式不启用自动更新');
    assert.equal(status.manualDownloadUrl, 'https://github.com/JakeHe1314/VexApp/releases/latest');
  }
});

test('Windows 便携版禁用自动更新并提示手动下载', () => {
  const events = [];
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: { PORTABLE_EXECUTABLE_FILE: 'D:\\VexApp-0.1.1-portable.exe', PORTABLE_EXECUTABLE_DIR: 'D:\\' },
    onStatus: (s) => events.push(s)
  });
  assert.equal(updater.enabled, false);
  assert.equal(updater.mode, 'portable');
  assert.equal(updater.check(), false);
  assert.equal(updater.quitAndInstall(), false);
  updater.dispose();
  assert.deepEqual(events, []);
  const status = updater.getStatus();
  assert.equal(status.state, 'idle');
  assert.equal(status.mode, 'portable');
  assert.equal(status.supported, false);
  assert.equal(status.message, '便携版请手动下载新版');
});

test('安装版被环境变量关闭更新时只读提示、不调用 electron-updater', () => {
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: { VEXAPP_DISABLE_UPDATE: '1' }
  });
  assert.equal(updater.enabled, false);
  assert.equal(updater.mode, 'installed');
  assert.equal(updater.getStatus().supported, false);
  assert.equal(updater.getStatus().message, '已通过环境变量关闭自动更新');
});

test('Windows 安装版走完整状态机：checking → available → downloading → downloaded', () => {
  const fake = makeFakeUpdater();
  const seen = [];
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    onStatus: (s) => seen.push({ ...s })
  });

  assert.equal(updater.enabled, true);
  assert.equal(updater.mode, 'installed');
  assert.equal(fake.autoDownload, true);
  assert.equal(fake.autoInstallOnAppQuit, true);
  assert.equal(fake.listenerCount('update-downloaded'), 1);
  assert.equal(fake.listenerCount('download-progress'), 1);
  assert.equal(fake.listenerCount('update-not-available'), 1);

  fake.emit('checking-for-update');
  fake.emit('update-available', { version: '0.1.1' });
  fake.emit('download-progress', { percent: 42.4 });
  fake.emit('download-progress', { percent: 42.4 });
  fake.emit('download-progress', { percent: 80 });
  fake.emit('update-downloaded', { version: '0.1.1' });

  assert.deepEqual(seen.map((s) => s.state), ['checking', 'available', 'downloading', 'downloading', 'downloaded']);
  assert.equal(seen[2].percent, 42);
  assert.equal(seen[3].percent, 80);
  assert.equal(updater.getStatus().state, 'downloaded');
  assert.equal(updater.getStatus().version, '0.1.1');
  assert.equal(updater.getStatus().percent, 100);
  assert.equal(updater.getStatus().message, '下载完成，重启安装');
  for (const item of seen) assert.ok(UPDATE_STATES.includes(item.state));

  assert.equal(updater.check(), false);
  assert.equal(fake.checks, 0);

  assert.equal(updater.quitAndInstall(), true);
  assert.equal(fake.installs, 1);

  updater.dispose();
  assert.equal(fake.listenerCount('update-downloaded'), 0);
  assert.equal(fake.listenerCount('download-progress'), 0);
  updater.dispose();
});

test('已是最新版本回到 idle，失败进入 error 后允许重试', async () => {
  const fake = makeFakeUpdater();
  const seen = [];
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    onStatus: (s) => seen.push({ ...s })
  });

  fake.emit('checking-for-update');
  fake.emit('update-not-available');
  assert.equal(updater.getStatus().state, 'idle');
  assert.equal(updater.getStatus().message, '已是最新版本');
  assert.ok(updater.getStatus().checkedAt > 0);

  fake.emit('error', new Error('network down'));
  assert.equal(updater.getStatus().state, 'error');
  assert.equal(updater.getStatus().message, 'network down');
  assert.equal(updater.quitAndInstall(), false);
  assert.equal(fake.installs, 0);

  assert.equal(updater.check(), true);
  assert.equal(fake.checks, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(updater.getStatus().state, 'checking');

  updater.dispose();
});

test('安装失败时退出 downloaded 状态并提示手动下载', () => {
  const fake = makeFakeUpdater({ throwOnInstall: true });
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    onStatus: () => {}
  });
  fake.emit('update-available', { version: '0.1.1' });
  fake.emit('download-progress', { percent: 100 });
  fake.emit('update-downloaded', { version: '0.1.1' });
  assert.equal(updater.quitAndInstall(), false);
  assert.equal(fake.installs, 1);
  assert.equal(updater.getStatus().state, 'error');
  assert.equal(updater.getStatus().message, '安装更新失败，请手动下载新版');
  updater.dispose();
});
