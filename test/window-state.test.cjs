'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { sanitizeBounds, createWindowStateStore } = require('../lib/window-state.cjs');

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const secondary = { x: 1920, y: 0, width: 1280, height: 1024 };

test('没有保存记录时在主屏居中', () => {
  const b = sanitizeBounds(null, [primary]);
  assert.equal(b.width, 1360);
  assert.equal(b.height, 860);
  assert.equal(b.x, 280);
  assert.equal(b.y, 90);
  assert.equal(b.maximized, false);
});

test('默认尺寸大于主屏时会缩到主屏内', () => {
  const small = { x: 0, y: 0, width: 1280, height: 720 };
  const b = sanitizeBounds(null, [small]);
  assert.equal(b.width, 1280);
  assert.equal(b.height, 720);
  assert.equal(b.x, 0);
  assert.equal(b.y, 0);
});

test('副屏上的窗口位置保持不变', () => {
  const b = sanitizeBounds({ x: 2000, y: 100, width: 1100, height: 800 }, [primary, secondary]);
  assert.deepEqual(b, { x: 2000, y: 100, width: 1100, height: 800, maximized: false });
});

test('显示器被拔掉后窗口回到主屏', () => {
  const b = sanitizeBounds({ x: 2500, y: 200, width: 1200, height: 800 }, [primary]);
  assert.equal(b.x, 360);
  assert.equal(b.y, 120);
  assert.equal(b.width, 1200);
  assert.equal(b.height, 800);
});

test('窗口有一部分露在屏幕外时会被夹回工作区', () => {
  const b = sanitizeBounds({ x: 1500, y: 900, width: 1200, height: 800 }, [primary]);
  assert.equal(b.x, 720);
  assert.equal(b.y, 240);
  assert.equal(b.width, 1200);
  assert.equal(b.height, 800);
});

test('超出副屏的窗口会被缩到副屏大小', () => {
  const b = sanitizeBounds({ x: 2000, y: 0, width: 4000, height: 3000 }, [primary, secondary]);
  assert.equal(b.width, 1280);
  assert.equal(b.height, 1024);
  assert.equal(b.x, 1920);
  assert.equal(b.y, 0);
});

test('窗口尺寸不小于最小值，且保留最大化标记', () => {
  const b = sanitizeBounds({ x: 100, y: 100, width: 200, height: 200, maximized: true }, [primary], { minWidth: 960, minHeight: 600 });
  assert.equal(b.width, 960);
  assert.equal(b.height, 600);
  assert.equal(b.maximized, true);
});

test('迷你播放器固定尺寸且不会跑出屏幕', () => {
  const opts = { width: 404, height: 132, minWidth: 404, minHeight: 132, maxWidth: 404, maxHeight: 132 };
  const b = sanitizeBounds({ x: 5000, y: 5000, width: 900, height: 500 }, [primary], opts);
  assert.equal(b.width, 404);
  assert.equal(b.height, 132);
  assert.ok(b.x >= 0 && b.x + b.width <= primary.width);
  assert.ok(b.y >= 0 && b.y + b.height <= primary.height);
});

test('状态文件可以读写，损坏文件不会让启动崩溃', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vexapp-state-'));
  const file = path.join(dir, 'state.json');

  fs.writeFileSync(file, '{broken json', 'utf8');
  const store = createWindowStateStore(file);
  const fallback = store.get('main', [primary]);
  assert.equal(fallback.width, 1360);

  store.set('main', { x: 10, y: 20, width: 1100, height: 700, maximized: false });
  const loaded = createWindowStateStore(file).get('main', [primary]);
  assert.deepEqual(loaded, { x: 10, y: 20, width: 1100, height: 700, maximized: false });

  fs.rmSync(dir, { recursive: true, force: true });
});
