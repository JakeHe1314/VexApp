'use strict';

/**
 * 自动更新只负责 Windows 安装版（NSIS）。
 * 便携版无法自更新，会在菜单里自然跳过。
 */
function createUpdater(options = {}) {
  const app = options.app;
  const onStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const enabled = !!app && !!app.isPackaged && platform === 'win32' && env.VEXAPP_DISABLE_UPDATE !== '1';

  const status = { state: 'idle', version: '', message: '' };
  let autoUpdater = options.autoUpdater || null;
  let checkTimer = null;
  let periodicTimer = null;
  let disposed = false;

  function emit(next) {
    Object.assign(status, next);
    onStatus({ ...status });
  }

  if (!enabled) {
    return {
      enabled: false,
      getStatus: () => ({ ...status }),
      check() {},
      quitAndInstall() {},
      dispose() {}
    };
  }

  if (!autoUpdater) {
    ({ autoUpdater } = require('electron-updater'));
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  const onChecking = () => emit({ state: 'checking', message: '' });
  const onAvailable = (info) => emit({ state: 'available', version: (info && info.version) || '', message: '' });
  const onNotAvailable = () => emit({ state: 'current', version: '', message: '' });
  const onDownloaded = (info) => emit({ state: 'downloaded', version: (info && info.version) || '', message: '' });
  const onError = (err) => {
    // 更新服务器连不上属于常态（断网、代理、GitHub 限流），只记日志不打扰用户
    const message = (err && err.message) || String(err || 'update error');
    emit({ state: 'error', message });
    console.warn('[VexApp] 自动更新检查失败:', message);
  };

  autoUpdater.on('checking-for-update', onChecking);
  autoUpdater.on('update-available', onAvailable);
  autoUpdater.on('update-not-available', onNotAvailable);
  autoUpdater.on('update-downloaded', onDownloaded);
  autoUpdater.on('error', onError);

  function check() {
    if (disposed) return;
    try {
      const result = autoUpdater.checkForUpdates();
      if (result && typeof result.catch === 'function') {
        result.catch((err) => {
          if (status.state !== 'error') onError(err);
        });
      }
    } catch (err) {
      onError(err);
    }
  }

  function start() {
    if (disposed) return;
    checkTimer = setTimeout(check, 8000);
    if (checkTimer.unref) checkTimer.unref();
    periodicTimer = setInterval(check, 6 * 60 * 60 * 1000);
    if (periodicTimer.unref) periodicTimer.unref();
  }

  function quitAndInstall() {
    try {
      autoUpdater.quitAndInstall(false, true);
    } catch (err) {
      console.warn('[VexApp] 安装更新失败:', err && err.message);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (checkTimer) clearTimeout(checkTimer);
    if (periodicTimer) clearInterval(periodicTimer);
    checkTimer = null;
    periodicTimer = null;
    autoUpdater.removeListener('checking-for-update', onChecking);
    autoUpdater.removeListener('update-available', onAvailable);
    autoUpdater.removeListener('update-not-available', onNotAvailable);
    autoUpdater.removeListener('update-downloaded', onDownloaded);
    autoUpdater.removeListener('error', onError);
  }

  start();

  return {
    enabled: true,
    getStatus: () => ({ ...status }),
    check,
    quitAndInstall,
    dispose
  };
}

module.exports = { createUpdater };
