'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ALLOWED_COMMANDS, buildStateProbe, buildCommandScript, isAllowedCommand,
  normalizeRatio, normalizeState, normalizeLyric, formatTime
} = require('../lib/media-bridge.cjs');

test('只允许白名单里的媒体命令', () => {
  assert.deepEqual([...ALLOWED_COMMANDS].sort(), ['next', 'prev', 'seekRatio', 'stop', 'toggle', 'toggleFavorite']);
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

  const fav = buildCommandScript('toggleFavorite');
  assert.match(fav, /querySelector\('\.fvheart'\)/);
  assert.match(fav, /\.click\(\)/);
  assert.match(fav, /VexStore\.notify\('fav'\)/);
  assert.match(fav, /getElementById\('vxdheart'\)/);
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
  assert.match(probe, /V\.LYR/);
  assert.match(probe, /ready: false/);
  assert.doesNotMatch(probe, /localStorage|fetch\(|openExternal/);
});

test('状态探针能从网页 LYR 里定位当前歌词并过滤制作信息', () => {
  const probe = buildStateProbe();
  const mockWindow = {
    __VEX__: {
      cur: () => ({
        dataset: { song: 'demo' },
        querySelector(sel) {
          if (sel === '.meta .t') return { getAttribute: () => '晴天', textContent: '晴天' };
          if (sel === '.meta .a') return { textContent: '周杰伦' };
          if (sel === '.cover img') return { currentSrc: 'https://example.com/a.jpg', src: '' };
          return null;
        }
      }),
      audio: () => ({ currentTime: 24, duration: 269, paused: false }),
      playing: () => true,
      LYR: {
        demo: [
          [0, '作词：徐若瑄'],
          [10, '故事的小黄花'],
          [20, '从出生那年就飘着'],
          [30, '童年的荡秋千']
        ]
      }
    }
  };
  const raw = new Function('window', `return ${probe}`)(mockWindow);
  const s = normalizeState(raw);
  assert.equal(s.title, '晴天');
  assert.equal(s.artist, '周杰伦');
  assert.equal(s.lyric.has, true);
  assert.equal(s.lyric.prev, '故事的小黄花');
  assert.equal(s.lyric.text, '从出生那年就飘着');
  assert.equal(s.lyric.next, '童年的荡秋千');
  assert.equal(s.lyric.lineStart, 20);
  assert.equal(s.lyric.lineEnd, 30);
  assert.equal(s.lyric.index, 1);
  assert.equal(s.lyric.count, 3);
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
  assert.equal(s.lyric.has, false);

  const https = normalizeState({ cover: 'https://example.com/a.jpg', currentTime: -5 });
  assert.equal(https.cover, 'https://example.com/a.jpg');
  assert.equal(https.currentTime, 0);

  assert.deepEqual(normalizeState(null), {
    ready: false, hasTrack: false, trackId: '', title: '', artist: '', cover: '',
    playing: false, currentTime: 0, duration: 0, volume: 80,
    favorite: false, appTheme: '',
    lyric: { has: false, prev: '', text: '', next: '', lineStart: 0, lineEnd: 0, index: -1, count: 0 }
  });

  const extra = normalizeState({
    trackId: ' 1001 ', volume: 180, favorite: 1, appTheme: 'paper',
    cover: 'data:image/webp;base64,AAAA', title: '晴天'
  });
  assert.equal(extra.trackId, '1001');
  assert.equal(extra.volume, 100);
  assert.equal(extra.favorite, true);
  assert.equal(extra.appTheme, 'paper');
  assert.equal(extra.cover, 'data:image/webp;base64,AAAA');

  const badTheme = normalizeState({ volume: -10, appTheme: 'dark', cover: 'data:text/html,<script>' });
  assert.equal(badTheme.volume, 0);
  assert.equal(badTheme.appTheme, '');
  assert.equal(badTheme.cover, '');
});

test('状态探针读取 VexStore 的音量、收藏、主题和封面字段', () => {
  const probe = buildStateProbe();
  const mockDocument = {
    documentElement: { getAttribute: (name) => (name === 'data-vex-theme' ? 'paper' : null) },
    getElementById: () => null
  };
  const heart = { getAttribute: () => 'true', classList: { contains: () => true } };
  const mockWindow = {
    VexStore: {
      getState: () => ({
        volume: 63,
        fav: { demo: true },
        trackId: 'demo'
      })
    },
    __VEX__: {
      cur: () => ({
        dataset: { song: 'demo' },
        querySelector(sel) {
          if (sel === '.meta .t') return { getAttribute: () => '晴天', textContent: '晴天' };
          if (sel === '.meta .a') return { textContent: '周杰伦' };
          if (sel === '.cover img') return { currentSrc: 'https://example.com/a.jpg', src: '' };
          if (sel === '.fvheart') return heart;
          return null;
        }
      }),
      audio: () => ({ currentTime: 12, duration: 100, paused: false, volume: 0.7 }),
      playing: () => true,
      LYR: {}
    }
  };
  const raw = new Function('window', 'document', `return ${probe}`)(mockWindow, mockDocument);
  const s = normalizeState(raw);
  assert.equal(s.trackId, 'demo');
  assert.equal(s.volume, 63);
  assert.equal(s.favorite, true);
  assert.equal(s.appTheme, 'paper');
  assert.equal(s.cover, 'https://example.com/a.jpg');
});

test('normalizeLyric 清洗歌词字段并截断超长文本', () => {
  const l = normalizeLyric({
    has: 1,
    prev: '上一句',
    text: '当前句'.repeat(200),
    next: '下一句',
    lineStart: 12,
    lineEnd: 8,
    index: 3.9,
    count: 9
  });
  assert.equal(l.has, true);
  assert.equal(l.prev, '上一句');
  assert.equal(l.text.length, 300);
  assert.equal(l.next, '下一句');
  assert.equal(l.lineStart, 12);
  assert.equal(l.lineEnd, 12);
  assert.equal(l.index, 3);
  assert.equal(l.count, 9);

  const empty = normalizeLyric({ has: true, text: '', next: '' });
  assert.equal(empty.has, false);
  assert.equal(empty.index, -1);
});

test('formatTime 格式化时间', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(NaN), '0:00');
  assert.equal(formatTime(-10), '0:00');
});
