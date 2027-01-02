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

// GitHub Provider 依赖 releases.atom / releases/latest 和 latest.yml 三次请求，任一请求被网络抖动打断都会失败。
// 备用源直接读取最新 Release 的 latest.yml 与安装包，少两次请求；只在主源失败后才切换。
const DEFAULT_FALLBACK_FEED_URL = 'https://github.com/JakeHe1314/VexApp/releases/latest/download';
const DEFAULT_RETRY_DELAYS_MS = Object.freeze([4000, 4000, 20000]);
const DEFAULT_RETRY_INTERVAL_MS = 15 * 60 * 1000;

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
  const fallbackFeedUrl = options.fallbackFeedUrl === undefined
    ? DEFAULT_FALLBACK_FEED_URL
    : String(options.fallbackFeedUrl || '').trim();
  const retryDelaysMs = Array.isArray(options.retryDelaysMs)
    ? options.retryDelaysMs.map(Number).filter((n) => Number.isFinite(n) && n > 0)
    : DEFAULT_RETRY_DELAYS_MS;
  const retryIntervalMs = Number.isFinite(Number(options.retryIntervalMs)) && Number(options.retryIntervalMs) > 0
    ? Number(options.retryIntervalMs)
    : DEFAULT_RETRY_INTERVAL_MS;
  const scheduleTimer = typeof options.setTimeout === 'function' ? options.setTimeout : setTimeout;
  const cancelTimer = typeof options.clearTimeout === 'function' ? options.clearTimeout : clearTimeout;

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
  let retryTimer = null;
  let disposed = false;
  let failureCount = 0;
  let errorSeq = 0;
  let feedMode = 'github';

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

  function clearRetryTimer() {
    if (!retryTimer) return;
    cancelTimer(retryTimer);
    retryTimer = null;
  }

  function clearFailureState() {
    failureCount = 0;
    clearRetryTimer();
  }

  function switchToFallbackFeed() {
    if (feedMode === 'fallback' || !fallbackFeedUrl) return false;
    if (typeof autoUpdater.setFeedURL !== 'function') return false;
    try {
      autoUpdater.setFeedURL({ provider: 'generic', url: fallbackFeedUrl });
      feedMode = 'fallback';
      console.warn('[VexApp] 自动更新切换备用源:', fallbackFeedUrl);
      return true;
    } catch (err) {
      console.warn('[VexApp] 自动更新切换备用源失败:', errorMessage(err));
      return false;
    }
  }

  function scheduleRetry() {
    if (disposed) return;
    clearRetryTimer();
    const attempt = failureCount;
    failureCount += 1;
    const delay = attempt < retryDelaysMs.length ? retryDelaysMs[attempt] : retryIntervalMs;
    retryTimer = scheduleTimer(() => {
      retryTimer = null;
      if (disposed) return;
      // 第一次自动重试仍走默认 GitHub 源，避免偶尔一次网络抖动就切到体积更大的整包下载。
      // 如果主源再次失败，之后的自动重试改走静态 latest.yml 备用源。
      if (attempt >= 1 && feedMode === 'github' && fallbackFeedUrl) {
        switchToFallbackFeed();
      }
      check();
    }, delay);
    if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
  }

  const onChecking = () => emit({
    state: 'checking',
    percent: 0,
    message: '正在检查更新'
  });
  const onAvailable = (info) => {
    clearFailureState();
    emit({
      state: 'available',
      version: cleanVersion(info),
      percent: 0,
      message: '发现新版本，准备下载',
      checkedAt: Date.now()
    });
  };
  const onNotAvailable = () => {
    clearFailureState();
    emit({
      state: 'idle',
      version: '',
      percent: 0,
      message: '已是最新版本',
      checkedAt: Date.now()
    });
  };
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
  const onDownloaded = (info) => {
    clearFailureState();
    emit({
      state: 'downloaded',
      version: cleanVersion(info) || status.version,
      percent: 100,
      message: '下载完成，重启安装',
      checkedAt: Date.now()
    });
  };
  const onError = (err) => {
    errorSeq += 1;
    const message = errorMessage(err);
    emit({
      state: 'error',
      percent: 0,
      message,
      checkedAt: Date.now()
    });
    console.warn('[VexApp] 自动更新失败:', message);
    scheduleRetry();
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
    clearRetryTimer();
    const seq = errorSeq;
    try {
      const result = autoUpdater.checkForUpdates();
      if (result && typeof result.catch === 'function') {
        result.catch((err) => {
          if (!disposed && errorSeq === seq) onError(err);
        });
      }
      return true;
    } catch (err) {
      if (errorSeq === seq) onError(err);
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
    clearRetryTimer();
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

module.exports = { UPDATE_STATES, DEFAULT_FALLBACK_FEED_URL, createUpdater };
