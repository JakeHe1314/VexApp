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

const APP_NAME = 'VexApp';
const APP_TITLE = 'VexApp · Vex 音乐';
const IS_SMOKE = process.argv.includes('--smoke-test') && !app.isPackaged;
const ICON_PATH = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const TRAY_ICON_PATH = path.join(__dirname, 'build', 'tray.png');

app.setName(APP_NAME);
// 和网页端保持一致：首次用户手势前不创建 / 解锁音频上下文
app.commandLine.appendSwitch('autoplay-policy', 'user-gesture-required');
// 媒体键统一由 globalShortcut 接管，避免 Chromium 再处理一次导致播放 / 暂停被切换两下
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');

let mainWindow = null;
let miniWindow = null;
let miniReady = false;
let tray = null;
let stateStore = null;
let updater = null;
let isQuitting = false;
let pageLoaded = false;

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

    // 只允许停留在应用自己的本地页面；外链交给系统浏览器
    contents.on('will-navigate', (event, targetUrl) => {
      const current = contents.getURL();
      const base = current.split('#')[0];
      const targetBase = String(targetUrl || '').split('#')[0];
      if (targetBase === base) return;
      event.preventDefault();
      if (/^https?:\/\//i.test(targetUrl || '')) {
        shell.openExternal(targetUrl).catch(() => {});
      }
    });

    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url || '')) {
        shell.openExternal(url).catch(() => {});
      }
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
  stateStore = createWindowStateStore(path.join(app.getPath('userData'), 'window-state.json'));

  // 权限最小化：只保留网页全屏，其余摄像头 / 麦克风 / 定位 / 通知等一律拒绝
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'fullscreen');
  });
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'fullscreen');

  registerMiniIpc();
  createMainWindow();
  createTray();
  registerMediaShortcuts();

  updater = createUpdater({
    app,
    onStatus: (status) => {
      if (status && status.state === 'downloaded') {
        refreshTrayMenu(true);
      } else if (status && (status.state === 'available' || status.state === 'error' || status.state === 'current')) {
        refreshTrayMenu();
      }
    }
  });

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
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      // 隐藏到托盘时也不要暂停网页里的音频与计时器
      backgroundThrottling: false
    }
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
    }
  ];

  const updateStatus = updater ? updater.getStatus() : null;
  if (updateStatus && updateStatus.state === 'downloaded' && updateStatus.version) {
    template.push({
      label: `重启安装更新 v${updateStatus.version}`,
      click: installUpdate
    });
  } else if (updateStatus && updateStatus.state === 'available' && updateStatus.version) {
    template.push({
      label: `正在下载更新 v${updateStatus.version}…`,
      enabled: false
    });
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
    updateStatus ? [updateStatus.state, updateStatus.version] : null,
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
  statePollTimer = setInterval(pollPlaybackState, 1000);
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
  sendStateToMini();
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
    webPreferences: {
      preload: path.join(__dirname, 'mini', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
      backgroundThrottling: false
    }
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

function sendStateToMini() {
  if (!miniWindow || miniWindow.isDestroyed() || !miniReady) return;
  try {
    miniWindow.webContents.send('mini:state', playbackState);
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
  isQuitting = true;
  updater.quitAndInstall();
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
  try { saveMainStateNow(); } catch (_err) {}
  try { saveMiniStateNow(); } catch (_err) {}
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
      '!!(window.vexDesktop && window.vexDesktop.isDesktop && window.vexDesktop.app === "VexApp")',
      false
    ).catch(() => false);
    const probe = normalizeState(await withTimeout(
      mainWindow.webContents.executeJavaScript(buildStateProbe(), false).catch(() => null),
      1500,
      null
    ));
    toggleMiniWindow();
    await sleep(1200);
    const miniAlive = !!(miniWindow && !miniWindow.isDestroyed());

    if (miniAlive && process.env.VEXAPP_SMOKE_SHOT_DIR) {
      try {
        miniWindow.webContents.send('mini:state', {
          ready: true, hasTrack: true, title: '晴天', artist: '周杰伦',
          cover: '', playing: true, currentTime: 154, duration: 269
        });
        await sleep(500);
        const shotDir = process.env.VEXAPP_SMOKE_SHOT_DIR;
        fs.mkdirSync(shotDir, { recursive: true });
        fs.writeFileSync(path.join(shotDir, 'mini.png'), (await miniWindow.webContents.capturePage()).toPNG());
        fs.writeFileSync(path.join(shotDir, 'main.png'), (await mainWindow.webContents.capturePage()).toPNG());
      } catch (err) {
        console.warn('[VexApp] 截图失败:', err && err.message);
      }
    }

    const ok = !!(desktop && probe.ready && miniAlive && mainWindow && !mainWindow.isDestroyed());
    console.log('VEXAPP_SMOKE ' + JSON.stringify({
      ok,
      desktop,
      probe,
      mini: miniAlive,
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
