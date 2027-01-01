'use strict';

/**
 * Vex Island（桌面灵动岛）的纯逻辑：设置清洗、多屏定位、主题解析和临时提示判定。
 * 不依赖 Electron，方便单元测试。
 */

const ISLAND_WINDOW = Object.freeze({ width: 560, height: 196 });
const ISLAND_CAPSULE = Object.freeze({
  collapsed: Object.freeze({ width: 292, height: 42 }),
  expanded: Object.freeze({ width: 472, height: 112 }),
  notice: Object.freeze({ width: 396, height: 64 }),
  top: 8
});
const ISLAND_THEMES = Object.freeze(['dynamic', 'follow', 'paper', 'glass']);
const ISLAND_SETTINGS_VERSION = 2;

const DEFAULT_ISLAND_SETTINGS = Object.freeze({
  enabled: true,
  autoCollapse: true,
  transientMs: 2000,
  theme: 'dynamic',
  opacity: 0.92,
  screenId: '',
  hideOnFullscreen: true,
  position: Object.freeze({ displayId: '', offsetX: 0, offsetY: 0 }),
  themeVersion: ISLAND_SETTINGS_VERSION
});

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function toFinite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeIslandSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const pos = src.position && typeof src.position === 'object' && !Array.isArray(src.position) ? src.position : {};
  const transient = Math.round(clamp(toFinite(src.transientMs, DEFAULT_ISLAND_SETTINGS.transientMs), 1500, 2500));
  const opacityRaw = toFinite(src.opacity, DEFAULT_ISLAND_SETTINGS.opacity);
  const opacity = Math.round(clamp(opacityRaw, 0.5, 1) * 100) / 100;
  let theme = ISLAND_THEMES.includes(src.theme) ? src.theme : DEFAULT_ISLAND_SETTINGS.theme;
  // v0.1.2 的默认主题是 glass；升级到 v0.1.3 时把这份旧默认迁移成苹果动态岛，
  // 用户之后仍可在桌面设置里主动切回 glass，themeVersion 会记住这次选择。
  const legacyTheme = toFinite(src.themeVersion, 0) < ISLAND_SETTINGS_VERSION;
  if (legacyTheme && theme === 'glass') theme = 'dynamic';
  const screenId = src.screenId === null || src.screenId === undefined ? '' : String(src.screenId).trim().slice(0, 64);
  const position = {
    displayId: pos.displayId === null || pos.displayId === undefined ? '' : String(pos.displayId).trim().slice(0, 64),
    offsetX: Math.round(clamp(toFinite(pos.offsetX, 0), -20000, 20000)),
    offsetY: Math.round(clamp(toFinite(pos.offsetY, 0), -20000, 20000))
  };
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_ISLAND_SETTINGS.enabled,
    autoCollapse: typeof src.autoCollapse === 'boolean' ? src.autoCollapse : DEFAULT_ISLAND_SETTINGS.autoCollapse,
    transientMs: transient,
    theme,
    opacity,
    screenId,
    hideOnFullscreen: typeof src.hideOnFullscreen === 'boolean' ? src.hideOnFullscreen : DEFAULT_ISLAND_SETTINGS.hideOnFullscreen,
    position,
    themeVersion: ISLAND_SETTINGS_VERSION
  };
}

/**
 * 合并 UI / 托盘发来的局部修改；切换显示器且没有显式传 position 时回到新屏幕顶部居中。
 */
function mergeIslandSettings(current, patch) {
  const base = normalizeIslandSettings(current);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const next = { ...base };
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  if (typeof patch.autoCollapse === 'boolean') next.autoCollapse = patch.autoCollapse;
  if (patch.transientMs !== undefined) next.transientMs = patch.transientMs;
  if (patch.theme !== undefined) next.theme = patch.theme;
  if (patch.opacity !== undefined) next.opacity = patch.opacity;
  if (typeof patch.hideOnFullscreen === 'boolean') next.hideOnFullscreen = patch.hideOnFullscreen;

  const screenChanged = typeof patch.screenId === 'string' && patch.screenId !== base.screenId;
  if (typeof patch.screenId === 'string') next.screenId = patch.screenId;

  if (patch.position && typeof patch.position === 'object' && !Array.isArray(patch.position)) {
    next.position = { ...base.position, ...patch.position };
  } else if (screenChanged) {
    next.position = { displayId: next.screenId, offsetX: 0, offsetY: 0 };
  } else {
    next.position = { ...base.position };
  }
  return normalizeIslandSettings(next);
}

function displayWorkArea(display) {
  const wa = display && display.workArea;
  if (!wa) return null;
  const x = toFinite(wa.x, 0);
  const y = toFinite(wa.y, 0);
  const width = Math.max(1, toFinite(wa.width, 1));
  const height = Math.max(1, toFinite(wa.height, 1));
  return { x, y, width, height };
}

/**
 * 按 Electron DIP 坐标计算灵动岛透明窗口位置。
 * 窗口始终保持最大画布尺寸；只移动窗口，不随展开/收起重设大小。
 */
function computeIslandLayout(displays, primaryId, settings) {
  const cfg = normalizeIslandSettings(settings);
  const list = (Array.isArray(displays) ? displays : []).filter((d) => d && displayWorkArea(d));
  if (!list.length) {
    return { x: 0, y: 0, width: ISLAND_WINDOW.width, height: ISLAND_WINDOW.height, displayId: '', fallback: false };
  }
  const primary = list.find((d) => String(d.id) === String(primaryId)) || list[0];
  let target = primary;
  let fallback = false;
  const wanted = String(cfg.screenId || '');
  if (wanted) {
    const found = list.find((d) => String(d.id) === wanted);
    if (found) target = found;
    else {
      target = primary;
      fallback = true;
    }
  }

  const wa = displayWorkArea(target);
  const offsets = fallback ? { offsetX: 0, offsetY: 0 } : cfg.position;
  const width = ISLAND_WINDOW.width;
  const height = ISLAND_WINDOW.height;
  const maxX = wa.x + Math.max(0, wa.width - width);
  const maxY = wa.y + Math.max(0, wa.height - height);
  const x = clamp(Math.round(wa.x + (wa.width - width) / 2 + offsets.offsetX), wa.x, maxX);
  const y = clamp(Math.round(wa.y + offsets.offsetY), wa.y, maxY);
  return { x, y, width, height, displayId: String(target.id), fallback };
}

function relativeIslandPosition(windowBounds, display) {
  const wa = displayWorkArea(display) || { x: 0, y: 0, width: 1, height: 1 };
  const x = toFinite(windowBounds && windowBounds.x, 0);
  const y = toFinite(windowBounds && windowBounds.y, 0);
  const width = toFinite(windowBounds && windowBounds.width, ISLAND_WINDOW.width);
  return {
    displayId: String(display && display.id !== undefined ? display.id : ''),
    offsetX: Math.round(x + width / 2 - (wa.x + wa.width / 2)),
    offsetY: Math.round(y - wa.y)
  };
}

function resolveIslandTheme(setting, appTheme) {
  if (setting === 'paper' || setting === 'glass' || setting === 'dynamic') return setting;
  if (setting === 'follow') return appTheme === 'paper' ? 'paper' : 'glass';
  return 'dynamic';
}

/**
 * 主进程从一次 500ms 状态轮询里识别值得短暂展开灵动岛的提示。
 * 优先级：切歌 > 收藏变化 > 音量变化 > 播放/暂停。
 */
function detectIslandNotice(prev, next) {
  if (!next || typeof next !== 'object' || !next.ready) return null;
  const p = prev && typeof prev === 'object' ? prev : {};
  const prevId = String(p.trackId || '');
  const nextId = String(next.trackId || '');
  const trackChanged = !!next.hasTrack && (!p.hasTrack || (nextId && prevId && nextId !== prevId) || (!nextId && !prevId && (
    String(next.title || '') !== String(p.title || '') || String(next.artist || '') !== String(p.artist || '')
  )));
  if (trackChanged) {
    const title = String(next.title || '').trim() || '未知歌曲';
    return { kind: 'track', text: '正在播放 · ' + title.slice(0, 60) };
  }
  if (!p.ready) return null;

  if (next.hasTrack && p.hasTrack && !!next.favorite !== !!p.favorite) {
    return {
      kind: 'favorite',
      text: next.favorite ? '已收藏 · ' + (String(next.title || '').trim() || '歌曲') : '已取消收藏'
    };
  }

  const volume = Math.round(toFinite(next.volume, 0));
  const prevVolume = Math.round(toFinite(p.volume, 0));
  if (Math.abs(volume - prevVolume) >= 1) {
    return { kind: 'volume', text: '音量 ' + clamp(volume, 0, 100) + '%' };
  }

  if (next.hasTrack && p.hasTrack && prevId === nextId && !!next.playing !== !!p.playing) {
    return { kind: next.playing ? 'play' : 'pause', text: next.playing ? '继续播放' : '已暂停' };
  }
  return null;
}

module.exports = {
  ISLAND_WINDOW,
  ISLAND_CAPSULE,
  ISLAND_THEMES,
  ISLAND_SETTINGS_VERSION,
  DEFAULT_ISLAND_SETTINGS,
  normalizeIslandSettings,
  mergeIslandSettings,
  computeIslandLayout,
  relativeIslandPosition,
  resolveIslandTheme,
  detectIslandNotice
};
