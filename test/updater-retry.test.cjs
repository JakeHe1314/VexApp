'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createUpdater } = require('../lib/updater.cjs');

function makeFakeUpdater() {
  class FakeUpdater extends EventEmitter {
    constructor() {
      super();
      this.checks = 0;
      this.feedUrls = [];
    }
    checkForUpdates() {
      this.checks += 1;
      this.emit('checking-for-update');
      return Promise.resolve();
    }
    setFeedURL(config) {
      this.feedUrls.push(config);
    }
  }
  return new FakeUpdater();
}

function makeFakeTimers() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimeout(fn, ms) {
      const task = { id: nextId++, fn, at: now + ms, delay: ms };
      tasks.set(task.id, task);
      return task;
    },
    clearTimeout(task) {
      if (task && task.id) tasks.delete(task.id);
    },
    pending() {
      return [...tasks.values()].map((task) => ({ delay: task.delay, at: task.at }));
    },
    advance(ms) {
      now += ms;
      const due = [...tasks.values()].filter((task) => task.at <= now).sort((a, b) => a.at - b.at);
      for (const task of due) {
        if (!tasks.has(task.id)) continue;
        tasks.delete(task.id);
        task.fn();
      }
    }
  };
}

test('更新失败会自动重试，主源再次失败后切换到静态 latest.yml 备用源', () => {
  const fake = makeFakeUpdater();
  const timers = makeFakeTimers();
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    fallbackFeedUrl: 'https://example.test/releases/latest/download',
    retryDelaysMs: [4000, 4000, 20000],
    retryIntervalMs: 60000,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    onStatus: () => {}
  });

  fake.emit('error', new Error('socket hang up'));
  assert.equal(updater.getStatus().state, 'error');
  assert.deepEqual(timers.pending().map((t) => t.delay), [4000]);

  timers.advance(3999);
  assert.equal(fake.checks, 0);
  timers.advance(1);
  assert.equal(fake.checks, 1);
  assert.equal(fake.feedUrls.length, 0);

  fake.emit('error', new Error('socket hang up'));
  assert.deepEqual(timers.pending().map((t) => t.delay), [4000]);
  timers.advance(4000);
  assert.equal(fake.checks, 2);
  assert.deepEqual(fake.feedUrls, [{ provider: 'generic', url: 'https://example.test/releases/latest/download' }]);

  fake.emit('update-not-available');
  assert.equal(updater.getStatus().state, 'idle');
  assert.equal(timers.pending().length, 0);

  fake.emit('error', new Error('offline again'));
  assert.deepEqual(timers.pending().map((t) => t.delay), [4000]);
  timers.advance(4000);
  assert.equal(fake.checks, 3);
  assert.equal(fake.feedUrls.length, 1);
  updater.dispose();
});

test('连续失败后改走长间隔重试，dispose 会清掉待执行的重试', () => {
  const fake = makeFakeUpdater();
  const timers = makeFakeTimers();
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    retryDelaysMs: [100, 200],
    retryIntervalMs: 5000,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    onStatus: () => {}
  });

  fake.emit('error', new Error('dns failed'));
  timers.advance(100);
  assert.equal(fake.checks, 1);

  fake.emit('error', new Error('dns failed'));
  timers.advance(200);
  assert.equal(fake.checks, 2);
  assert.equal(fake.feedUrls.length, 1);

  fake.emit('error', new Error('dns failed'));
  assert.deepEqual(timers.pending().map((t) => t.delay), [5000]);
  timers.advance(4999);
  assert.equal(fake.checks, 2);
  timers.advance(1);
  assert.equal(fake.checks, 3);

  fake.emit('error', new Error('dns failed'));
  assert.equal(timers.pending().length, 1);
  updater.dispose();
  assert.equal(timers.pending().length, 0);
  timers.advance(10000);
  assert.equal(fake.checks, 3);
});

test('checkForUpdates Promise 拒绝也会进入 error 并安排自动重试', async () => {
  class RejectingUpdater extends EventEmitter {
    constructor() {
      super();
      this.checks = 0;
    }
    checkForUpdates() {
      this.checks += 1;
      this.emit('checking-for-update');
      return Promise.reject(new Error('connect ETIMEDOUT'));
    }
  }
  const fake = new RejectingUpdater();
  const timers = makeFakeTimers();
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    retryDelaysMs: [4000],
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    onStatus: () => {}
  });
  assert.equal(updater.check(), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(updater.getStatus().state, 'error');
  assert.equal(updater.getStatus().message, 'connect ETIMEDOUT');
  assert.deepEqual(timers.pending().map((t) => t.delay), [4000]);
  updater.dispose();
});

test('备用源切换失败时仍继续自动重试', () => {
  const fake = makeFakeUpdater();
  fake.setFeedURL = () => { throw new Error('feed unsupported'); };
  const timers = makeFakeTimers();
  const updater = createUpdater({
    app: { isPackaged: true },
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    retryDelaysMs: [100, 200],
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    onStatus: () => {}
  });
  fake.emit('error', new Error('offline'));
  timers.advance(100);
  assert.equal(fake.checks, 1);
  fake.emit('error', new Error('offline'));
  timers.advance(200);
  assert.equal(fake.checks, 2);
  assert.equal(updater.getStatus().state, 'checking');
  updater.dispose();
});
