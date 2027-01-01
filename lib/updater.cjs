'use strict';

const { getRuntimeInfo } = require('./runtime.cjs');

const UPDATE_STATES = Object.freeze([
  'idle',
  'checking',
  'available',
  'downloading',
  'downloaded',
  'error'
]);

function cleanVersion(info) {
  return String((info && info.version) || '').trim().slice(0, 40);
}

function errorMessage(err) {
  const message = (err && err.message) || String(err || 'update error');
  return String(message).trim().slice(0, 300) || 'update error';
}

/**
 * 自动更新只负责 Windows 安装版（NSIS）。
 * 便携版 / 开发模式直接返回禁用的 updater，不会加载或触碰 electron-updater，
 * 也不会尝试自替换。
 */
function createUpdater(options = {}) {
  const app = options.app;
  const onStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const runtime = getRuntimeInfo({ app, platform, env });
  const disabledByEnv = env.VEXAPP_DISABLE_UPDATE === '1';
  const enabled = runtime.mode === 'installed' && !disabledByEnv;

  const status = {
    state: 'idle',
    version: '',
    percent: 0,
    message: '',
    mode: runtime.mode,
    supported: enabled,
    autoUpdate: enabled,
    manualDownloadUrl: runtime.manualDownloadUrl,
    checkedAt: 0
  };

  let autoUpdater = options.autoUpdater || null;
  let checkTimer = null;
  let periodicTimer = null;
  let disposed = false;

  function emit(patch) {
    Object.assign(status, patch);
    onStatus({ ...status });
  }

  if (!enabled) {
    if (runtime.mode === 'portable') {
      status.message = '便携版请手动下载新版';
    } else if (runtime.mode === 'dev') {
      status.message = '开发模式不启用自动更新';
    } else if (disabledByEnv) {
      status.message = '已通过环境变量关闭自动更新';
    }

    return {
      enabled: false,
      mode: runtime.mode,
      check() {
        return false;
      },
      quitAndInstall() {
        return false;
      },
      openDownloadPage() {
        return status.manualDownloadUrl;
      },
      getStatus: () => ({ ...status }),
      dispose() {}
    };
  }

  if (!autoUpdater) {
    ({ autoUpdater } = require('electron-updater'));
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  if ('allowDowngrade' in autoUpdater || autoUpdater.allowDowngrade === undefined) {
    try { autoUpdater.allowDowngrade = false; } catch (_err) {}
  }
  try { autoUpdater.allowPrerelease = false; } catch (_err) {}

  const onChecking = () => emit({
    state: 'checking',
    percent: 0,
    message: '正在检查更新'
  });
  const onAvailable = (info) => emit({
    state: 'available',
    version: cleanVersion(info),
    percent: 0,
    message: '发现新版本，准备下载',
    checkedAt: Date.now()
  });
  const onNotAvailable = () => emit({
    state: 'idle',
    version: '',
    percent: 0,
    message: '已是最新版本',
    checkedAt: Date.now()
  });
  const onProgress = (progress) => {
    const raw = Number(progress && progress.percent);
    const percent = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0;
    if (status.state === 'downloading' && status.percent === percent) return;
    emit({
      state: 'downloading',
      percent,
      message: '正在下载更新'
    });
  };
  const onDownloaded = (info) => emit({
    state: 'downloaded',
    version: cleanVersion(info) || status.version,
    percent: 100,
    message: '下载完成，重启安装',
    checkedAt: Date.now()
  });
  const onError = (err) => {
    const message = errorMessage(err);
    emit({
      state: 'error',
      percent: 0,
      message,
      checkedAt: Date.now()
    });
    console.warn('[VexApp] 自动更新失败:', message);
  };

  autoUpdater.on('checking-for-update', onChecking);
  autoUpdater.on('update-available', onAvailable);
  autoUpdater.on('update-not-available', onNotAvailable);
  autoUpdater.on('download-progress', onProgress);
  autoUpdater.on('update-downloaded', onDownloaded);
  autoUpdater.on('error', onError);

  function check() {
    if (disposed) return false;
    if (status.state === 'checking' || status.state === 'downloading' || status.state === 'downloaded') return false;
    try {
      const result = autoUpdater.checkForUpdates();
      if (result && typeof result.catch === 'function') {
        result.catch((err) => {
          if (status.state !== 'error') onError(err);
        });
      }
      return true;
    } catch (err) {
      onError(err);
      return false;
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
    if (disposed || status.state !== 'downloaded') return false;
    try {
      autoUpdater.quitAndInstall(false, true);
      return true;
    } catch (err) {
      console.warn('[VexApp] 安装更新失败:', errorMessage(err));
      emit({
        state: 'error',
        message: '安装更新失败，请手动下载新版',
        checkedAt: Date.now()
      });
      return false;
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
    autoUpdater.removeListener('download-progress', onProgress);
    autoUpdater.removeListener('update-downloaded', onDownloaded);
    autoUpdater.removeListener('error', onError);
  }

  start();

  return {
    enabled: true,
    mode: runtime.mode,
    getStatus: () => ({ ...status }),
    check,
    quitAndInstall,
    openDownloadPage() {
      return status.manualDownloadUrl;
    },
    dispose
  };
}

module.exports = { UPDATE_STATES, createUpdater };
