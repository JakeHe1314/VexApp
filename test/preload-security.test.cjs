'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { WEB_CSP } = require('../lib/security.cjs');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('preload 只通过白名单 API 暴露能力，不暴露 ipcRenderer 全量', () => {
  for (const rel of ['preload.cjs', 'mini/preload.cjs', 'island/preload.cjs', 'lyrics/preload.cjs']) {
    const source = read(rel);
    assert.match(source, /contextBridge\.exposeInMainWorld\(/);
    assert.doesNotMatch(source, /exposeInMainWorld\([^)]*ipcRenderer/);
    assert.doesNotMatch(source, /ipcRenderer\s*,/);
  }
  const mainPreload = read('preload.cjs');
  assert.match(mainPreload, /getUpdateStatus\(\)/);
  assert.match(mainPreload, /onUpdateStatus\(callback\)/);
  assert.doesNotMatch(mainPreload, /checkForUpdates|quitAndInstall|installUpdate|downloadUpdate/);
  assert.match(mainPreload, /desktop:get-update-status/);
  assert.doesNotMatch(mainPreload, /desktop:(check|install|download|restart)-update/);
});

test('主窗口和辅助窗口都带 CSP，主窗口没有 unsafe-eval', () => {
  const web = read('web/index.html');
  assert.ok(web.includes('http-equiv="Content-Security-Policy"'));
  assert.ok(web.includes(WEB_CSP.replace(/"/g, '&quot;')));
  assert.ok(!/unsafe-eval/.test(web.slice(0, 1200)));

  for (const rel of ['mini/index.html', 'island/index.html', 'lyrics/index.html']) {
    const html = read(rel);
    assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
    assert.match(html, /script-src 'self'/);
    assert.doesNotMatch(html, /unsafe-eval|unsafe-inline/);
  }
});

test('所有窗口配置都走 createSecureWebPreferences', () => {
  const main = read('main.cjs');
  const matches = main.match(/createSecureWebPreferences\(/g) || [];
  assert.equal(matches.length, 4);
  assert.doesNotMatch(main, /webPreferences:\s*\{/);
});
