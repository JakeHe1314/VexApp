'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { WEB_CSP } = require('../lib/security.cjs');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('preload 只通过白名单 API 暴露能力，不暴露 ipcRenderer 全量', () => {
  for (const rel of ['preload.cjs', 'mini/preload.cjs', 'island/preload.cjs']) {
    const source = read(rel);
    assert.match(source, /contextBridge\.exposeInMainWorld\(/);
    assert.doesNotMatch(source, /exposeInMainWorld\([^)]*ipcRenderer/);
    assert.doesNotMatch(source, /ipcRenderer\s*,/);
  }
  const mainPreload = read('preload.cjs');
  assert.match(mainPreload, /toggleIsland\(\)/);
  assert.match(mainPreload, /onIslandState\(callback\)/);
  assert.match(mainPreload, /getIslandSettings\(\)/);
  assert.match(mainPreload, /updateIslandSettings\(patch\)/);
  assert.match(mainPreload, /previewIsland\(\)/);
  assert.match(mainPreload, /resetIslandPosition\(\)/);
  assert.match(mainPreload, /onIslandSettingsChanged\(callback\)/);
  assert.match(mainPreload, /getUpdateStatus\(\)/);
  assert.match(mainPreload, /onUpdateStatus\(callback\)/);
  assert.match(mainPreload, /fetchLyric\(id\)/);
  assert.match(mainPreload, /desktop:get-lyric/);
  assert.doesNotMatch(mainPreload, /toggleLyrics|onLyricsState|desktop:toggle-lyrics|desktop:lyrics-state/);
  assert.doesNotMatch(mainPreload, /checkForUpdates|quitAndInstall|installUpdate|downloadUpdate/);
  assert.match(mainPreload, /desktop:get-update-status/);
  assert.doesNotMatch(mainPreload, /desktop:(check|install|download|restart)-update/);

  const islandPreload = read('island/preload.cjs');
  assert.match(islandPreload, /island:set-interactive/);
  assert.match(islandPreload, /onSettings\(callback\)/);
  assert.match(islandPreload, /onEvent\(callback\)/);
  assert.match(islandPreload, /setInteractive\(interactive\)/);
  assert.doesNotMatch(islandPreload, /toggleLyrics|setExpanded/);

  assert.equal(fs.existsSync(path.join(root, 'lyrics')), false);
  const main = read('main.cjs');
  assert.doesNotMatch(main, /\.toggleLyrics\s*\(|onLyricsState|desktop:toggle-lyrics|createLyricsWindow/);
});

test('主窗口和辅助窗口都带 CSP，主窗口没有 unsafe-eval', () => {
  const web = read('web/index.html');
  assert.ok(web.includes('http-equiv="Content-Security-Policy"'));
  assert.ok(web.includes(WEB_CSP.replace(/"/g, '&quot;')));
  assert.ok(!/unsafe-eval/.test(web.slice(0, 1200)));
  assert.match(web, /window\.vexDesktop\.toggleIsland\(\)/);
  assert.match(web, /window\.vexDesktop\.onIslandState\(/);
  assert.doesNotMatch(web, /window\.vexDesktop\.toggleLyrics\(/);

  for (const rel of ['mini/index.html', 'island/index.html']) {
    const html = read(rel);
    assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
    assert.match(html, /script-src 'self'/);
    assert.doesNotMatch(html, /unsafe-eval|unsafe-inline/);
  }
});

test('所有窗口配置都走 createSecureWebPreferences，且灵动岛是独立透明置顶窗', () => {
  const main = read('main.cjs');
  const matches = main.match(/createSecureWebPreferences\(/g) || [];
  assert.equal(matches.length, 3);
  assert.doesNotMatch(main, /webPreferences:\s*\{/);
  const start = main.indexOf('function createIslandWindow');
  const end = main.indexOf('function toggleIslandWindow');
  const islandSection = main.slice(start, end);
  assert.match(islandSection, /frame:\s*false/);
  assert.match(islandSection, /transparent:\s*true/);
  assert.match(islandSection, /alwaysOnTop:\s*true/);
  assert.match(islandSection, /skipTaskbar:\s*true/);
  assert.match(islandSection, /hasShadow:\s*false/);
  assert.match(islandSection, /backgroundColor:\s*'#00000000'/);
  assert.match(islandSection, /focusable:\s*false/);
  assert.match(main, /showInactive\(\)/);
  assert.match(main, /setIgnoreMouseEvents\(true, \{ forward: true \}\)/);
  assert.doesNotMatch(main, /setIslandExpanded|islandAnimTimer|ISLAND_COLLAPSED|ISLAND_EXPANDED/);
});
