'use strict';

const RELEASES_URL = 'https://github.com/JakeHe1314/VexApp/releases/latest';
const RUNTIME_MODES = Object.freeze(['installed', 'portable', 'dev']);

/**
 * 判断当前运行形态：
 * - dev：未打包，或不是 Windows 分发目标（Linux / macOS 源码运行）
 * - portable：electron-builder 便携版，启动时会注入 PORTABLE_EXECUTABLE_FILE / DIR
 * - installed：Windows NSIS 安装版，唯一启用自动更新的形态
 */
function detectRuntimeMode(options = {}) {
  const app = options.app;
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  if (!app || !app.isPackaged) return 'dev';
  if (platform !== 'win32') return 'dev';
  if (env.PORTABLE_EXECUTABLE_FILE || env.PORTABLE_EXECUTABLE_DIR) return 'portable';
  return 'installed';
}

function getRuntimeInfo(options = {}) {
  const mode = detectRuntimeMode(options);
  return {
    mode,
    autoUpdate: mode === 'installed',
    manualDownloadUrl: RELEASES_URL
  };
}

module.exports = {
  RELEASES_URL,
  RUNTIME_MODES,
  detectRuntimeMode,
  getRuntimeInfo
};
