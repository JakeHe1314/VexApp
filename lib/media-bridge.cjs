'use strict';

const ALLOWED_COMMANDS = Object.freeze(['toggle', 'next', 'prev', 'stop', 'seekRatio']);

const EMPTY_LYRIC = Object.freeze({
  has: false,
  prev: '',
  text: '',
  next: '',
  lineStart: 0,
  lineEnd: 0,
  index: -1,
  count: 0
});

const EMPTY_STATE = Object.freeze({
  ready: false,
  hasTrack: false,
  title: '',
  artist: '',
  cover: '',
  playing: false,
  currentTime: 0,
  duration: 0,
  lyric: EMPTY_LYRIC
});

/**
 * 在页面主世界里读取 Vex 的播放状态。
 * 只读取，不修改页面；任何异常都降级成空状态。
 * 歌词只在页面内有 LYR 数据时做只读二分定位，取当前行 / 上一行 / 下一行。
 */
function buildStateProbe() {
  return `(() => {
    try {
      const V = window.__VEX__;
      const emptyLyric = { has: false, prev: '', text: '', next: '', lineStart: 0, lineEnd: 0, index: -1, count: 0 };
      if (!V || typeof V.audio !== 'function') return { ready: false, hasTrack: false, title: '', artist: '', cover: '', playing: false, currentTime: 0, duration: 0, lyric: emptyLyric };
      const cur = typeof V.cur === 'function' ? V.cur() : null;
      let title = '', artist = '', cover = '';
      if (cur && cur.querySelector) {
        const t = cur.querySelector('.meta .t');
        const a = cur.querySelector('.meta .a');
        const img = cur.querySelector('.cover img');
        title = t ? (t.getAttribute('data-title') || t.textContent || '') : '';
        artist = a ? (a.textContent || '') : '';
        if (img) {
          const src = img.currentSrc || img.src || '';
          if (/^(https?:|data:)/i.test(src)) cover = src;
        }
      }
      const audio = V.audio();
      const duration = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const currentTime = audio && Number.isFinite(audio.currentTime) && audio.currentTime > 0 ? Math.min(audio.currentTime, duration || audio.currentTime) : 0;
      const playing = typeof V.playing === 'function' ? !!V.playing() : !!(audio && !audio.paused);
      let lyric = emptyLyric;
      if (cur && V.LYR && typeof V.LYR === 'object') {
        const songId = cur.dataset ? String(cur.dataset.song || '') : '';
        const rawLines = songId && Array.isArray(V.LYR[songId]) ? V.LYR[songId] : [];
        const noise = /作词|作曲|编曲|制作人|出品|发行|混音|和声|录音|封面|统筹|企划|营销|翻唱|母带/;
        const lines = [];
        for (let i = 0; i < rawLines.length; i += 1) {
          const row = rawLines[i];
          if (row && row[1] && typeof row[1] === 'string' && !noise.test(row[1])) lines.push(row);
        }
        if (lines.length) {
          let lo = 0, hi = lines.length - 1, idx = -1;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const row = lines[mid];
            if (row && Number(row[0]) <= currentTime + 0.05) { idx = mid; lo = mid + 1; } else hi = mid - 1;
          }
          const at = (n) => (n >= 0 && n < lines.length ? String(lines[n][1] || '').trim().slice(0, 300) : '');
          const lineStart = idx >= 0 ? Math.max(0, Number(lines[idx][0]) || 0) : 0;
          const fallbackEnd = duration || lineStart + 6;
          let lineEnd = idx >= 0
            ? (idx + 1 < lines.length ? Math.max(lineStart, Number(lines[idx + 1][0]) || lineStart) : Math.max(lineStart, fallbackEnd))
            : (lines[0] ? Math.max(0, Number(lines[0][0]) || 0) : 0);
          if (!Number.isFinite(lineEnd) || lineEnd <= lineStart) lineEnd = lineStart + 6;
          lyric = {
            has: true,
            prev: at(idx - 1),
            text: at(idx),
            next: at(idx + 1),
            lineStart,
            lineEnd,
            index: idx,
            count: lines.length
          };
        }
      }
      return {
        ready: true,
        hasTrack: !!cur,
        title: String(title).trim().slice(0, 200),
        artist: String(artist).trim().slice(0, 200),
        cover: String(cover).slice(0, 2000),
        playing,
        currentTime,
        duration,
        lyric
      };
    } catch (_err) {
      return { ready: false, hasTrack: false, title: '', artist: '', cover: '', playing: false, currentTime: 0, duration: 0, lyric: { has: false, prev: '', text: '', next: '', lineStart: 0, lineEnd: 0, index: -1, count: 0 } };
    }
  })()`;
}

function normalizeRatio(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/**
 * 把白名单命令翻译成在页面主世界执行的脚本。
 * 不拼接外部字符串；seekRatio 会先归一化成数字再序列化。
 */
function buildCommandScript(command, payload) {
  if (!ALLOWED_COMMANDS.includes(command)) {
    throw new Error(`Unsupported media command: ${command}`);
  }

  if (command === 'toggle') {
    return `(() => {
      try {
        const V = window.__VEX__;
        if (V && typeof V.toggle === 'function') { V.toggle(); return true; }
        const btn = document.getElementById('tg2');
        if (btn) { btn.click(); return true; }
        return false;
      } catch (_err) { return false; }
    })()`;
  }

  if (command === 'stop') {
    return `(() => {
      try {
        const V = window.__VEX__;
        if (V && typeof V.playing === 'function' && V.playing() && typeof V.toggle === 'function') { V.toggle(); return true; }
        return false;
      } catch (_err) { return false; }
    })()`;
  }

  if (command === 'next' || command === 'prev') {
    const dir = command === 'next' ? 1 : -1;
    const fallbackId = command === 'next' ? 'next' : 'prev';
    return `(() => {
      try {
        const V = window.__VEX__;
        if (V && typeof V.step === 'function' && typeof V.cur === 'function' && V.cur()) { V.step(${dir}); return true; }
        const btn = document.getElementById('${fallbackId}');
        if (btn) { btn.click(); return true; }
        return false;
      } catch (_err) { return false; }
    })()`;
  }

  const ratio = Number(normalizeRatio(payload).toFixed(5));
  return `(() => {
    try {
      const V = window.__VEX__;
      const audio = V && typeof V.audio === 'function' ? V.audio() : null;
      if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return false;
      const target = Math.max(0, Math.min(audio.duration, ${ratio} * audio.duration));
      if (typeof V.seek === 'function') { V.seek(target); return true; }
      audio.currentTime = target;
      return true;
    } catch (_err) { return false; }
  })()`;
}

function isAllowedCommand(command) {
  return ALLOWED_COMMANDS.includes(command);
}

function normalizeLyric(raw) {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_LYRIC };
  const text = String(raw.text || '').trim().slice(0, 300);
  const prev = String(raw.prev || '').trim().slice(0, 300);
  const next = String(raw.next || '').trim().slice(0, 300);
  const has = !!raw.has && (!!text || !!next);
  const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
  const lineStart = num(raw.lineStart);
  let lineEnd = num(raw.lineEnd);
  if (lineEnd < lineStart) lineEnd = lineStart;
  const rawIndex = Number(raw.index);
  const index = Number.isFinite(rawIndex) ? Math.max(-1, Math.trunc(rawIndex)) : -1;
  const rawCount = Number(raw.count);
  const count = Number.isFinite(rawCount) ? Math.max(0, Math.trunc(rawCount)) : 0;
  return {
    has,
    prev: has ? prev : '',
    text: has ? text : '',
    next: has ? next : '',
    lineStart: has ? lineStart : 0,
    lineEnd: has ? lineEnd : 0,
    index: has ? index : -1,
    count: has ? count : 0
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STATE, lyric: { ...EMPTY_LYRIC } };
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const duration = Math.max(0, num(raw.duration));
  const currentTime = Math.max(0, Math.min(num(raw.currentTime), duration || num(raw.currentTime)));
  return {
    ready: !!raw.ready,
    hasTrack: !!raw.hasTrack,
    title: String(raw.title || '').slice(0, 200),
    artist: String(raw.artist || '').slice(0, 200),
    cover: /^(https?:|data:)/i.test(String(raw.cover || '')) ? String(raw.cover).slice(0, 2000) : '',
    playing: !!raw.playing,
    currentTime,
    duration,
    lyric: normalizeLyric(raw.lyric)
  };
}

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

module.exports = {
  ALLOWED_COMMANDS,
  EMPTY_STATE,
  EMPTY_LYRIC,
  buildStateProbe,
  buildCommandScript,
  isAllowedCommand,
  normalizeState,
  normalizeLyric,
  normalizeRatio,
  formatTime
};
