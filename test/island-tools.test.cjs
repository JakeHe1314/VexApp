'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'web', 'index.html'), 'utf8');
const desktopSettings = fs.readFileSync(path.join(root, 'lib', 'desktop-settings.cjs'), 'utf8');

test('灵动岛开关按钮：胶囊细线图标、开关态 tooltip 与原有切换逻辑保留', () => {
  assert.match(html, /<style id="vex-island-tools-style">/);
  assert.match(html, /<svg class="vex-island-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2\.5" y="7\.25" width="19" height="9\.5" rx="4\.75"\/>/);
  assert.doesNotMatch(html, /<path d="M4\.4 5\.4h7\.2M4\.4 8\.2h4\.4"\/>/);
  assert.match(html, /btn\.title = '灵动岛 关';/);
  assert.match(html, /btn\.title = on \? '灵动岛 开' : '灵动岛 关';/);
  assert.match(html, /window\.vexDesktop\.onIslandState\(function\(on\)\{ syncIslandBtn\(on\); \}\);/);
  assert.match(html, /btn\.addEventListener\('click', function\(e\)\{ e\.stopPropagation\(\); if \(pipWin\) close\(\); else open\(\); \}\);/);
});

test('灵动岛设置按钮：胶囊+滑杆图标、tooltip 与打开面板逻辑保留', () => {
  assert.match(desktopSettings, /btn\.title = '灵动岛设置';/);
  assert.match(desktopSettings, /btn\.setAttribute\('aria-label', '灵动岛设置'\);/);
  assert.match(desktopSettings, /<svg class="vex-island-settings-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2\.5" y="5\.5" width="19" height="13" rx="6\.5"\/>/);
  assert.match(desktopSettings, /<circle cx="15\.9" cy="9\.8" r="1\.45" fill="currentColor" stroke="none"\/>/);
  assert.doesNotMatch(desktopSettings, /<circle cx="8" cy="8" r="2\.2"\/>/);
  assert.match(desktopSettings, /if \(lyricBtn && lyricBtn\.parentNode === fctl\) fctl\.insertBefore\(btn, lyricBtn\.nextSibling\);/);
  assert.match(desktopSettings, /btn\.addEventListener\('click', function \(e\) \{ e\.stopPropagation\(\); if \(modal\.hidden\) openModal\(\); else closeModal\(\); \}\);/);
});

test('两个按钮共用 34×32 圆角胶囊、主题细线、hover/active 与键盘 focus 样式', () => {
  assert.match(html, /width:34px!important;height:32px!important;min-width:34px!important;min-height:32px!important;/);
  assert.match(html, /border-radius:11px!important/);
  assert.match(html, /width:18px!important;height:18px!important;display:block!important;/);
  assert.match(html, /html\[data-vex-theme="paper"\] body #focus \.fbar \.fctl #dlyricbtn,\s*html\[data-vex-theme="paper"\] body #focus \.fbar \.fctl #vex-island-settings-btn\{\s*--vit-focus:#c45a22/);
  assert.match(html, /html\[data-vex-theme="glass"\] body #focus \.fbar \.fctl #dlyricbtn,\s*html\[data-vex-theme="glass"\] body #focus \.fbar \.fctl #vex-island-settings-btn\{\s*--vit-focus:#e3efff/);
  assert.match(html, /#dlyricbtn:not\(\.on\)\{opacity:\.56!important\}/);
  assert.match(html, /#dlyricbtn:not\(\.on\):hover/);
  assert.match(html, /#dlyricbtn\.on:hover/);
  assert.match(html, /#dlyricbtn:active,\s*html\[data-vex-theme\] body #focus \.fbar \.fctl #vex-island-settings-btn:active\{\s*transform:scale\(\.94\)!important/);
  assert.match(html, /#dlyricbtn:focus-visible,\s*html\[data-vex-theme\] body #focus \.fbar \.fctl #vex-island-settings-btn:focus-visible\{\s*outline:2px solid var\(--vit-focus/);
});
