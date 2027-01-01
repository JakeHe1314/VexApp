'use strict';

const ALLOWED_EXTERNAL_PROTOCOLS = Object.freeze(['https:', 'mailto:']);
const EXTERNAL_PROTOCOL_SET = new Set(ALLOWED_EXTERNAL_PROTOCOLS);

// 主窗口是单文件网页：46 段内联脚本、28 段内联样式和 114 处 style 属性是页面本体的一部分。
// 因此保留 script/style 的 'unsafe-inline'，但去掉 'unsafe-eval'，并禁止外部脚本、iframe、
// object/embed、base 改写和表单提交；远程图片 / 音频 / 接口仍按页面原有功能放行。
const WEB_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; media-src 'self' data: blob: https: http:; connect-src 'self' data: blob: https: http:; font-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function parseUrl(value) {
  try {
    return new URL(String(value || '').trim());
  } catch (_err) {
    return null;
  }
}

function isAllowedExternalUrl(value) {
  const url = parseUrl(value);
  if (!url || !EXTERNAL_PROTOCOL_SET.has(url.protocol)) return false;
  if (url.protocol === 'https:' && !url.hostname) return false;
  if (url.protocol === 'mailto:' && !url.pathname) return false;
  return true;
}

function openExternalIfAllowed(shell, value) {
  if (!shell || typeof shell.openExternal !== 'function' || !isAllowedExternalUrl(value)) {
    return Promise.resolve(false);
  }
  try {
    return Promise.resolve(shell.openExternal(String(value).trim()))
      .then(() => true)
      .catch(() => false);
  } catch (_err) {
    return Promise.resolve(false);
  }
}

function stripHash(value) {
  const raw = String(value || '');
  const index = raw.indexOf('#');
  return index === -1 ? raw : raw.slice(0, index);
}

function isSameDocumentUrl(currentUrl, targetUrl) {
  const current = stripHash(currentUrl);
  const target = stripHash(targetUrl);
  return !!current && !!target && current === target;
}

function createSecureWebPreferences(preloadPath, extra = {}) {
  const merged = Object.assign({}, extra || {});
  delete merged.preload;
  return Object.assign({}, merged, {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    safeDialogs: true,
    spellcheck: false
  });
}

module.exports = {
  ALLOWED_EXTERNAL_PROTOCOLS,
  WEB_CSP,
  isAllowedExternalUrl,
  openExternalIfAllowed,
  isSameDocumentUrl,
  createSecureWebPreferences
};
