'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ALLOWED_COMMANDS, buildStateProbe, buildCommandScript, isAllowedCommand,
  normalizeRatio, normalizeState, formatTime
} = require('../lib/media-bridge.cjs');

test('只允许白名单里的媒体命令', () => {
  assert.deepEqual([...ALLOWED_COMMANDS].sort(), ['next', 'prev', 'seekRatio', 'stop', 'toggle']);
  assert.equal(isAllowedCommand('toggle'), true);
  assert.equal(isAllowedCommand('exec'), false);
  assert.equal(isAllowedCommand('__proto__'), false);
  assert.throws(() => buildCommandScript('shell', null), /Unsupported/);
});

test('切换歌曲脚本调用 Vex 自己的播放接口并带兜底按钮', () => {
  const toggle = buildCommandScript('toggle');
  assert.match(toggle, /V\.toggle\(\)/);
  assert.match(toggle, /getElementById\('tg2'\)/);

  const next = buildCommandScript('next');
  assert.match(next, /V\.step\(1\)/);
  assert.match(next, /getElementById\('next'\)/);

  const prev = buildCommandScript('prev');
  assert.match(prev, /V\.step\(-1\)/);
  assert.match(prev, /getElementById\('prev'\)/);
});

test('seekRatio 会被归一化到 0 到 1，不拼接任意字符串', () => {
  assert.equal(normalizeRatio(-3), 0);
  assert.equal(normalizeRatio(2.5), 1);
  assert.equal(normalizeRatio('abc'), 0);
  const script = buildCommandScript('seekRatio', 0.456789);
  assert.match(script, /0\.45679 \* audio\.duration/);
  assert.doesNotMatch(script, /undefined|NaN/);
  const negative = buildCommandScript('seekRatio', -1);
  assert.match(negative, /Math\.max\(0, Math\.min\(audio\.duration, 0 \* audio\.duration\)\)/);
});

test('状态探针只读并带完整降级返回', () => {
  const probe = buildStateProbe();
  assert.match(probe, /window\.__VEX__/);
  assert.match(probe, /ready: false/);
  assert.doesNotMatch(probe, /localStorage|fetch\(|openExternal/);
});

test('normalizeState 清洗字段和非法封面地址', () => {
  const s = normalizeState({
    ready: 1,
    hasTrack: 1,
    title: 'x'.repeat(300),
    artist: '歌手',
    cover: 'javascript:alert(1)',
    playing: 1,
    currentTime: 50,
    duration: 30
  });
  assert.equal(s.ready, true);
  assert.equal(s.hasTrack, true);
  assert.equal(s.title.length, 200);
  assert.equal(s.cover, '');
  assert.equal(s.currentTime, 30);
  assert.equal(s.duration, 30);
  assert.equal(s.playing, true);

  const https = normalizeState({ cover: 'https://example.com/a.jpg', currentTime: -5 });
  assert.equal(https.cover, 'https://example.com/a.jpg');
  assert.equal(https.currentTime, 0);

  assert.deepEqual(normalizeState(null), {
    ready: false, hasTrack: false, title: '', artist: '', cover: '',
    playing: false, currentTime: 0, duration: 0
  });
});

test('formatTime 格式化时间', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(NaN), '0:00');
  assert.equal(formatTime(-10), '0:00');
});
