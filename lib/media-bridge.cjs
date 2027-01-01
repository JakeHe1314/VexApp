'use strict';

const ALLOWED_COMMANDS = Object.freeze(['toggle', 'next', 'prev', 'stop', 'seekRatio']);

const EMPTY_STATE = Object.freeze({
  ready: false,
  hasTrack: false,
  title: '',
  artist: '',
  cover: '',
  playing: false,
  currentTime: 0,
  duration: 0
});

/**
 * 在页面主世界里读取 Vex 的播放状态。
 * 只读取，不修改页面；任何异常都降级成空状态。
 */
function buildStateProbe() {
  return `(() => {
    try {
      const V = window.__VEX__;
      if (!V || typeof V.audio !== 'function') return { ready: false, hasTrack: false, title: '', artist: '', cover: '', playing: false, currentTime: 0, duration: 0 };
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
      return {
        ready: true,
        hasTrack: !!cur,
        title: String(title).trim().slice(0, 200),
        artist: String(artist).trim().slice(0, 200),
        cover: String(cover).slice(0, 2000),
        playing,
        currentTime,
        duration
      };
    } catch (_err) {
      return { ready: false, hasTrack: false, title: '', artist: '', cover: '', playing: false, currentTime: 0, duration: 0 };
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

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STATE };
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
    duration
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
  buildStateProbe,
  buildCommandScript,
  isAllowedCommand,
  normalizeState,
  normalizeRatio,
  formatTime
};
