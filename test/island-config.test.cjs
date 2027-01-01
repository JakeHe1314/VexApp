'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ISLAND_WINDOW,
  ISLAND_CAPSULE,
  DEFAULT_ISLAND_SETTINGS,
  normalizeIslandSettings,
  mergeIslandSettings,
  computeIslandLayout,
  relativeIslandPosition,
  resolveIslandTheme,
  detectIslandNotice
} = require('../lib/island-config.cjs');

const primary = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const secondary = { id: 2, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };

function baseState(over) {
  return Object.assign({
    ready: true, hasTrack: true, trackId: 'song-a', title: '晴天', artist: '周杰伦',
    playing: true, volume: 60, favorite: false, appTheme: 'paper'
  }, over || {});
}

test('默认设置符合 v0.1.4 纯展示苹果动态岛约定', () => {
  const s = normalizeIslandSettings(null);
  assert.deepEqual(s, DEFAULT_ISLAND_SETTINGS);
  assert.equal(s.enabled, true);
  assert.equal(s.autoCollapse, true);
  assert.equal(s.transientMs, 2000);
  assert.equal(s.theme, 'dynamic');
  assert.equal(s.opacity, 0.92);
  assert.equal(s.hideOnFullscreen, true);
  assert.deepEqual(ISLAND_CAPSULE.collapsed, { width: 292, height: 42 });
  assert.deepEqual(ISLAND_CAPSULE.expanded, { width: 472, height: 112 });
});

test('设置清洗会夹取时长、透明度和非法主题', () => {
  const s = normalizeIslandSettings({
    enabled: 'no', autoCollapse: false, transientMs: 9999, theme: 'neon',
    opacity: 0.1, screenId: 123, hideOnFullscreen: 0,
    position: { displayId: 123, offsetX: 99999, offsetY: 'bad' }
  });
  assert.equal(s.enabled, true);
  assert.equal(s.autoCollapse, false);
  assert.equal(s.transientMs, 2500);
  assert.equal(s.theme, 'dynamic');
  assert.equal(s.opacity, 0.5);
  assert.equal(s.screenId, '123');
  assert.equal(s.hideOnFullscreen, true);
  assert.deepEqual(s.position, { displayId: '123', offsetX: 20000, offsetY: 0 });

  assert.equal(normalizeIslandSettings({ transientMs: 100, opacity: 2 }).transientMs, 1500);
  assert.equal(normalizeIslandSettings({ opacity: 2 }).opacity, 1);
  assert.equal(normalizeIslandSettings({ theme: 'paper', opacity: 0.755 }).opacity, 0.76);
});

test('旧版 glass 默认主题升级时迁移为苹果动态岛，用户主动选择则保留', () => {
  assert.equal(normalizeIslandSettings({ theme: 'glass' }).theme, 'dynamic');
  assert.equal(normalizeIslandSettings({ theme: 'glass', themeVersion: 1 }).theme, 'dynamic');
  assert.equal(normalizeIslandSettings({ theme: 'glass', themeVersion: 2 }).theme, 'glass');
  assert.equal(normalizeIslandSettings({ theme: 'paper' }).theme, 'paper');
  assert.equal(normalizeIslandSettings({ theme: 'follow' }).theme, 'follow');
  const upgraded = mergeIslandSettings(normalizeIslandSettings(null), { theme: 'glass' });
  assert.equal(upgraded.theme, 'glass');
  assert.equal(upgraded.themeVersion, 2);
});

test('切换显示器时重置到新屏幕顶部居中，普通修改保留位置', () => {
  const cur = normalizeIslandSettings({ screenId: '1', position: { displayId: '1', offsetX: 120, offsetY: 40 } });
  const kept = mergeIslandSettings(cur, { opacity: 0.8, theme: 'paper' });
  assert.equal(kept.opacity, 0.8);
  assert.deepEqual(kept.position, { displayId: '1', offsetX: 120, offsetY: 40 });

  const moved = mergeIslandSettings(cur, { screenId: '2' });
  assert.equal(moved.screenId, '2');
  assert.deepEqual(moved.position, { displayId: '2', offsetX: 0, offsetY: 0 });
  assert.equal(mergeIslandSettings(cur, null).screenId, '1');
});

test('多屏定位：主屏顶部居中、副屏顶部居中、偏移与夹取', () => {
  const displays = [primary, secondary];
  const centerMain = computeIslandLayout(displays, 1, {});
  assert.deepEqual(centerMain, {
    x: Math.round((1920 - ISLAND_WINDOW.width) / 2), y: 0,
    width: ISLAND_WINDOW.width, height: ISLAND_WINDOW.height, displayId: '1', fallback: false
  });

  const secondaryLayout = computeIslandLayout(displays, 1, { screenId: '2' });
  assert.equal(secondaryLayout.displayId, '2');
  assert.equal(secondaryLayout.x, 1920 + Math.round((2560 - ISLAND_WINDOW.width) / 2));
  assert.equal(secondaryLayout.y, 0);
  assert.equal(secondaryLayout.fallback, false);

  const offset = computeIslandLayout(displays, 1, {
    screenId: '1', position: { displayId: '1', offsetX: -300, offsetY: 120 }
  });
  assert.equal(offset.x, centerMain.x - 300);
  assert.equal(offset.y, 120);

  // 分辨率变小后，旧的偏移不会把窗口推到屏幕外
  const small = [{ id: 1, workArea: { x: 0, y: 0, width: 1024, height: 600 } }];
  const clamped = computeIslandLayout(small, 1, {
    screenId: '1', position: { displayId: '1', offsetX: 900, offsetY: 900 }
  });
  assert.equal(clamped.x, 1024 - ISLAND_WINDOW.width);
  assert.equal(clamped.y, 600 - ISLAND_WINDOW.height);

  // 选中的显示器被拔掉：回退到主屏顶部居中并标记 fallback
  const missing = computeIslandLayout(displays, 1, {
    screenId: '99', position: { displayId: '99', offsetX: 500, offsetY: 200 }
  });
  assert.equal(missing.fallback, true);
  assert.equal(missing.displayId, '1');
  assert.deepEqual(missing, { ...centerMain, fallback: true });
});

test('窗口位置换算成相对显示器的偏移，不写死绝对像素', () => {
  const bounds = { x: 1920 + 700, y: 80, width: ISLAND_WINDOW.width, height: ISLAND_WINDOW.height };
  const rel = relativeIslandPosition(bounds, secondary);
  assert.equal(rel.displayId, '2');
  assert.equal(rel.offsetX, 700 + ISLAND_WINDOW.width / 2 - 1280);
  assert.equal(rel.offsetY, 80);
});

test('主题解析支持苹果动态岛与跟随 Vex 当前主题', () => {
  assert.equal(resolveIslandTheme('dynamic', 'paper'), 'dynamic');
  assert.equal(resolveIslandTheme('glass', 'paper'), 'glass');
  assert.equal(resolveIslandTheme('paper', 'glass'), 'paper');
  assert.equal(resolveIslandTheme('follow', 'paper'), 'paper');
  assert.equal(resolveIslandTheme('follow', 'glass'), 'glass');
  assert.equal(resolveIslandTheme('follow', ''), 'glass');
  assert.equal(resolveIslandTheme('unknown', 'paper'), 'dynamic');
});

test('临时展开提示优先切歌，其次收藏、音量、播放状态', () => {
  const a = baseState();
  const emptyPrev = { ready: false, hasTrack: false, trackId: '', title: '', artist: '', playing: false, volume: 80, favorite: false };
  assert.equal(detectIslandNotice(emptyPrev, a).kind, 'track');
  assert.equal(detectIslandNotice(a, { ...a, trackId: 'song-b', title: '七里香', playing: true }).kind, 'track');
  assert.match(detectIslandNotice(a, { ...a, trackId: 'song-b', title: '七里香' }).text, /七里香/);

  const fav = detectIslandNotice(a, { ...a, favorite: true });
  assert.equal(fav.kind, 'favorite');
  assert.match(fav.text, /已收藏/);
  assert.match(detectIslandNotice({ ...a, favorite: true }, { ...a, favorite: false }).text, /已取消收藏/);

  const vol = detectIslandNotice(a, { ...a, volume: 72 });
  assert.equal(vol.kind, 'volume');
  assert.equal(vol.text, '音量 72%');
  assert.equal(detectIslandNotice(a, { ...a, volume: 60.2 }), null);

  const paused = detectIslandNotice(a, { ...a, playing: false });
  assert.equal(paused.kind, 'pause');
  assert.equal(paused.text, '已暂停');
  assert.equal(detectIslandNotice({ ...a, playing: false }, { ...a, playing: true }).text, '继续播放');

  // 初次读取不因默认音量产生提示
  assert.equal(detectIslandNotice({ ready: false, hasTrack: false, volume: 80 }, { ...a, hasTrack: false, trackId: '', title: '', volume: 63 }), null);
});
