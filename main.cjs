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
const {
  openExternalIfAllowed, isSameDocumentUrl, createSecureWebPreferences
} = require('./lib/security.cjs');
const { buildUpdateNoticeScript } = require('./lib/update-notice.cjs');

const APP_NAME = 'VexApp';
const APP_TITLE = 'VexApp · Vex 音乐';
const IS_SMOKE = process.argv.includes('--smoke-test') && !app.isPackaged;
const RUNTIME_INFO = Object.freeze(getRuntimeInfo({ app }));
const ICON_PATH = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const TRAY_ICON_PATH = path.join(__dirname, 'build', 'tray.png');
const STATE_POLL_MS = 500;
const ISLAND_COLLAPSED = Object.freeze({ width: 376, height: 58 });
const ISLAND_EXPANDED = Object.freeze({ width: 476, height: 132 });
const LYRICS_SIZE = Object.freeze({ width: 860, height: 236 });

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
let islandExpanded = false;
let islandBase = null;
let islandAnimTimer = null;
let islandBoundsSaveTimer = null;
let lyricsWindow = null;
let lyricsReady = false;
let lyricsLocked = false;
let lyricsBoundsSaveTimer = null;
let tray = null;
let stateStore = null;
let updater = null;
let isQuitting = false;
let pageLoaded = false;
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
  registerLyricsIpc();
  registerDesktopBridgeIpc();

  updater = createUpdater({
    app,
    onStatus: handleUpdateStatus
  });

  createMainWindow();
  createTray();
  registerMediaShortcuts();

  // 音乐灵动岛默认开启；桌面歌词默认关闭，但会记住上次是否开着
  if (prefs.islandVisible !== false) createIslandWindow();
  if (prefs.lyricsVisible === true) createLyricsWindow();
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
    mainWindow = null;
    refreshTrayMenu(true);
  });

  mainWindow.webContents.on('did-finish-load', () => {
    pageLoaded = true;
    startStatePolling();
    refreshTrayMenu(true);
    pollPlaybackState();
    sendLyricsOpenStateToMain();
    sendUpdateStatusToRenderer();
    installUpdateNotice();
    if (IS_SMOKE) runSmokeTest();
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    pageLoaded = false;
    console.warn('[VexApp] 页面进程退出:', details && details.reason);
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
      label: '音乐灵动岛',
      type: 'checkbox',
      checked: !!(islandWindow && !islandWindow.isDestroyed()),
      click: toggleIslandWindow
    },
    {
      label: '桌面歌词',
      type: 'checkbox',
      checked: isLyricsOpen(),
      click: toggleLyricsWindow
    }
  ];

  if (isLyricsOpen()) {
    template.push({
      label: '锁定桌面歌词（鼠标穿透）',
      type: 'checkbox',
      checked: lyricsLocked,
      click: (item) => setLyricsLocked(!!item.checked)
    });
  }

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
    !!(islandWindow && !islandWindow.isDestroyed()),
    isLyricsOpen(),
    isLyricsOpen() ? lyricsLocked : null,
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
  if (!mainWindow || mainWindow.isDestroyed() || !pageLoaded) return Promise.resolve(false);
  if (!isAllowedCommand(command)) return Promise.resolve(false);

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
    if (ok) setTimeout(pollPlaybackState, 180);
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
}

function sendStateToFloating() {
  sendStateToMini();
  sendStateToIsland();
  sendStateToLyrics();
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
/* 偏好设置（灵动岛 / 桌面歌词开关记忆）                                  */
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
}

function savePrefs() {
  try {
    const file = getPrefsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(prefs, null, 2), 'utf8');
  } catch (err) {
    console.warn('[VexApp] 保存偏好设置失败:', err && err.message);
  }
}

/* ------------------------------------------------------------------ */
/* 音乐灵动岛                                                           */
/* ------------------------------------------------------------------ */

function isIslandOpen() {
  return !!(islandWindow && !islandWindow.isDestroyed());
}

function clampIslandBase(base) {
  const b = { x: Math.round(Number(base && base.x) || 0), y: Math.round(Number(base && base.y) || 0) };
  const wa = screen.getDisplayMatching({
    x: b.x, y: b.y, width: ISLAND_COLLAPSED.width, height: ISLAND_COLLAPSED.height
  }).workArea;
  const maxX = Math.max(wa.x, wa.x + wa.width - ISLAND_COLLAPSED.width);
  const maxY = Math.max(wa.y, wa.y + wa.height - ISLAND_COLLAPSED.height);
  return {
    x: Math.min(Math.max(b.x, wa.x), maxX),
    y: Math.min(Math.max(b.y, wa.y), maxY)
  };
}

function getIslandBounds(expanded, base) {
  const b = clampIslandBase(base || islandBase || { x: 0, y: 0 });
  const width = expanded ? ISLAND_EXPANDED.width : ISLAND_COLLAPSED.width;
  const height = expanded ? ISLAND_EXPANDED.height : ISLAND_COLLAPSED.height;
  const wa = screen.getDisplayMatching({
    x: b.x, y: b.y, width: ISLAND_COLLAPSED.width, height: ISLAND_COLLAPSED.height
  }).workArea;
  const centerX = b.x + ISLAND_COLLAPSED.width / 2;
  let x = Math.round(centerX - width / 2);
  let y = b.y;
  x = Math.min(Math.max(x, wa.x), Math.max(wa.x, wa.x + wa.width - width));
  y = Math.min(Math.max(y, wa.y), Math.max(wa.y, wa.y + wa.height - height));
  return { x, y, width, height };
}

function createIslandWindow() {
  if (isIslandOpen()) {
    islandWindow.showInactive();
    return islandWindow;
  }

  const opts = {
    width: ISLAND_COLLAPSED.width,
    height: ISLAND_COLLAPSED.height,
    minWidth: ISLAND_COLLAPSED.width,
    minHeight: ISLAND_COLLAPSED.height,
    maxWidth: ISLAND_COLLAPSED.width,
    maxHeight: ISLAND_COLLAPSED.height
  };
  const saved = stateStore.get('island', getWorkAreas(), opts);
  const hasSaved = typeof stateStore.has === 'function' && stateStore.has('island');
  const wa = screen.getPrimaryDisplay().workArea;
  islandBase = clampIslandBase({
    x: hasSaved ? saved.x : Math.round(wa.x + (wa.width - ISLAND_COLLAPSED.width) / 2),
    y: hasSaved ? saved.y : wa.y + 10
  });
  islandExpanded = false;
  islandReady = false;

  islandWindow = new BrowserWindow({
    x: islandBase.x,
    y: islandBase.y,
    width: ISLAND_COLLAPSED.width,
    height: ISLAND_COLLAPSED.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    icon: ICON_PATH,
    title: 'VexApp 音乐灵动岛',
    webPreferences: createSecureWebPreferences(path.join(__dirname, 'island', 'preload.cjs'), {
      devTools: !app.isPackaged,
      backgroundThrottling: false
    })
  });

  try { islandWindow.setAlwaysOnTop(true, 'floating'); } catch (_err) {}

  islandWindow.once('ready-to-show', () => {
    if (!islandWindow || islandWindow.isDestroyed()) return;
    islandWindow.showInactive();
  });

  islandWindow.webContents.on('did-finish-load', () => {
    islandReady = true;
    sendStateToIsland();
  });

  islandWindow.on('move', scheduleSaveIslandState);
  islandWindow.on('closed', () => {
    islandReady = false;
    islandExpanded = false;
    islandWindow = null;
    refreshTrayMenu(true);
  });

  islandWindow.loadFile(path.join(__dirname, 'island', 'index.html')).catch((err) => {
    console.warn('[VexApp] 音乐灵动岛加载失败:', err && err.message);
  });

  refreshTrayMenu(true);
  return islandWindow;
}

function closeIslandWindow() {
  if (!isIslandOpen()) return;
  if (islandAnimTimer) {
    clearInterval(islandAnimTimer);
    islandAnimTimer = null;
  }
  saveIslandStateNow();
  if (!isQuitting) {
    prefs.islandVisible = false;
    savePrefs();
  }
  try { islandWindow.close(); } catch (_err) {}
  refreshTrayMenu(true);
}

function toggleIslandWindow() {
  if (isIslandOpen()) {
    closeIslandWindow();
  } else {
    prefs.islandVisible = true;
    savePrefs();
    createIslandWindow();
  }
  refreshTrayMenu(true);
}

function setIslandExpanded(expanded) {
  const next = !!expanded;
  islandExpanded = next;
  if (!isIslandOpen()) return;
  const from = islandWindow.getBounds();
  const to = getIslandBounds(next);
  if (islandAnimTimer) {
    clearInterval(islandAnimTimer);
    islandAnimTimer = null;
  }
  if (from.x === to.x && from.y === to.y && from.width === to.width && from.height === to.height) return;

  const started = Date.now();
  const duration = 160;
  islandAnimTimer = setInterval(() => {
    if (!isIslandOpen()) {
      clearInterval(islandAnimTimer);
      islandAnimTimer = null;
      return;
    }
    const p = Math.min(1, (Date.now() - started) / duration);
    const e = 1 - Math.pow(1 - p, 3);
    try {
      islandWindow.setBounds({
        x: Math.round(from.x + (to.x - from.x) * e),
        y: Math.round(from.y + (to.y - from.y) * e),
        width: Math.round(from.width + (to.width - from.width) * e),
        height: Math.round(from.height + (to.height - from.height) * e)
      });
    } catch (_err) {}
    if (p >= 1) {
      clearInterval(islandAnimTimer);
      islandAnimTimer = null;
    }
  }, 16);
}

function saveIslandStateNow() {
  if (islandBoundsSaveTimer) {
    clearTimeout(islandBoundsSaveTimer);
    islandBoundsSaveTimer = null;
  }
  if (!isIslandOpen() || !stateStore) return;
  const b = islandWindow.getBounds();
  const base = clampIslandBase({
    x: b.x + b.width / 2 - ISLAND_COLLAPSED.width / 2,
    y: b.y
  });
  islandBase = base;
  stateStore.set('island', {
    x: base.x,
    y: base.y,
    width: ISLAND_COLLAPSED.width,
    height: ISLAND_COLLAPSED.height,
    maximized: false
  });
}

function scheduleSaveIslandState() {
  if (islandAnimTimer) return;
  if (islandBoundsSaveTimer) clearTimeout(islandBoundsSaveTimer);
  islandBoundsSaveTimer = setTimeout(saveIslandStateNow, 300);
}

function sendStateToIsland(stateOverride) {
  if (!isIslandOpen() || !islandReady) return;
  try {
    islandWindow.webContents.send('island:state', Object.assign({}, stateOverride || playbackState, {
      lyricsOpen: isLyricsOpen()
    }));
  } catch (_err) {}
}

function registerIslandIpc() {
  ipcMain.on('island:command', (event, message) => {
    if (!isIslandOpen() || event.sender !== islandWindow.webContents) return;
    if (!message || typeof message !== 'object' || typeof message.name !== 'string') return;

    switch (message.name) {
      case 'requestState':
        sendStateToIsland();
        break;
      case 'setExpanded':
        setIslandExpanded(!!message.expanded);
        break;
      case 'showMain':
        showMainWindow();
        break;
      case 'toggleLyrics':
        toggleLyricsWindow();
        break;
      default:
        if (isAllowedCommand(message.name)) {
          dispatchMediaCommand(message.name, message.payload);
        }
    }
  });
}

/* ------------------------------------------------------------------ */
/* 桌面歌词（原生悬浮窗）                                                */
/* ------------------------------------------------------------------ */

function isLyricsOpen() {
  return !!(lyricsWindow && !lyricsWindow.isDestroyed());
}

function createLyricsWindow() {
  if (isLyricsOpen()) {
    lyricsWindow.showInactive();
    return lyricsWindow;
  }

  const opts = {
    width: LYRICS_SIZE.width,
    height: LYRICS_SIZE.height,
    minWidth: LYRICS_SIZE.width,
    minHeight: LYRICS_SIZE.height,
    maxWidth: LYRICS_SIZE.width,
    maxHeight: LYRICS_SIZE.height
  };
  const saved = stateStore.get('lyrics', getWorkAreas(), opts);
  const hasSaved = typeof stateStore.has === 'function' && stateStore.has('lyrics');
  const wa = screen.getPrimaryDisplay().workArea;
  const x = hasSaved ? saved.x : Math.round(wa.x + Math.max(0, wa.width - LYRICS_SIZE.width) / 2);
  const y = hasSaved ? saved.y : Math.max(wa.y, wa.y + wa.height - LYRICS_SIZE.height - 56);

  lyricsReady = false;
  lyricsLocked = false;

  lyricsWindow = new BrowserWindow({
    x,
    y,
    width: LYRICS_SIZE.width,
    height: LYRICS_SIZE.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    icon: ICON_PATH,
    title: 'VexApp 桌面歌词',
    webPreferences: createSecureWebPreferences(path.join(__dirname, 'lyrics', 'preload.cjs'), {
      devTools: !app.isPackaged,
      backgroundThrottling: false
    })
  });

  try { lyricsWindow.setAlwaysOnTop(true, 'screen-saver'); } catch (_err) {}
  try { lyricsWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (_err) {}
  try { lyricsWindow.setIgnoreMouseEvents(false); } catch (_err) {}

  lyricsWindow.once('ready-to-show', () => {
    if (!isLyricsOpen()) return;
    lyricsWindow.showInactive();
  });

  lyricsWindow.webContents.on('did-finish-load', () => {
    lyricsReady = true;
    sendStateToLyrics();
    sendLyricsOpenStateToMain();
  });

  lyricsWindow.on('move', scheduleSaveLyricsState);
  lyricsWindow.on('closed', () => {
    lyricsReady = false;
    lyricsLocked = false;
    lyricsWindow = null;
    if (!isQuitting) {
      prefs.lyricsVisible = false;
      savePrefs();
    }
    sendLyricsOpenStateToMain();
    refreshTrayMenu(true);
  });

  lyricsWindow.loadFile(path.join(__dirname, 'lyrics', 'index.html')).catch((err) => {
    console.warn('[VexApp] 桌面歌词加载失败:', err && err.message);
  });

  sendLyricsOpenStateToMain();
  refreshTrayMenu(true);
  return lyricsWindow;
}

function closeLyricsWindow() {
  if (!isLyricsOpen()) return;
  saveLyricsStateNow();
  if (!isQuitting) {
    prefs.lyricsVisible = false;
    savePrefs();
  }
  const win = lyricsWindow;
  try { win.close(); } catch (_err) {}
  refreshTrayMenu(true);
}

function toggleLyricsWindow() {
  if (isLyricsOpen()) {
    closeLyricsWindow();
  } else {
    prefs.lyricsVisible = true;
    savePrefs();
    createLyricsWindow();
  }
  refreshTrayMenu(true);
}

function setLyricsLocked(locked) {
  lyricsLocked = !!locked;
  if (isLyricsOpen()) {
    try {
      if (lyricsLocked) lyricsWindow.setIgnoreMouseEvents(true, { forward: true });
      else lyricsWindow.setIgnoreMouseEvents(false);
    } catch (_err) {}
    sendStateToLyrics();
  }
  refreshTrayMenu(true);
}

function saveLyricsStateNow() {
  if (lyricsBoundsSaveTimer) {
    clearTimeout(lyricsBoundsSaveTimer);
    lyricsBoundsSaveTimer = null;
  }
  if (!isLyricsOpen() || !stateStore) return;
  const b = lyricsWindow.getBounds();
  stateStore.set('lyrics', {
    x: b.x,
    y: b.y,
    width: LYRICS_SIZE.width,
    height: LYRICS_SIZE.height,
    maximized: false
  });
}

function scheduleSaveLyricsState() {
  if (lyricsBoundsSaveTimer) clearTimeout(lyricsBoundsSaveTimer);
  lyricsBoundsSaveTimer = setTimeout(saveLyricsStateNow, 300);
}

function sendStateToLyrics(stateOverride, lockedOverride) {
  if (!isLyricsOpen() || !lyricsReady) return;
  const locked = lockedOverride === undefined ? lyricsLocked : !!lockedOverride;
  try {
    lyricsWindow.webContents.send('lyrics:state', Object.assign({}, stateOverride || playbackState, { locked }));
  } catch (_err) {}
}

function sendLyricsOpenStateToMain() {
  if (!mainWindow || mainWindow.isDestroyed() || !pageLoaded) return;
  try {
    mainWindow.webContents.send('desktop:lyrics-state', isLyricsOpen());
  } catch (_err) {}
}

function registerLyricsIpc() {
  ipcMain.on('lyrics:command', (event, message) => {
    if (!isLyricsOpen() || event.sender !== lyricsWindow.webContents) return;
    if (!message || typeof message !== 'object' || typeof message.name !== 'string') return;

    switch (message.name) {
      case 'requestState':
        sendStateToLyrics();
        break;
      case 'closeLyrics':
        closeLyricsWindow();
        break;
      case 'setLocked':
        setLyricsLocked(!!message.locked);
        break;
      default:
        if (isAllowedCommand(message.name)) {
          dispatchMediaCommand(message.name, message.payload);
        }
    }
  });
}

function registerDesktopBridgeIpc() {
  ipcMain.on('desktop:toggle-lyrics', (event) => {
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
    toggleLyricsWindow();
  });

  // 渲染层只读更新状态；检查、重启安装、手动下载都只在主进程托盘里触发
  ipcMain.handle('desktop:get-update-status', (event) => {
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return null;
    return getUpdateSnapshot();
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
  if (islandAnimTimer) {
    clearInterval(islandAnimTimer);
    islandAnimTimer = null;
  }
  if (islandBoundsSaveTimer) {
    clearTimeout(islandBoundsSaveTimer);
    islandBoundsSaveTimer = null;
  }
  if (lyricsBoundsSaveTimer) {
    clearTimeout(lyricsBoundsSaveTimer);
    lyricsBoundsSaveTimer = null;
  }
  try { saveMainStateNow(); } catch (_err) {}
  try { saveMiniStateNow(); } catch (_err) {}
  try { saveIslandStateNow(); } catch (_err) {}
  try { saveLyricsStateNow(); } catch (_err) {}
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
    const desktop = await mainWindow.webContents.executeJavaScript(
      '!!(window.vexDesktop && window.vexDesktop.isDesktop && window.vexDesktop.app === "VexApp" && typeof window.vexDesktop.toggleLyrics === "function" && typeof window.vexDesktop.onLyricsState === "function" && typeof window.vexDesktop.getUpdateStatus === "function" && typeof window.vexDesktop.onUpdateStatus === "function")',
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
    if (!isLyricsOpen()) createLyricsWindow();
    await sleep(1000);
    for (let i = 0; i < 30 && !(islandReady && lyricsReady); i++) await sleep(100);
    const miniAlive = !!(miniWindow && !miniWindow.isDestroyed());
    const islandAlive = isIslandOpen();
    const lyricsAlive = isLyricsOpen();

    const shotDir = process.env.VEXAPP_SMOKE_SHOT_DIR;
    if (shotDir && miniAlive && islandAlive && lyricsAlive) {
      try {
        const demoState = normalizeState({
          ready: true,
          hasTrack: true,
          title: '晴天',
          artist: '周杰伦',
          cover: '',
          playing: true,
          currentTime: 154,
          duration: 269,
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
        await sleep(200);
        sendStateToMini(demoState);
        sendStateToIsland(demoState);
        sendStateToLyrics(demoState, false);
        await sleep(600);
        fs.writeFileSync(path.join(shotDir, 'mini-player.png'), (await miniWindow.webContents.capturePage()).toPNG());
        fs.writeFileSync(path.join(shotDir, 'island.png'), (await islandWindow.webContents.capturePage()).toPNG());
        fs.writeFileSync(path.join(shotDir, 'lyrics.png'), (await lyricsWindow.webContents.capturePage()).toPNG());
        fs.writeFileSync(path.join(shotDir, 'main.png'), (await mainWindow.webContents.capturePage()).toPNG());

        islandWindow.webContents.sendInputEvent({ type: 'mouseMove', x: 120, y: 28 });
        await sleep(700);
        fs.writeFileSync(path.join(shotDir, 'island-expanded.png'), (await islandWindow.webContents.capturePage()).toPNG());
        await islandWindow.webContents.executeJavaScript(
          'document.getElementById("shell").dispatchEvent(new MouseEvent("mouseleave")); true;',
          false
        ).catch(() => false);
        await sleep(600);
      } catch (err) {
        console.warn('[VexApp] 截图失败:', err && err.message);
      }
    }

    const ok = !!(desktop && probe.ready && miniAlive && islandAlive && lyricsAlive && updateOk && noticeOk && mainWindow && !mainWindow.isDestroyed());
    console.log('VEXAPP_SMOKE ' + JSON.stringify({
      ok,
      desktop,
      probe,
      mini: miniAlive,
      island: islandAlive,
      lyrics: lyricsAlive,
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
