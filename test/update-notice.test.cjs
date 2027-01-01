'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getNoticeModel } = require('../lib/update-notice.cjs');

function snapshot(mode, update) {
  return { runtime: { mode }, update: Object.assign({ state: 'idle', percent: 0, version: '' }, update) };
}

test('开发模式不显示更新提示', () => {
  assert.equal(getNoticeModel(snapshot('dev', {})).show, false);
});

test('便携版提示便携版请手动下载新版', () => {
  const model = getNoticeModel(snapshot('portable', { message: '便携版请手动下载新版' }));
  assert.equal(model.show, true);
  assert.match(model.text, /便携版请手动下载新版/);
});

test('安装版各状态提示文案', () => {
  assert.equal(getNoticeModel(snapshot('installed', { state: 'idle' })).show, false);
  assert.equal(getNoticeModel(snapshot('installed', { state: 'checking' })).show, false);

  const available = getNoticeModel(snapshot('installed', { state: 'available', version: '0.1.1' }));
  assert.equal(available.show, true);
  assert.match(available.text, /0\.1\.1/);

  const downloading = getNoticeModel(snapshot('installed', { state: 'downloading', version: '0.1.1', percent: 42 }));
  assert.equal(downloading.show, true);
  assert.match(downloading.text, /42%/);

  const downloaded = getNoticeModel(snapshot('installed', { state: 'downloaded', version: '0.1.1', percent: 100 }));
  assert.equal(downloaded.show, true);
  assert.match(downloaded.text, /重启安装/);
  assert.match(downloaded.text, /托盘菜单/);
  assert.equal(downloaded.autoHideMs, 0);

  const error = getNoticeModel(snapshot('installed', { state: 'error' }));
  assert.equal(error.show, true);
  assert.match(error.text, /重试检查更新/);
  assert.match(error.text, /手动下载新版/);
});
