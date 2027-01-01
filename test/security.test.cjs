'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ALLOWED_EXTERNAL_PROTOCOLS,
  WEB_CSP,
  isAllowedExternalUrl,
  openExternalIfAllowed,
  isSameDocumentUrl,
  createSecureWebPreferences
} = require('../lib/security.cjs');

test('外链协议白名单只放行 https 和 mailto', () => {
  assert.deepEqual(ALLOWED_EXTERNAL_PROTOCOLS, ['https:', 'mailto:']);
  assert.equal(isAllowedExternalUrl('https://github.com/JakeHe1314/VexApp'), true);
  assert.equal(isAllowedExternalUrl('mailto:someone@example.com'), true);
  assert.equal(isAllowedExternalUrl('http://example.com'), false);
  assert.equal(isAllowedExternalUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedExternalUrl('file:///C:/Windows/System32/calc.exe'), false);
  assert.equal(isAllowedExternalUrl('cmd.exe'), false);
  assert.equal(isAllowedExternalUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isAllowedExternalUrl(''), false);
  assert.equal(isAllowedExternalUrl(null), false);
});

test('openExternalIfAllowed 只把白名单链接交给 shell', async () => {
  const opened = [];
  const shell = { openExternal: (url) => { opened.push(url); return Promise.resolve(); } };
  assert.equal(await openExternalIfAllowed(shell, 'javascript:alert(1)'), false);
  assert.equal(await openExternalIfAllowed(shell, 'https://example.com/a'), true);
  assert.equal(await openExternalIfAllowed(shell, 'mailto:a@b.com'), true);
  assert.deepEqual(opened, ['https://example.com/a', 'mailto:a@b.com']);

  const failing = { openExternal: () => Promise.reject(new Error('no handler')) };
  assert.equal(await openExternalIfAllowed(failing, 'https://example.com'), false);
});

test('站内导航只允许同一页面和 hash 变化', () => {
  const base = 'file:///C:/Program%20Files/VexApp/resources/app.asar/web/index.html';
  assert.equal(isSameDocumentUrl(base, base), true);
  assert.equal(isSameDocumentUrl(base, base + '#lyrics'), true);
  assert.equal(isSameDocumentUrl(base + '#a', base + '#b'), true);
  assert.equal(isSameDocumentUrl(base, 'https://github.com'), false);
  assert.equal(isSameDocumentUrl(base, 'file:///C:/Windows/System32/calc.exe'), false);
  assert.equal(isSameDocumentUrl('', base), false);
});

test('所有窗口的安全 webPreferences 强制开启隔离和安全开关', () => {
  const prefs = createSecureWebPreferences('C:\\app\\preload.cjs', {
    sandbox: false,
    nodeIntegration: true,
    contextIsolation: false,
    webSecurity: false,
    devTools: false,
    backgroundThrottling: false
  });
  assert.equal(prefs.preload, 'C:\\app\\preload.cjs');
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.webSecurity, true);
  assert.equal(prefs.allowRunningInsecureContent, false);
  assert.equal(prefs.webviewTag, false);
  assert.equal(prefs.nodeIntegrationInWorker, false);
  assert.equal(prefs.nodeIntegrationInSubFrames, false);
  assert.equal(prefs.safeDialogs, true);
  assert.equal(prefs.devTools, false);
  assert.equal(prefs.backgroundThrottling, false);
});

test('主窗口 CSP 禁止 eval、外部脚本、iframe 和 object', () => {
  assert.ok(!/\bunsafe-eval\b/.test(WEB_CSP));
  assert.ok(WEB_CSP.includes("script-src 'self' 'unsafe-inline'"));
  assert.ok(WEB_CSP.includes("object-src 'none'"));
  assert.ok(WEB_CSP.includes("frame-src 'none'"));
  assert.ok(WEB_CSP.includes("base-uri 'none'"));
  assert.ok(WEB_CSP.includes("form-action 'none'"));
});
