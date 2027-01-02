'use strict';

const {
  app, BrowserWindow, Menu, Tray, dialog, shell, session, globalShortcut, ipcMain, nativeImage, screen
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const { createWindowStateStore } = require('./lib/window-state.cjs');
const {
  buildStateProbe, buildCommandScript, isAllowedCommand, normalizeState, EMPTY_STATE
} = require('./lib/media-bridge.cjs');
const { createUpdater } = require('./lib/updater.cjs');
const { getRuntimeInfo } = require('./lib/runtime.cjs');
const { createLyricFetcher } = require('./lib/lyrics.cjs');
const {
  openExternalIfAllowed, isSameDocumentUrl, createSecureWebPreferences
} = require('./lib/security.cjs');
const { buildUpdateNoticeScript } = require('./lib/update-notice.cjs');
const { buildDesktopSettingsScript } = require('./lib/desktop-settings.cjs');
const {
  ISLAND_WINDOW, normalizeIslandSettings, mergeIslandSettings, computeIslandLayout,
  relativeIslandPosition, resolveIslandTheme, detectIslandNotice
} = require('./lib/island-config.cjs');

const APP_NAME = 'VexApp';
const APP_TITLE = 'VexApp · Vex 音乐';
const IS_SMOKE = process.argv.includes('--smoke-test') && !app.isPackaged;
const RUNTIME_INFO = Object.freeze(getRuntimeInfo({ app }));
const ICON_PATH = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const TRAY_ICON_PATH = path.join(__dirname, 'build', 'tray.png');
const STATE_POLL_MS = 500;

app.setName(APP_NAME);
// 和网页端保持一致：首次用户手势前不创建 / 解锁音频上下文
app.commandLine.appendSwitch('autoplay-policy', 'user-gesture-required');
// 媒体键统一由 globalShortcut 接管，避免 Chromium 再处理一次导致播放 / 暂停被切换两下
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');

let mainWindow = null;
let miniWindow = null;
let miniReady = false;
let islandWindow = null;
let islandReady = false;
let islandInteractive = false;
let islandSettings = normalizeIslandSettings(null);
let islandPositionSaveTimer = null;
let islandPreviewTimer = null;
let islandPreviewPending = null;
let islandEventSeq = 0;
let islandDisplayListenersBound = false;
let mainHtmlFullscreen = false;
let pendingMediaCommand = null;
let tray = null;
let stateStore = null;
let updater = null;
let lyricFetcher = null;
let isQuitting = false;
let pageLoaded = false;
let mainRendererRecoveryTimer = null;
let mainRendererCrashTimes = [];
let smokeStateFrozen = false;
let prefs = {};

let playbackState = { ...EMPTY_STATE };
let statePollTimer = null;
let stateBusy = false;
let mainBoundsSaveTimer = null;
let miniBoundsSaveTimer = null;
let trayMenuKey = '';
let trayTooltip = '';
let thumbarKey = '';
let registeredShortcuts = 0;
let lastMiniBounds = null;

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!stateStore) return;
    showMainWindow();
  });

  app.on('web-contents-created', (_event, contents) => {
    // 禁止内嵌 webview
    contents.on('will-attach-webview', (event) => event.preventDefault());

    // 只允许停留在应用自己的本地页面；外链只放行白名单协议并交给系统浏览器
    const handleNavigation = (event, targetUrl) => {
      const current = contents.getURL();
      if (isSameDocumentUrl(current, targetUrl)) return;
      event.preventDefault();
      openExternalIfAllowed(shell, targetUrl);
    };
    contents.on('will-navigate', handleNavigation);
    contents.on('will-redirect', handleNavigation);

    contents.setWindowOpenHandler(({ url }) => {
      openExternalIfAllowed(shell, url);
      return { action: 'deny' };
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    cleanupBeforeQuit();
  });

  app.on('window-all-closed', () => {
    // 托盘存在时关闭窗口只是隐藏；真正退出走 before-quit / 托盘“退出”
    if (process.platform !== 'darwin' && !tray) app.quit();
  });

  app.whenReady().then(init).catch((err) => {
    console.error('[VexApp] 启动失败:', err);
    dialog.showErrorBox('VexApp 启动失败', String((err && err.message) || err));
    app.quit();
  });
}

function init() {
  loadPrefs();
  stateStore = createWindowStateStore(path.join(app.getPath('userData'), 'window-state.json'));

  // 权限最小化：只有主窗口能申请全屏，其余摄像头 / 麦克风 / 定位 / 通知等一律拒绝
  const ses = session.defaultSession;
  const isTrustedMain = (wc) => !!(mainWindow && !mainWindow.isDestroyed() && wc === mainWindow.webContents);
  ses.setPermissionRequestHandler((wc, permission, callback) => {
    callback(isTrustedMain(wc) && permission === 'fullscreen');
  });
  ses.setPermissionCheckHandler((wc, permission) => isTrustedMain(wc) && permission === 'fullscreen');

  registerMiniIpc();
  registerIslandIpc();
  registerDesktopBridgeIpc();

  updater = createUpdater({
    app,
    onStatus: handleUpdateStatus
  });

  createMainWindow();
  createTray();
  registerMediaShortcuts();
  bindIslandDisplayListeners();

  // 桌面灵动岛按持久化设置恢复；默认开启
  if (islandSettings.enabled) createIslandWindow();
  refreshTrayMenu(true);

  app.on('activate', () => {
    if (!mainWindow) createMainWindow();
    showMainWindow();
  });
}

/* ------------------------------------------------------------------ */
/* 主窗口                                                              */
/* ------------------------------------------------------------------ */

function getWorkAreas() {
  const primary = screen.getPrimaryDisplay();
  const areas = [primary.workArea];
  for (const display of screen.getAllDisplays()) {
    if (display.id !== primary.id) areas.push(display.workArea);
  }
  return areas;
}

function createMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;

  const indexPath = path.join(__dirname, 'web', 'index.html');
  if (!fs.existsSync(indexPath)) {
    dialog.showErrorBox('找不到页面文件', '安装包不完整：缺少 web/index.html，请重新下载或重新构建 VexApp。');
    isQuitting = true;
    app.quit();
    return null;
  }

  Menu.setApplicationMenu(null);

  const saved = stateStore.get('main', getWorkAreas(), { minWidth: 960, minHeight: 600 });
  const startHidden = process.argv.includes('--hidden');

  mainWindow = new BrowserWindow({
    x: saved.x,
    y: saved.y,
    width: saved.width,
    height: saved.height,
    minWidth: 960,
    minHeight: 600,
    title: APP_TITLE,
    backgroundColor: '#efe6d6',
    show: false,
    autoHideMenuBar: true,
    icon: ICON_PATH,
    webPreferences: createSecureWebPreferences(path.join(__dirname, 'preload.cjs'), {
      devTools: !app.isPackaged,
      // 隐藏到托盘时也不要暂停网页里的音频与计时器
      backgroundThrottling: false
    })
  });

  // 保持桌面端品牌标题，不让网页标题覆盖任务栏窗口标题
  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(APP_TITLE);
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (saved.maximized) mainWindow.maximize();
    if (!startHidden) mainWindow.show();
    refreshTrayMenu(true);
  });

  mainWindow.on('show', () => refreshTrayMenu(true));
  mainWindow.on('hide', () => refreshTrayMenu(true));
  mainWindow.on('resize', scheduleSaveMainState);
  mainWindow.on('move', scheduleSaveMainState);
  mainWindow.on('maximize', scheduleSaveMainState);
  mainWindow.on('unmaximize', scheduleSaveMainState);
  mainWindow.on('enter-full-screen', handleMainFullscreenChange);
  mainWindow.on('leave-full-screen', handleMainFullscreenChange);

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      saveMainStateNow();
      mainWindow.hide();
      return;
    }
    saveMainStateNow();
  });

  mainWindow.on('closed', () => {
    stopStatePolling();
    pageLoaded = false;
    mainHtmlFullscreen = false;
    mainWindow = null;
    refreshTrayMenu(true);
  });

  mainWindow.webContents.on('enter-html-full-screen', () => {
    mainHtmlFullscreen = true;
    handleMainFullscreenChange();
  });
  mainWindow.webContents.on('leave-html-full-screen', () => {
    mainHtmlFullscreen = false;
    handleMainFullscreenChange();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    pageLoaded = true;
    mainHtmlFullscreen = false;
    startStatePolling();
    refreshTrayMenu(true);
    pollPlaybackState();
    sendIslandEnabledStateToMain();
    sendIslandSettingsToMain();
    sendUpdateStatusToRenderer();
    installUpdateNotice();
    installDesktopSettings();
    if (pendingMediaCommand) {
      const pending = pendingMediaCommand;
      pendingMediaCommand = null;
      setTimeout(() => dispatchMediaCommand(pending.command, pending.payload), 600);
    }
    if (IS_SMOKE) runSmokeTest();
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    pageLoaded = false;
    const reason = (details && details.reason) || 'unknown';
    console.warn('[VexApp] 页面进程退出:', reason);
    // 沉浸模式等重负载场景偶发渲染进程退出时，自动重载一次，避免只剩空窗口。
    if (isQuitting || !mainWindow || mainWindow.isDestroyed()) return;
    const now = Date.now();
    mainRendererCrashTimes = mainRendererCrashTimes.filter((t) => now - t < 60000);
    mainRendererCrashTimes.push(now);
    if (mainRendererCrashTimes.length > 3) {
      console.error('[VexApp] 页面进程 60 秒内多次退出，停止自动恢复，等待用户重启应用');
      return;
    }
    if (mainRendererRecoveryTimer) return;
    mainRendererRecoveryTimer = setTimeout(() => {
      mainRendererRecoveryTimer = null;
      if (isQuitting || !mainWindow || mainWindow.isDestroyed()) return;
      try {
        console.warn('[VexApp] 正在自动重新加载主页面');
        mainWindow.webContents.reload();
      } catch (err) {
        console.warn('[VexApp] 自动重新加载主页面失败:', err && err.message);
      }
    }, 700);
  });

  mainWindow.on('unresponsive', () => {
    console.warn('[VexApp] 主窗口无响应');
  });

  mainWindow.loadFile(indexPath).catch((err) => {
    console.error('[VexApp] 加载本地页面失败:', err);
    dialog.showErrorBox('页面加载失败', '请重新下载或重新构建 VexApp。');
  });

  return mainWindow;
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
  refreshTrayMenu(true);
}

function toggleMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    showMainWindow();
    return;
  }
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    saveMainStateNow();
    mainWindow.hide();
  } else {
    showMainWindow();
  }
}

function getMainBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const bounds = mainWindow.getNormalBounds();
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    maximized: mainWindow.isMaximized()
  };
}

function saveMainStateNow() {
  if (mainBoundsSaveTimer) {
    clearTimeout(mainBoundsSaveTimer);
    mainBoundsSaveTimer = null;
  }
  const bounds = getMainBounds();
  if (bounds && stateStore) stateStore.set('main', bounds);
}

function scheduleSaveMainState() {
  if (mainBoundsSaveTimer) clearTimeout(mainBoundsSaveTimer);
  mainBoundsSaveTimer = setTimeout(saveMainStateNow, 400);
}

/* ------------------------------------------------------------------ */
/* 托盘                                                                */
/* ------------------------------------------------------------------ */

function createTray() {
  if (tray || process.env.VEXAPP_DISABLE_TRAY === '1') return;
  try {
    let image = nativeImage.createFromPath(TRAY_ICON_PATH);
    if (image.isEmpty()) image = nativeImage.createFromPath(ICON_PATH);
    if (image.isEmpty()) throw new Error('托盘图标为空');
    tray = new Tray(image);
    tray.setToolTip(APP_NAME);
    if (process.platform === 'win32') {
      tray.on('click', toggleMainWindow);
    }
    tray.on('double-click', showMainWindow);
    refreshTrayMenu(true);
  } catch (err) {
    tray = null;
    console.warn('[VexApp] 托盘初始化失败（不影响主窗口使用）:', err && err.message);
  }
}

function truncate(text, max) {
  const s = String(text || '').trim();
  if (s.length <= max) return s;
  return s.slice(0, Math.max(1, max - 1)) + '…';
}

function getDefaultUpdateStatus() {
  return {
    state: 'idle',
    version: '',
    percent: 0,
    message: '',
    mode: RUNTIME_INFO.mode,
    supported: false,
    autoUpdate: false,
    manualDownloadUrl: RUNTIME_INFO.manualDownloadUrl,
    checkedAt: 0
  };
}

function getUpdateSnapshot() {
  return {
    runtime: {
      mode: RUNTIME_INFO.mode,
      autoUpdate: RUNTIME_INFO.mode === 'installed' && !!(updater && updater.enabled),
      manualDownloadUrl: RUNTIME_INFO.manualDownloadUrl
    },
    update: updater ? updater.getStatus() : getDefaultUpdateStatus()
  };
}

function sendUpdateStatusToRenderer() {
  if (!mainWindow || mainWindow.isDestroyed() || !pageLoaded) return;
  try {
    mainWindow.webContents.send('desktop:update-status', getUpdateSnapshot());
  } catch (_err) {}
}

function installUpdateNotice() {
  if (!mainWindow || mainWindow.isDestroyed() || !pageLoaded) return;
  mainWindow.webContents.executeJavaScript(buildUpdateNoticeScript(), true).catch((err) => {
    console.warn('[VexApp] 注入更新提示失败:', err && err.message);
  });
}

function installDesktopSettings() {
  if (!mainWindow || mainWindow.isDestroyed() || !pageLoaded) return;
  mainWindow.webContents.executeJavaScript(buildDesktopSettingsScript(), true).catch((err) => {
    console.warn('[VexApp] 注入桌面设置面板失败:', err && err.message);
  });
}

function handleUpdateStatus() {
  refreshTrayMenu();
  sendUpdateStatusToRenderer();
}

function checkForUpdates() {
  if (!updater) return false;
  return updater.check();
}

function openManualUpdateDownload() {
  const status = updater ? updater.getStatus() : null;
  const url = (status && status.manualDownloadUrl) || RUNTIME_INFO.manualDownloadUrl;
  return openExternalIfAllowed(shell, url);
}

function buildUpdateMenuItems() {
  const status = updater ? updater.getStatus() : getDefaultUpdateStatus();
  const mode = status.mode || RUNTIME_INFO.mode;

  if (mode === 'portable') {
    return [{ label: '便携版请手动下载新版', click: openManualUpdateDownload }];
  }
  if (mode !== 'installed') {
    return [{ label: '开发模式 · 自动更新已关闭', enabled: false }];
  }
  if (!status.supported) {
    return [
      { label: '自动更新已关闭', enabled: false },
      { label: '手动下载新版', click: openManualUpdateDownload }
    ];
  }

  const versionText = status.version ? ` v${status.version}` : '';
  switch (status.state) {
    case 'checking':
      return [{ label: '正在检查更新…', enabled: false }];
    case 'available':
      return [{ label: `发现新版本${versionText}，准备下载…`, enabled: false }];
    case 'downloading':
      return [{ label: `正在下载更新${versionText}…`, enabled: false }];
    case 'downloaded':
      return [{ label: `重启安装更新${versionText}`, click: installUpdate }];
    case 'error':
      return [
        { label: '重试检查更新', click: checkForUpdates },
        { label: '手动下载新版', click: openManualUpdateDownload }
      ];
    default:
      return [{
        label: status.message === '已是最新版本' ? '已是最新版本（再检查一次）' : '检查更新',
        click: checkForUpdates
      }];
  }
}

function buildTrayTemplate() {
  const visible = !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const hasTrack = !!playbackState.hasTrack;
  const title = playbackState.title || '未知歌曲';
  const template = [
    { label: visible ? '隐藏主界面' : '显示主界面', click: toggleMainWindow },
    { type: 'separator' },
    {
      label: hasTrack ? `${playbackState.playing ? '暂停' : '播放'}：${truncate(title, 22)}` : '播放 / 暂停（还没点歌）',
      enabled: hasTrack,
      click: () => dispatchMediaCommand('toggle')
    },
    { label: '上一首', enabled: hasTrack, click: () => dispatchMediaCommand('prev') },
    { label: '下一首', enabled: hasTrack, click: () => dispatchMediaCommand('next') },
    { type: 'separator' },
    {
      label: '迷你播放器',
      type: 'checkbox',
      checked: !!(miniWindow && !miniWindow.isDestroyed()),
      click: toggleMiniWindow
    },
    {
      label: '桌面灵动岛（Vex Island）',
      type: 'checkbox',
      checked: !!islandSettings.enabled,
      click: toggleIslandWindow
    }
  ];

  const updateItems = buildUpdateMenuItems();
  if (updateItems.length) {
    template.push({ type: 'separator' });
    for (const item of updateItems) template.push(item);
  }

  if (isAutoStartSupported() && app.isPackaged) {
    template.push({
      label: '开机自启',
      type: 'checkbox',
      checked: getAutoStart(),
      click: (item) => setAutoStart(!!item.checked)
    });
  }

  template.push(
    { type: 'separator' },
    {
      label: '退出 VexApp',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  );

  return template;
}

function refreshTrayMenu(force) {
  if (!tray) return;
  const visible = !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const updateStatus = updater ? updater.getStatus() : null;
  const key = JSON.stringify([
    visible,
    playbackState.hasTrack,
    playbackState.playing,
    playbackState.title,
    !!(miniWindow && !miniWindow.isDestroyed()),
    !!islandSettings.enabled,
    !!(islandWindow && !islandWindow.isDestroyed()),
    updateStatus ? [
      updateStatus.state,
      updateStatus.version,
      updateStatus.message,
      updateStatus.mode,
      updateStatus.supported
    ] : null,
    isAutoStartSupported() && app.isPackaged ? getAutoStart() : null
  ]);
  if (!force && key === trayMenuKey) return;
  trayMenuKey = key;

  try {
    tray.setContextMenu(Menu.buildFromTemplate(buildTrayTemplate()));
  } catch (err) {
    console.warn('[VexApp] 更新托盘菜单失败:', err && err.message);
  }

  const tooltip = playbackState.hasTrack
    ? truncate(`VexApp · ${playbackState.playing ? '正在播放' : '已暂停'} · ${playbackState.title || '未知歌曲'}${playbackState.artist ? ' - ' + playbackState.artist : ''}`, 110)
    : 'VexApp · 未在播放';
  if (tooltip !== trayTooltip) {
    trayTooltip = tooltip;
    try { tray.setToolTip(tooltip); } catch (_err) {}
  }
}

/* ------------------------------------------------------------------ */
/* 媒体键与播放状态                                                     */
/* ------------------------------------------------------------------ */

function registerMediaShortcuts() {
  const bindings = [
    ['MediaPlayPause', 'toggle'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev'],
    ['MediaStop', 'stop']
  ];
  registeredShortcuts = 0;
  for (const [accelerator, command] of bindings) {
    try {
      const ok = globalShortcut.register(accelerator, () => dispatchMediaCommand(command));
      if (ok) registeredShortcuts += 1;
      else console.warn(`[VexApp] 媒体键 ${accelerator} 注册失败（可能被其他程序占用）`);
    } catch (err) {
      console.warn(`[VexApp] 媒体键 ${accelerator} 不可用:`, err && err.message);
    }
  }
}

function withTimeout(promise, ms, fallback) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function dispatchMediaCommand(command, payload) {
  if (!isAllowedCommand(command)) return Promise.resolve(false);
  // 主窗口被异常销毁或者页面尚未加载时，先把命令记下来；重新加载完成后自动补发，
  // 保证隐藏到托盘、重启页面或者兜底重建时灵动岛仍能控制播放。
  if (!mainWindow || mainWindow.isDestroyed()) {
    pendingMediaCommand = { command, payload };
    createMainWindow();
    return Promise.resolve(true);
  }
  if (!pageLoaded) {
    pendingMediaCommand = { command, payload };
    return Promise.resolve(true);
  }

  let script;
  try {
    script = buildCommandScript(command, payload);
  } catch (_err) {
    return Promise.resolve(false);
  }

  const run = mainWindow.webContents.executeJavaScript(script, true).catch((err) => {
    console.warn('[VexApp] 发送媒体命令失败:', err && err.message);
    return false;
  });

  return withTimeout(run, 1500, false).then((ok) => {
    if (ok) {
      setTimeout(pollPlaybackState, 160);
      setTimeout(pollPlaybackState, 480);
    }
    return !!ok;
  });
}

function startStatePolling() {
  stopStatePolling();
  statePollTimer = setInterval(pollPlaybackState, STATE_POLL_MS);
}

function stopStatePolling() {
  if (statePollTimer) clearInterval(statePollTimer);
  statePollTimer = null;
  stateBusy = false;
}

function pollPlaybackState() {
  if (stateBusy || !mainWindow || mainWindow.isDestroyed() || !pageLoaded) return;
  stateBusy = true;
  const probe = mainWindow.webContents.executeJavaScript(buildStateProbe(), false)
    .then((raw) => normalizeState(raw))
    .catch(() => null);

  withTimeout(probe, 1200, null).then((next) => {
    stateBusy = false;
    if (!next || !next.ready) return;
    applyPlaybackState(next);
  });
}

function applyPlaybackState(next) {
  if (smokeStateFrozen) return;
  const prev = playbackState;
  playbackState = next;

  const changed = prev.hasTrack !== next.hasTrack ||
    prev.playing !== next.playing ||
    prev.title !== next.title ||
    prev.artist !== next.artist;
  if (changed) {
    refreshTrayMenu();
    updateThumbarButtons();
  }
  sendStateToFloating();

  const notice = detectIslandNotice(prev, next);
  if (notice) sendIslandEvent(notice.kind, notice.text, islandSettings.transientMs);
  if (prev.appTheme !== next.appTheme) sendIslandSettings();
}

function sendStateToFloating() {
  sendStateToMini();
  sendStateToIsland();
}

function updateThumbarButtons() {
  if (process.platform !== 'win32' || !mainWindow || mainWindow.isDestroyed()) return;
  const has = !!playbackState.hasTrack;
  const key = has ? (playbackState.playing ? 'pause' : 'play') : 'empty';
  if (key === thumbarKey) return;
  thumbarKey = key;

  function icon(name) {
    try {
      const img = nativeImage.createFromPath(path.join(__dirname, 'build', name));
      return img.isEmpty() ? img : img.resize({ width: 16, height: 16 });
    } catch (_err) {
      return nativeImage.createEmpty();
    }
  }

  const disabled = has ? {} : { flags: ['disabled'] };
  try {
    mainWindow.setThumbarButtons([
      {
        tooltip: '上一首',
        icon: icon('thumb-prev.png'),
        ...disabled,
        click: () => dispatchMediaCommand('prev')
      },
      {
        tooltip: playbackState.playing ? '暂停' : '播放',
        icon: icon(playbackState.playing ? 'thumb-pause.png' : 'thumb-play.png'),
        ...disabled,
        click: () => dispatchMediaCommand('toggle')
      },
      {
        tooltip: '下一首',
        icon: icon('thumb-next.png'),
        ...disabled,
        click: () => dispatchMediaCommand('next')
      }
    ]);
  } catch (err) {
    console.warn('[VexApp] 设置任务栏按钮失败:', err && err.message);
  }
}

/* ------------------------------------------------------------------ */
/* 迷你播放器                                                           */
/* ------------------------------------------------------------------ */

function createMiniWindow() {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.showInactive();
    return miniWindow;
  }

  const saved = stateStore.get('mini', getWorkAreas(), {
    width: 404, height: 132, minWidth: 404, minHeight: 132, maxWidth: 404, maxHeight: 132
  });

  miniReady = false;
  miniWindow = new BrowserWindow({
    x: saved.x,
    y: saved.y,
    width: 404,
    height: 132,
    minWidth: 404,
    minHeight: 132,
    maxWidth: 404,
    maxHeight: 132,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: true,
    show: false,
    icon: ICON_PATH,
    title: 'VexApp 迷你播放器',
    webPreferences: createSecureWebPreferences(path.join(__dirname, 'mini', 'preload.cjs'), {
      devTools: !app.isPackaged,
      backgroundThrottling: false
    })
  });

  try { miniWindow.setAlwaysOnTop(true, 'floating'); } catch (_err) {}

  miniWindow.once('ready-to-show', () => {
    if (!miniWindow || miniWindow.isDestroyed()) return;
    miniWindow.showInactive();
  });

  miniWindow.webContents.on('did-finish-load', () => {
    miniReady = true;
    sendStateToMini();
  });

  miniWindow.on('move', scheduleSaveMiniState);
  miniWindow.on('close', () => {
    saveMiniStateNow();
    miniReady = false;
  });
  miniWindow.on('closed', () => {
    miniReady = false;
    miniWindow = null;
    refreshTrayMenu(true);
  });

  miniWindow.loadFile(path.join(__dirname, 'mini', 'index.html')).catch((err) => {
    console.warn('[VexApp] 迷你播放器加载失败:', err && err.message);
  });

  refreshTrayMenu(true);
  return miniWindow;
}

function toggleMiniWindow() {
  if (miniWindow && !miniWindow.isDestroyed()) {
    closeMiniWindow();
  } else {
    createMiniWindow();
  }
}

function closeMiniWindow() {
  if (!miniWindow || miniWindow.isDestroyed()) return;
  saveMiniStateNow();
  miniWindow.close();
}

function sendStateToMini(stateOverride) {
  if (!miniWindow || miniWindow.isDestroyed() || !miniReady) return;
  try {
    miniWindow.webContents.send('mini:state', stateOverride || playbackState);
  } catch (_err) {}
}

function saveMiniStateNow() {
  if (miniBoundsSaveTimer) {
    clearTimeout(miniBoundsSaveTimer);
    miniBoundsSaveTimer = null;
  }
  if (miniWindow && !miniWindow.isDestroyed()) {
    const bounds = miniWindow.getBounds();
    lastMiniBounds = { ...bounds, maximized: false };
  }
  if (lastMiniBounds && stateStore) stateStore.set('mini', lastMiniBounds);
}

function scheduleSaveMiniState() {
  if (miniBoundsSaveTimer) clearTimeout(miniBoundsSaveTimer);
  miniBoundsSaveTimer = setTimeout(saveMiniStateNow, 300);
}

function registerMiniIpc() {
  ipcMain.on('mini:command', (event, message) => {
    if (!miniWindow || miniWindow.isDestroyed()) return;
    if (event.sender !== miniWindow.webContents) return;
    if (!message || typeof message !== 'object' || typeof message.name !== 'string') return;

    switch (message.name) {
      case 'requestState':
        sendStateToMini();
        break;
      case 'closeMini':
        closeMiniWindow();
        break;
      case 'showMain':
        showMainWindow();
        break;
      default:
        if (isAllowedCommand(message.name)) {
          dispatchMediaCommand(message.name, message.payload);
        }
    }
  });
}

/* ------------------------------------------------------------------ */
/* 偏好设置（持久化桌面灵动岛设置；旧版 islandVisible / lyricsVisible 自动迁移） */
/* ------------------------------------------------------------------ */

function getPrefsPath() {
  return path.join(app.getPath('userData'), 'prefs.json');
}

function loadPrefs() {
  try {
    const parsed = JSON.parse(fs.readFileSync(getPrefsPath(), 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) prefs = parsed;
  } catch (_err) {
    prefs = {};
  }
  const rawIsland = prefs && typeof prefs.island === 'object' && !Array.isArray(prefs.island) ? prefs.island : null;
  const legacyVisible = prefs && typeof prefs.islandVisible === 'boolean' ? prefs.islandVisible : undefined;
  let initial = rawIsland;
  if (!rawIsland && legacyVisible === false) initial = { enabled: false };
  islandSettings = normalizeIslandSettings(initial);
  const themeMigrated = !!(rawIsland && Number(rawIsland.themeVersion) !== islandSettings.themeVersion);
  if (prefs && ('islandVisible' in prefs || 'lyricsVisible' in prefs || themeMigrated)) {
    persistPrefs();
  }
}

function persistPrefs() {
  prefs = Object.assign({}, prefs && typeof prefs === 'object' ? prefs : {}, { island: islandSettings });
  delete prefs.islandVisible;
  delete prefs.lyricsVisible;
  try {
    const file = getPrefsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(prefs, null, 2), 'utf8');
  } catch (err) {
    console.warn('[VexApp] 保存偏好设置失败:', err && err.message);
  }
}

/* ------------------------------------------------------------------ */
/* 桌面灵动岛（Vex Island）                                              */
/* ------------------------------------------------------------------ */

function isIslandOpen() {
  return !!(islandWindow && !islandWindow.isDestroyed());
}

function computeCurrentIslandLayout() {
  try {
    return computeIslandLayout(screen.getAllDisplays(), screen.getPrimaryDisplay().id, islandSettings);
  } catch (err) {
    console.warn('[VexApp] 灵动岛屏幕定位异常，回退到主屏原点:', err && err.message);
    return { x: 0, y: 0, width: ISLAND_WINDOW.width, height: ISLAND_WINDOW.height, displayId: '', fallback: true };
  }
}

function applyIslandLayoutFallback(layout) {
  if (!layout || !layout.fallback) return layout;
  const displayId = String(layout.displayId || '');
  islandSettings = mergeIslandSettings(islandSettings, {
    screenId: displayId,
    position: { displayId, offsetX: 0, offsetY: 0 }
  });
  persistPrefs();
  return layout;
}

function getIslandTargetDisplay() {
  try {
    const displays = screen.getAllDisplays();
    const wanted = String(islandSettings.screenId || '');
    const found = wanted ? displays.find((d) => String(d.id) === wanted) : null;
    return found || screen.getPrimaryDisplay();
  } catch (_err) {
    return null;
  }
}

function getIslandSettingsSnapshot() {
  let displays = [];
  let primaryId = '';
  try {
    const primary = screen.getPrimaryDisplay();
    primaryId = String(primary.id);
    displays = screen.getAllDisplays().map((display, index) => ({
      id: String(display.id),
      label: display.label || ('显示器 ' + (index + 1)),
      primary: String(display.id) === primaryId,
      width: Math.round(display.workArea.width),
      height: Math.round(display.workArea.height),
      scaleFactor: Number(display.scaleFactor) || 1
    }));
  } catch (_err) {}
  const target = getIslandTargetDisplay();
  return {
    enabled: islandSettings.enabled,
    autoCollapse: islandSettings.autoCollapse,
    transientMs: islandSettings.transientMs,
    theme: islandSettings.theme,
    opacity: islandSettings.opacity,
    screenId: islandSettings.screenId,
    hideOnFullscreen: islandSettings.hideOnFullscreen,
    position: { ...islandSettings.position },
    resolvedTheme: resolveIslandTheme(islandSettings.theme, playbackState.appTheme),
    displays,
    targetDisplayId: target ? String(target.id) : primaryId,
    open: isIslandOpen(),
    ready: islandReady,
    interactive: islandInteractive,
    fullscreen: isMainContentFullscreen()
  };
}

function getIslandSettingsForIsland() {
  return {
    enabled: islandSettings.enabled,
    autoCollapse: islandSettings.autoCollapse,
    transientMs: islandSettings.transientMs,
    theme: islandSettings.theme,
    opacity: islandSettings.opacity,
    hideOnFullscreen: islandSettings.hideOnFullscreen,
    resolvedTheme: resolveIslandTheme(islandSettings.theme, playbackState.appTheme)
  };
}

function sendIslandSettings() {
  if (!isIslandOpen() || !islandReady) return;
  try {
    islandWindow.webContents.send('island:settings', getIslandSettingsForIsland());
  } catch (_err) {}
}

function broadcastIslandSettings() {
  if (!mainWindow || mainWindow.isDestroyed() || !pageLoaded) return;
  try {
    mainWindow.webContents.send('desktop:island-settings-changed', getIslandSettingsSnapshot());
  } catch (_err) {}
}

function sendIslandSettingsToMain() {
  broadcastIslandSettings();
}

function sendIslandEnabledStateToMain() {
  if (!mainWindow || mainWindow.isDestroyed() || !pageLoaded) return;
  try {
    mainWindow.webContents.send('desktop:island-state', !!islandSettings.enabled);
  } catch (_err) {}
}

function isMainContentFullscreen() {
  if (mainHtmlFullscreen) return true;
  return !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
}

function handleMainFullscreenChange() {
  if (!isIslandOpen()) return;
  if (islandSettings.hideOnFullscreen && isMainContentFullscreen()) {
    hideIslandWindow();
  } else if (islandSettings.enabled || islandPreviewTimer) {
    showIslandWindow();
  }
}

function bindIslandDisplayListeners() {
  if (islandDisplayListenersBound) return;
  islandDisplayListenersBound = true;
  const handleDisplayChange = () => {
    try {
      const layout = applyIslandLayoutFallback(computeCurrentIslandLayout());
      if (isIslandOpen()) positionIslandWindow();
      void layout;
      sendIslandSettings();
      broadcastIslandSettings();
      refreshTrayMenu();
    } catch (err) {
      console.warn('[VexApp] 处理显示器变化失败:', err && err.message);
    }
  };
  try {
    screen.on('display-added', handleDisplayChange);
    screen.on('display-removed', handleDisplayChange);
    screen.on('display-metrics-changed', handleDisplayChange);
  } catch (err) {
    console.warn('[VexApp] 监听显示器变化失败:', err && err.message);
  }
}

function positionIslandWindow() {
  if (!isIslandOpen()) return null;
  const layout = applyIslandLayoutFallback(computeCurrentIslandLayout());
  try {
    const current = islandWindow.getBounds();
    const next = {
      x: Math.round(layout.x),
      y: Math.round(layout.y),
      width: ISLAND_WINDOW.width,
      height: ISLAND_WINDOW.height
    };
    if (current.x !== next.x || current.y !== next.y || current.width !== next.width || current.height !== next.height) {
      islandWindow.setBounds(next, false);
    }
  } catch (err) {
    console.warn('[VexApp] 灵动岛窗口定位失败:', err && err.message);
  }
  return layout;
}

function saveIslandPositionNow() {
  if (islandPositionSaveTimer) {
    clearTimeout(islandPositionSaveTimer);
    islandPositionSaveTimer = null;
  }
  if (!isIslandOpen()) return;
  try {
    const bounds = islandWindow.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const rel = relativeIslandPosition(bounds, display);
    const displayId = String(display.id);
    const old = islandSettings.position || {};
    const screenChanged = String(islandSettings.screenId) !== displayId;
    if (!screenChanged && old.displayId === rel.displayId && old.offsetX === rel.offsetX && old.offsetY === rel.offsetY) return;
    islandSettings = mergeIslandSettings(islandSettings, { screenId: displayId, position: rel });
    persistPrefs();
    if (screenChanged) {
      sendIslandSettings();
      broadcastIslandSettings();
      refreshTrayMenu(true);
    }
  } catch (err) {
    console.warn('[VexApp] 保存灵动岛位置失败:', err && err.message);
  }
}

function scheduleSaveIslandPosition() {
  if (islandPositionSaveTimer) clearTimeout(islandPositionSaveTimer);
  islandPositionSaveTimer = setTimeout(saveIslandPositionNow, 350);
}

function showIslandWindow(force) {
  if (!isIslandOpen()) return;
  if (!force && islandSettings.hideOnFullscreen && isMainContentFullscreen()) return;
  try {
    islandWindow.setAlwaysOnTop(true, 'screen-saver');
    if (!islandWindow.isVisible()) {
      islandWindow.showInactive();
      islandInteractive = false;
      try { islandWindow.setIgnoreMouseEvents(true, { forward: true }); } catch (_err) {}
    }
  } catch (err) {
    console.warn('[VexApp] 显示灵动岛失败:', err && err.message);
  }
}

function hideIslandWindow() {
  if (!isIslandOpen()) return;
  try {
    islandWindow.hide();
  } catch (err) {
    console.warn('[VexApp] 隐藏灵动岛失败:', err && err.message);
  }
  islandInteractive = false;
  if (islandReady) {
    islandEventSeq += 1;
    try {
      islandWindow.webContents.send('island:event', { id: islandEventSeq, kind: 'collapse', text: '', duration: 0 });
    } catch (_err) {}
  }
}

function clearIslandPreviewTimer() {
  if (islandPreviewTimer) {
    clearTimeout(islandPreviewTimer);
    islandPreviewTimer = null;
  }
  islandPreviewPending = null;
}

function createIslandWindow(options) {
  const opts = options && typeof options === 'object' ? options : {};
  if (isIslandOpen()) {
    showIslandWindow(true);
    return islandWindow;
  }

  let layout = applyIslandLayoutFallback(computeCurrentIslandLayout());
  islandReady = false;
  islandInteractive = false;

  try {
    islandWindow = new BrowserWindow({
      x: Math.round(layout.x),
      y: Math.round(layout.y),
      width: ISLAND_WINDOW.width,
      height: ISLAND_WINDOW.height,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      movable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: false,
      focusable: false,
      show: false,
      icon: ICON_PATH,
      title: 'VexApp 灵动岛 · Vex Island',
      webPreferences: createSecureWebPreferences(path.join(__dirname, 'island', 'preload.cjs'), {
        devTools: !app.isPackaged,
        backgroundThrottling: false
      })
    });
  } catch (err) {
    console.warn('[VexApp] 创建灵动岛窗口失败:', (err && err.stack) || err);
    islandWindow = null;
    if (!opts.preview) {
      islandSettings = mergeIslandSettings(islandSettings, { enabled: false });
      persistPrefs();
      broadcastIslandSettings();
      sendIslandEnabledStateToMain();
    }
    refreshTrayMenu(true);
    return null;
  }

  try { islandWindow.setAlwaysOnTop(true, 'screen-saver'); } catch (_err) {}
  try { islandWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (_err) {}
  try { islandWindow.setIgnoreMouseEvents(true, { forward: true }); } catch (err) {
    console.warn('[VexApp] 初始化灵动岛鼠标穿透失败:', err && err.message);
  }

  islandWindow.once('ready-to-show', () => {
    if (!isIslandOpen()) return;
    if (opts.preview || islandSettings.enabled) showIslandWindow(!!opts.preview);
  });

  islandWindow.webContents.on('did-finish-load', () => {
    if (!isIslandOpen()) return;
    islandReady = true;
    islandInteractive = false;
    try { islandWindow.setIgnoreMouseEvents(true, { forward: true }); } catch (_err) {}
    sendIslandSettings();
    sendStateToIsland();
    sendIslandEnabledStateToMain();
    if (islandPreviewPending) {
      const pending = islandPreviewPending;
      islandPreviewPending = null;
      sendIslandEvent(pending.kind, pending.text, pending.duration);
    }
    refreshTrayMenu(true);
  });

  islandWindow.webContents.on('render-process-gone', (_event, details) => {
    islandReady = false;
    console.warn('[VexApp] 灵动岛页面进程退出:', details && details.reason);
  });

  islandWindow.on('move', scheduleSaveIslandPosition);
  islandWindow.on('unresponsive', () => {
    console.warn('[VexApp] 灵动岛窗口无响应');
  });
  islandWindow.on('closed', () => {
    islandReady = false;
    islandInteractive = false;
    islandWindow = null;
    if (islandPositionSaveTimer) {
      clearTimeout(islandPositionSaveTimer);
      islandPositionSaveTimer = null;
    }
    sendIslandEnabledStateToMain();
    refreshTrayMenu(true);
  });

  islandWindow.loadFile(path.join(__dirname, 'island', 'index.html')).catch((err) => {
    console.warn('[VexApp] 灵动岛页面加载失败:', err && err.message);
    if (!opts.preview) {
      islandSettings = mergeIslandSettings(islandSettings, { enabled: false });
      persistPrefs();
      broadcastIslandSettings();
      sendIslandEnabledStateToMain();
    }
    if (islandWindow && !islandWindow.isDestroyed()) {
      try { islandWindow.close(); } catch (_err) {}
    }
  });

  refreshTrayMenu(true);
  return islandWindow;
}

function closeIslandWindow() {
  if (!isIslandOpen()) return;
  saveIslandPositionNow();
  try {
    islandWindow.close();
  } catch (err) {
    console.warn('[VexApp] 关闭灵动岛失败:', err && err.message);
  }
}

function setIslandEnabled(enabled) {
  const next = !!enabled;
  const changed = next !== islandSettings.enabled;
  if (changed) {
    islandSettings = mergeIslandSettings(islandSettings, { enabled: next });
    persistPrefs();
  }
  if (next) {
    clearIslandPreviewTimer();
    if (!isIslandOpen()) createIslandWindow();
    else showIslandWindow();
  } else {
    clearIslandPreviewTimer();
    closeIslandWindow();
  }
  sendIslandSettings();
  broadcastIslandSettings();
  sendIslandEnabledStateToMain();
  refreshTrayMenu(true);
}

function toggleIslandWindow() {
  setIslandEnabled(!islandSettings.enabled);
}

function previewIsland() {
  clearIslandPreviewTimer();
  if (!isIslandOpen()) {
    const win = createIslandWindow({ preview: !islandSettings.enabled });
    if (!win) return false;
  } else {
    showIslandWindow(true);
  }
  const event = { kind: 'preview', text: 'Vex Island 预览', duration: 2400 };
  if (islandReady) sendIslandEvent(event.kind, event.text, event.duration);
  else islandPreviewPending = event;
  if (!islandSettings.enabled) {
    islandPreviewTimer = setTimeout(() => {
      islandPreviewTimer = null;
      if (!islandSettings.enabled) closeIslandWindow();
    }, 3100);
  }
  return true;
}

function sanitizeIslandUiPatch(patch) {
  const clean = {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return clean;
  if (typeof patch.enabled === 'boolean') clean.enabled = patch.enabled;
  if (typeof patch.autoCollapse === 'boolean') clean.autoCollapse = patch.autoCollapse;
  if (patch.transientMs !== undefined) clean.transientMs = Number(patch.transientMs);
  if (patch.theme !== undefined) clean.theme = typeof patch.theme === 'string' ? patch.theme : '';
  if (patch.opacity !== undefined) clean.opacity = Number(patch.opacity);
  if (typeof patch.screenId === 'string') clean.screenId = patch.screenId.slice(0, 64);
  if (typeof patch.hideOnFullscreen === 'boolean') clean.hideOnFullscreen = patch.hideOnFullscreen;
  return clean;
}

function updateIslandSettingsFromUi(patch) {
  const clean = sanitizeIslandUiPatch(patch);
  const prev = islandSettings;
  const next = mergeIslandSettings(prev, clean);
  const enabledChanged = next.enabled !== prev.enabled;
  const screenChanged = next.screenId !== prev.screenId;
  if (!next.enabled) clearIslandPreviewTimer();
  islandSettings = next;
  persistPrefs();

  if (enabledChanged) {
    if (islandSettings.enabled) {
      clearIslandPreviewTimer();
      if (!isIslandOpen()) createIslandWindow();
      else showIslandWindow();
    } else {
      clearIslandPreviewTimer();
      closeIslandWindow();
    }
  } else if (islandSettings.enabled && !isIslandOpen()) {
    createIslandWindow();
  }
  if (screenChanged) positionIslandWindow();
  if (isIslandOpen()) {
    if (islandSettings.hideOnFullscreen && isMainContentFullscreen() && !islandPreviewTimer) hideIslandWindow();
    else showIslandWindow();
  }
  sendIslandSettings();
  broadcastIslandSettings();
  sendIslandEnabledStateToMain();
  refreshTrayMenu(true);
  return getIslandSettingsSnapshot();
}

function resetIslandPosition() {
  const layout = computeCurrentIslandLayout();
  const displayId = layout.displayId || (getIslandTargetDisplay() ? String(getIslandTargetDisplay().id) : '');
  islandSettings = mergeIslandSettings(islandSettings, {
    screenId: displayId,
    position: { displayId, offsetX: 0, offsetY: 0 }
  });
  persistPrefs();
  positionIslandWindow();
  sendIslandSettings();
  broadcastIslandSettings();
  refreshTrayMenu(true);
  return getIslandSettingsSnapshot();
}

function sendStateToIsland(stateOverride) {
  if (!isIslandOpen() || !islandReady) return;
  const source = stateOverride || playbackState;
  try {
    islandWindow.webContents.send('island:state', Object.assign({}, source, {
      resolvedTheme: resolveIslandTheme(islandSettings.theme, source && source.appTheme)
    }));
  } catch (_err) {}
}

function sendIslandEvent(kind, text, duration) {
  if (!isIslandOpen() || !islandReady) return false;
  islandEventSeq += 1;
  const ms = Math.min(2500, Math.max(1500, Number(duration) || islandSettings.transientMs || 2000));
  try {
    islandWindow.webContents.send('island:event', {
      id: islandEventSeq,
      kind: String(kind || 'info').slice(0, 24),
      text: String(text || '').slice(0, 120),
      duration: ms
    });
    return true;
  } catch (_err) {
    return false;
  }
}

function registerIslandIpc() {
  ipcMain.on('island:command', (event, message) => {
    if (!isIslandOpen() || event.sender !== islandWindow.webContents) return;
    if (!message || typeof message !== 'object' || typeof message.name !== 'string') return;

    // v0.1.4：灵动岛改为纯展示，只接受状态/设置请求，不再接受播放控制或打开主窗口命令。
    switch (message.name) {
      case 'requestState':
        sendStateToIsland();
        break;
      case 'requestSettings':
        sendIslandSettings();
        break;
      default:
        break;
    }
  });

  ipcMain.on('island:set-interactive', (event, interactive) => {
    if (!isIslandOpen() || event.sender !== islandWindow.webContents) return;
    const next = !!interactive;
    if (next === islandInteractive) return;
    islandInteractive = next;
    try {
      if (next) islandWindow.setIgnoreMouseEvents(false);
      else islandWindow.setIgnoreMouseEvents(true, { forward: true });
    } catch (err) {
      console.warn('[VexApp] 切换灵动岛鼠标穿透失败:', err && err.message);
    }
  });
}

function registerDesktopBridgeIpc() {
  const isMainSender = (event) => !!(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);

  ipcMain.on('desktop:toggle-island', (event) => {
    if (!isMainSender(event)) return;
    toggleIslandWindow();
  });

  ipcMain.handle('desktop:get-island-settings', (event) => {
    if (!isMainSender(event)) return null;
    return getIslandSettingsSnapshot();
  });

  ipcMain.handle('desktop:update-island-settings', (event, patch) => {
    if (!isMainSender(event)) return null;
    return updateIslandSettingsFromUi(patch);
  });

  ipcMain.handle('desktop:preview-island', (event) => {
    if (!isMainSender(event)) return false;
    return previewIsland();
  });

  ipcMain.handle('desktop:reset-island-position', (event) => {
    if (!isMainSender(event)) return null;
    return resetIslandPosition();
  });

  // 渲染层只读更新状态；检查、重启安装、手动下载都只在主进程托盘里触发
  ipcMain.handle('desktop:get-update-status', (event) => {
    if (!isMainSender(event)) return null;
    return getUpdateSnapshot();
  });

  // 主进程代取在线歌词：绕开渲染层 CORS，官方接口失败再回退备用接口
  ipcMain.handle('desktop:get-lyric', async (event, id) => {
    if (!isMainSender(event)) return null;
    try {
      if (!lyricFetcher) lyricFetcher = createLyricFetcher();
      return await lyricFetcher.fetchLyric(id);
    } catch (err) {
      console.warn('[lyric] fetch failed:', err && err.message ? err.message : err);
      return { ok: false, error: 'network' };
    }
  });
}

/* ------------------------------------------------------------------ */
/* 开机自启                                                             */
/* ------------------------------------------------------------------ */

function isAutoStartSupported() {
  return process.platform === 'win32' || process.platform === 'darwin';
}

function getLaunchExe() {
  // electron-builder 便携版会把程序解压到临时目录运行，自启要指向用户双击的那个 exe
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function getAutoStart() {
  if (!isAutoStartSupported()) return false;
  try {
    if (process.platform === 'win32') {
      return !!app.getLoginItemSettings({ path: getLaunchExe(), args: ['--hidden'] }).openAtLogin;
    }
    return !!app.getLoginItemSettings().openAtLogin;
  } catch (_err) {
    return false;
  }
}

function setAutoStart(enabled) {
  if (!isAutoStartSupported()) return;
  try {
    if (process.platform === 'win32') {
      app.setLoginItemSettings({
        openAtLogin: !!enabled,
        path: getLaunchExe(),
        args: enabled ? ['--hidden'] : []
      });
    } else {
      app.setLoginItemSettings({
        openAtLogin: !!enabled,
        openAsHidden: !!enabled,
        args: enabled ? ['--hidden'] : []
      });
    }
  } catch (err) {
    console.warn('[VexApp] 设置开机自启失败:', err && err.message);
  }
  refreshTrayMenu(true);
}

/* ------------------------------------------------------------------ */
/* 清理与更新                                                           */
/* ------------------------------------------------------------------ */

function installUpdate() {
  if (!updater) return;
  if (updater.getStatus().state !== 'downloaded') return;
  isQuitting = true;
  let ok = false;
  try {
    ok = !!updater.quitAndInstall();
  } catch (err) {
    console.warn('[VexApp] 重启安装更新失败:', err && err.message);
  }
  if (!ok) isQuitting = false;
}

function cleanupBeforeQuit() {
  stopStatePolling();
  if (mainBoundsSaveTimer) {
    clearTimeout(mainBoundsSaveTimer);
    mainBoundsSaveTimer = null;
  }
  if (miniBoundsSaveTimer) {
    clearTimeout(miniBoundsSaveTimer);
    miniBoundsSaveTimer = null;
  }
  if (islandPositionSaveTimer) {
    clearTimeout(islandPositionSaveTimer);
    islandPositionSaveTimer = null;
  }
  if (islandPreviewTimer) {
    clearTimeout(islandPreviewTimer);
    islandPreviewTimer = null;
  }
  if (mainRendererRecoveryTimer) {
    clearTimeout(mainRendererRecoveryTimer);
    mainRendererRecoveryTimer = null;
  }
  try { saveMainStateNow(); } catch (_err) {}
  try { saveMiniStateNow(); } catch (_err) {}
  try { saveIslandPositionNow(); } catch (_err) {}
  if (updater) {
    try { updater.dispose(); } catch (_err) {}
    updater = null;
  }
  try { globalShortcut.unregisterAll(); } catch (_err) {}
}

/* ------------------------------------------------------------------ */
/* 开发自检（仅未打包时通过 --smoke-test 启用）                          */
/* ------------------------------------------------------------------ */

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runSmokeTest() {
  try {
    await sleep(1800);
    // 跳过开场玻璃动画，直接进入主界面，避免无头环境 WebGL 兜底遮罩出现在截图里
    for (let i = 0; i < 8; i += 1) {
      const skipped = await mainWindow.webContents.executeJavaScript(
        '(function () { var b = document.getElementById("vxkiErrSkip") || document.getElementById("vxkiSkip"); if (b && b.offsetParent !== null) { b.click(); return true; } return false; })()',
        false
      ).catch(() => false);
      if (skipped) break;
      await sleep(250);
    }
    await sleep(1400);
    const desktop = await mainWindow.webContents.executeJavaScript(
      '!!(window.vexDesktop && window.vexDesktop.isDesktop && window.vexDesktop.app === "VexApp" && typeof window.vexDesktop.toggleIsland === "function" && typeof window.vexDesktop.onIslandState === "function" && typeof window.vexDesktop.getIslandSettings === "function" && typeof window.vexDesktop.updateIslandSettings === "function" && typeof window.vexDesktop.previewIsland === "function" && typeof window.vexDesktop.resetIslandPosition === "function" && typeof window.vexDesktop.onIslandSettingsChanged === "function" && typeof window.vexDesktop.getUpdateStatus === "function" && typeof window.vexDesktop.onUpdateStatus === "function" && typeof window.vexDesktop.toggleLyrics === "undefined" && typeof window.require === "undefined")',
      false
    ).catch(() => false);
    const settingsUiOk = await mainWindow.webContents.executeJavaScript(
      '!!(document.getElementById("vex-island-settings-btn") && document.getElementById("vex-desktop-settings"))',
      false
    ).catch(() => false);
    const probe = normalizeState(await withTimeout(
      mainWindow.webContents.executeJavaScript(buildStateProbe(), false).catch(() => null),
      1500,
      null
    ));
    const updateSnapshot = await mainWindow.webContents.executeJavaScript(
      'window.vexDesktop.getUpdateStatus().then(function (s) { return { runtime: s && s.runtime, update: s && s.update }; })',
      false
    ).catch(() => null);
    const noticeOk = await mainWindow.webContents.executeJavaScript(
      '!!document.getElementById("vex-desktop-update-notice")',
      false
    ).catch(() => false);
    const updateOk = !!(updateSnapshot && updateSnapshot.runtime && updateSnapshot.runtime.mode === 'dev' && updateSnapshot.update && updateSnapshot.update.state === 'idle' && updateSnapshot.update.supported === false);

    toggleMiniWindow();
    if (!isIslandOpen()) createIslandWindow();
    else showIslandWindow();
    await sleep(700);
    for (let i = 0; i < 40 && !(islandReady && miniWindow && miniWindow.webContents); i += 1) await sleep(100);

    const miniAlive = !!(miniWindow && !miniWindow.isDestroyed());
    const islandAlive = isIslandOpen();
    const islandApiOk = islandAlive && islandReady ? await islandWindow.webContents.executeJavaScript(
      '!!(window.vexIsland && typeof window.vexIsland.onState === "function" && typeof window.vexIsland.onSettings === "function" && typeof window.vexIsland.onEvent === "function" && typeof window.vexIsland.setInteractive === "function" && typeof window.vexIsland.requestState === "function" && typeof window.vexIsland.requestSettings === "function" && typeof window.vexIsland.command === "undefined" && typeof window.vexIsland.showMain === "undefined" && typeof window.require === "undefined")',
      false
    ).catch(() => false) : false;
    const islandSettingsOk = await mainWindow.webContents.executeJavaScript(
      'Promise.resolve(window.vexDesktop.getIslandSettings()).then(function (s) { return !!(s && Array.isArray(s.displays) && typeof s.enabled === "boolean" && typeof s.opacity === "number" && typeof s.autoCollapse === "boolean"); })',
      false
    ).catch(() => false);

    // 鼠标穿透/悬停展开验证：用合成 mousemove 走真实渲染层命中逻辑与 preload IPC。
    let hoverMode = '';
    let hoverInteractive = false;
    let leaveMode = '';
    let leaveInteractive = true;
    if (islandAlive && islandReady) {
      await islandWindow.webContents.executeJavaScript(
        'window.dispatchEvent(new MouseEvent("mousemove", { clientX: 280, clientY: 30, bubbles: true })); true;',
        false
      ).catch(() => false);
      await sleep(320);
      hoverMode = await islandWindow.webContents.executeJavaScript('document.getElementById("stage").dataset.mode', false).catch(() => '');
      hoverInteractive = !!islandInteractive;
      await islandWindow.webContents.executeJavaScript(
        'window.dispatchEvent(new MouseEvent("mousemove", { clientX: 4, clientY: 184, bubbles: true })); true;',
        false
      ).catch(() => false);
      await sleep(650);
      leaveMode = await islandWindow.webContents.executeJavaScript('document.getElementById("stage").dataset.mode', false).catch(() => '');
      leaveInteractive = !!islandInteractive;
    }
    const interactionOk = !!(hoverMode === 'expanded' && hoverInteractive && leaveMode === 'collapsed' && !leaveInteractive);
    await sleep(520);
    const islandStyle = islandAlive && islandReady ? await islandWindow.webContents.executeJavaScript(
      '(function () { var stage = document.getElementById("stage"); var cap = document.getElementById("capsule"); var r = cap.getBoundingClientRect(); var cs = getComputedStyle(cap); return { theme: stage.dataset.theme, entranceCount: Number(stage.dataset.entranceCount) || 0, width: Math.round(r.width), height: Math.round(r.height), eqBars: document.querySelectorAll("#eq i").length, functionalControls: document.querySelectorAll("#capsule button, #capsule input, #capsule [role=button]").length, progressFill: !!document.getElementById("progressFill"), transition: cs.transitionProperty }; })()',
      false
    ).catch(() => null) : null;
    const styleOk = !!(islandStyle && islandStyle.theme === 'dynamic' && islandStyle.entranceCount >= 1 && Math.abs(islandStyle.width - 292) <= 1 && Math.abs(islandStyle.height - 42) <= 1 && islandStyle.eqBars === 4 && islandStyle.functionalControls === 0 && islandStyle.progressFill && /width/.test(islandStyle.transition) && /height/.test(islandStyle.transition));

    const shotDir = process.env.VEXAPP_SMOKE_SHOT_DIR;
    const shotModes = {};
    if (shotDir && miniAlive && islandAlive && islandReady) {
      try {
        const demoCover = await mainWindow.webContents.executeJavaScript(
          '(function () { var im = document.querySelector(".slot .cover img"); return im ? (im.getAttribute("src") || im.src || "") : ""; })()',
          false
        ).catch(() => '');
        const demoState = normalizeState({
          ready: true,
          hasTrack: true,
          trackId: 'smoke-demo-qingtian',
          title: '晴天',
          artist: '周杰伦',
          cover: demoCover || '',
          playing: true,
          currentTime: 154,
          duration: 269,
          volume: 68,
          favorite: true,
          appTheme: 'paper',
          lyric: {
            has: true,
            prev: '故事的小黄花 从出生那年就飘着',
            text: '刮风这天 我试过握着你手',
            next: '但偏偏 雨渐渐 大到我看你不见',
            lineStart: 151,
            lineEnd: 158,
            index: 3,
            count: 9
          }
        });
        fs.mkdirSync(shotDir, { recursive: true });
        smokeStateFrozen = true;
        stopStatePolling();
        playbackState = demoState;

        const settleIsland = async () => {
          try { islandWindow.webContents.invalidate(); } catch (_err) {}
          await islandWindow.webContents.executeJavaScript(
            'new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { resolve(true); }); }); })',
            false
          ).catch(() => false);
          await sleep(160);
        };
        const islandMode = () => islandWindow.webContents.executeJavaScript(
          'document.getElementById("stage").dataset.mode',
          false
        ).catch(() => '');

        // 无头 Xvfb 下 CSS 过渡帧不稳定，截图时临时关闭过渡，保证捕获最终布局；不影响真实运行。
        await islandWindow.webContents.executeJavaScript(
          '(function () { if (document.getElementById("__smoke_no_anim")) return true; var st = document.createElement("style"); st.id = "__smoke_no_anim"; st.textContent = "*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important;}"; document.head.appendChild(st); return true; })()',
          false
        ).catch(() => false);
        await settleIsland();

        await sleep(200);
        sendStateToMini(demoState);
        sendStateToIsland(demoState);
        await sleep(500);
        await settleIsland();
        fs.writeFileSync(path.join(shotDir, 'mini-player.png'), (await miniWindow.webContents.capturePage()).toPNG());
        fs.writeFileSync(path.join(shotDir, 'island.png'), (await islandWindow.webContents.capturePage()).toPNG());
        fs.writeFileSync(path.join(shotDir, 'main.png'), (await mainWindow.webContents.capturePage()).toPNG());

        await islandWindow.webContents.executeJavaScript(
          'window.dispatchEvent(new MouseEvent("mousemove", { clientX: 280, clientY: 30, bubbles: true })); true;',
          false
        ).catch(() => false);
        await sleep(260);
        await settleIsland();
        shotModes.expanded = await islandMode();
        fs.writeFileSync(path.join(shotDir, 'island-expanded.png'), (await islandWindow.webContents.capturePage()).toPNG());

        sendIslandEvent('favorite', '已收藏 · 晴天', 2200);
        await sleep(260);
        await settleIsland();
        shotModes.notice = await islandMode();
        fs.writeFileSync(path.join(shotDir, 'island-notice.png'), (await islandWindow.webContents.capturePage()).toPNG());

        sendIslandEvent('collapse', '', 0);
        await sleep(220);
        updateIslandSettingsFromUi({ theme: 'paper' });
        await sleep(260);
        sendStateToIsland(demoState);
        await islandWindow.webContents.executeJavaScript(
          'window.dispatchEvent(new MouseEvent("mousemove", { clientX: 280, clientY: 30, bubbles: true })); true;',
          false
        ).catch(() => false);
        await sleep(260);
        await settleIsland();
        shotModes.paper = await islandMode();
        fs.writeFileSync(path.join(shotDir, 'island-paper.png'), (await islandWindow.webContents.capturePage()).toPNG());

        updateIslandSettingsFromUi({ theme: 'dynamic' });
        sendIslandEvent('collapse', '', 0);
        await sleep(220);
        await islandWindow.webContents.executeJavaScript(
          'window.dispatchEvent(new MouseEvent("mousemove", { clientX: 4, clientY: 184, bubbles: true })); true;',
          false
        ).catch(() => false);
        await sleep(300);

        await mainWindow.webContents.executeJavaScript(
          'var b = document.getElementById("vex-island-settings-btn"); if (b) b.click(); true;',
          false
        ).catch(() => false);
        await sleep(520);
        fs.writeFileSync(path.join(shotDir, 'desktop-settings.png'), (await mainWindow.webContents.capturePage()).toPNG());
        await mainWindow.webContents.executeJavaScript(
          'var m = document.getElementById("vex-desktop-settings"); if (m) m.hidden = true; var b = document.getElementById("vex-island-settings-btn"); if (b) b.classList.remove("on"); true;',
          false
        ).catch(() => false);
      } catch (err) {
        console.warn('[VexApp] 截图失败:', err && err.message);
      }
    }

    const ok = !!(desktop && settingsUiOk && probe.ready && miniAlive && islandAlive && islandApiOk && islandSettingsOk && interactionOk && styleOk && updateOk && noticeOk && mainWindow && !mainWindow.isDestroyed());
    console.log('VEXAPP_SMOKE ' + JSON.stringify({
      ok,
      desktop,
      settingsUi: settingsUiOk,
      probe,
      mini: miniAlive,
      island: islandAlive,
      islandApi: islandApiOk,
      islandSettings: islandSettingsOk,
      interaction: { ok: interactionOk, hoverMode, hoverInteractive, leaveMode, leaveInteractive },
      style: { ok: styleOk, ...(islandStyle || {}) },
      shotModes,
      update: updateSnapshot,
      updateOk,
      notice: noticeOk,
      tray: !!tray,
      shortcuts: registeredShortcuts,
      windowVisible: !!(mainWindow && mainWindow.isVisible())
    }));
    if (!ok) process.exitCode = 1;
  } catch (err) {
    console.error('VEXAPP_SMOKE_FAIL', (err && err.stack) || err);
    process.exitCode = 1;
  } finally {
    isQuitting = true;
    app.quit();
  }
}
