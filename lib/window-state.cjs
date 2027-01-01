'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  main: { width: 1360, height: 860, minWidth: 960, minHeight: 600 },
  mini: { width: 404, height: 132, minWidth: 404, minHeight: 132 }
};

function toFiniteInt(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function rectArea(rect) {
  if (!rect) return 0;
  return Math.max(0, rect.width) * Math.max(0, rect.height);
}

function intersectionArea(a, b) {
  if (!a || !b) return 0;
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function isRect(rect) {
  return !!rect && Number.isFinite(rect.x) && Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) && Number.isFinite(rect.height) &&
    rect.width > 0 && rect.height > 0;
}

/**
 * 把保存的窗口位置夹回当前显示器的工作区。
 * 显示器拔掉、分辨率变小、窗口跑到屏幕外时都不会把窗口弄丢。
 * workAreas[0] 约定为主显示器工作区。
 */
function sanitizeBounds(raw, workAreas, options = {}) {
  const defaults = { ...DEFAULTS.main, ...options };
  const areas = Array.isArray(workAreas) ? workAreas.filter(isRect) : [];
  const primary = areas[0] || { x: 0, y: 0, width: 1360, height: 860 };
  const maxWidth = Math.max(primary.width, ...areas.map((a) => a.width));
  const maxHeight = Math.max(primary.height, ...areas.map((a) => a.height));

  const minWidth = Math.min(defaults.minWidth, maxWidth);
  const minHeight = Math.min(defaults.minHeight, maxHeight);
  let width = toFiniteInt(raw && raw.width, defaults.width);
  let height = toFiniteInt(raw && raw.height, defaults.height);
  width = clamp(width, minWidth, Math.min(maxWidth, Math.max(defaults.maxWidth || maxWidth, minWidth)));
  height = clamp(height, minHeight, Math.min(maxHeight, Math.max(defaults.maxHeight || maxHeight, minHeight)));

  const maximized = !!(raw && raw.maximized);

  if (!raw || !Number.isFinite(Number(raw.x)) || !Number.isFinite(Number(raw.y))) {
    width = clamp(width, minWidth, primary.width);
    height = clamp(height, minHeight, primary.height);
    return {
      x: Math.round(primary.x + (primary.width - width) / 2),
      y: Math.round(primary.y + (primary.height - height) / 2),
      width,
      height,
      maximized
    };
  }

  let x = toFiniteInt(raw.x, primary.x);
  let y = toFiniteInt(raw.y, primary.y);

  // 选与保存位置重叠面积最大的显示器；完全不重叠就回到主屏居中
  let target = null;
  let best = 0;
  const probe = { x, y, width, height };
  for (const area of areas) {
    const overlap = intersectionArea(probe, area);
    if (overlap > best) {
      best = overlap;
      target = area;
    }
  }

  if (!target) {
    width = clamp(width, minWidth, primary.width);
    height = clamp(height, minHeight, primary.height);
    return {
      x: Math.round(primary.x + (primary.width - width) / 2),
      y: Math.round(primary.y + (primary.height - height) / 2),
      width,
      height,
      maximized
    };
  }

  width = clamp(width, minWidth, target.width);
  height = clamp(height, minHeight, target.height);
  x = clamp(x, target.x, target.x + target.width - width);
  y = clamp(y, target.y, target.y + target.height - height);

  return { x: Math.round(x), y: Math.round(y), width, height, maximized };
}

function createWindowStateStore(filePath) {
  let data = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
  } catch (_err) {
    data = {};
  }

  function write() {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
    } catch (err) {
      console.warn('[VexApp] 保存窗口状态失败:', err && err.message);
    }
  }

  return {
    has(name) {
      return !!data[name];
    },
    get(name, workAreas, options) {
      return sanitizeBounds(data[name], workAreas, options);
    },
    set(name, bounds) {
      if (!bounds) return;
      data[name] = {
        x: toFiniteInt(bounds.x, 0),
        y: toFiniteInt(bounds.y, 0),
        width: toFiniteInt(bounds.width, DEFAULTS.main.width),
        height: toFiniteInt(bounds.height, DEFAULTS.main.height),
        maximized: !!bounds.maximized
      };
      write();
    }
  };
}

module.exports = {
  DEFAULTS,
  sanitizeBounds,
  createWindowStateStore
};
