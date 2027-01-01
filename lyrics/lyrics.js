'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const shell = $('shell');
  const coverBg = $('coverBg');
  const song = $('song');
  const prevEl = $('prev');
  const curEl = $('cur');
  const nextEl = $('next');
  const tools = $('tools');
  const api = window.vexLyrics;

  const EMPTY_LYRIC = {
    has: false, prev: '', text: '', next: '',
    lineStart: 0, lineEnd: 0, index: -1, count: 0
  };

  let state = {
    ready: false,
    hasTrack: false,
    title: '',
    artist: '',
    cover: '',
    playing: false,
    currentTime: 0,
    duration: 0,
    lyric: EMPTY_LYRIC,
    locked: false
  };
  let receivedAt = performance.now();
  let lastCover = '';
  let chars = [];
  let currentKey = '';
  let fontOffset = 0;
  try {
    const saved = parseFloat(localStorage.getItem('vex.lyrics.font'));
    if (Number.isFinite(saved)) fontOffset = Math.max(-10, Math.min(16, saved));
  } catch (_err) {}

  function fmt(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function getTime() {
    const base = Math.max(0, Number(state.currentTime) || 0);
    const duration = Math.max(0, Number(state.duration) || 0);
    const elapsed = state.playing ? (performance.now() - receivedAt) / 1000 : 0;
    const t = base + elapsed;
    return duration > 0 ? Math.max(0, Math.min(t, duration)) : Math.max(0, t);
  }

  function setCover(url) {
    if (url === lastCover) return;
    lastCover = url;
    coverBg.classList.remove('is-broken');
    if (url && /^(https?:|data:)/i.test(url)) {
      coverBg.src = url;
      coverBg.classList.add('show');
    } else {
      coverBg.removeAttribute('src');
      coverBg.classList.remove('show');
    }
  }

  coverBg.addEventListener('error', function () {
    coverBg.classList.add('is-broken');
    coverBg.classList.remove('show');
  });

  function restartSwap() {
    curEl.classList.remove('swap');
    void curEl.offsetWidth;
    curEl.classList.add('swap');
  }

  function fit() {
    if (!curEl.textContent) return;
    const isMessage = curEl.classList.contains('empty');
    if (isMessage) {
      curEl.style.fontSize = Math.max(16, Math.min(30, 24 + fontOffset)) + 'px';
      return;
    }
    const base = Math.max(26, Math.min(54, Math.round(window.innerHeight * 0.21))) + fontOffset;
    let size = Math.max(16, base);
    curEl.style.fontSize = size + 'px';
    let guard = 0;
    while (curEl.scrollWidth > curEl.clientWidth && size > 16 && guard < 30) {
      size -= 1.5;
      curEl.style.fontSize = size + 'px';
      guard += 1;
    }
  }

  function showMessage(message) {
    const key = 'msg|' + message;
    if (currentKey === key) return;
    currentKey = key;
    chars = [];
    prevEl.textContent = '';
    nextEl.textContent = '';
    curEl.classList.add('empty');
    curEl.classList.remove('swap');
    curEl.textContent = message;
    fit();
  }

  function showIntro(lyric) {
    const key = 'intro|' + (lyric.next || '');
    if (currentKey === key) return;
    currentKey = key;
    chars = [];
    prevEl.textContent = '';
    nextEl.textContent = lyric.next || '';
    curEl.classList.remove('empty');
    curEl.textContent = '♪';
    restartSwap();
    fit();
  }

  function buildLine(lyric, key) {
    currentKey = key;
    chars = [];
    curEl.classList.remove('empty');
    curEl.textContent = '';
    Array.from(lyric.text).forEach(function (ch) {
      const span = document.createElement('span');
      span.className = 'c';
      span.textContent = ch;
      curEl.appendChild(span);
      chars.push(span);
    });
    prevEl.textContent = lyric.prev || '';
    nextEl.textContent = lyric.next || '';
    restartSwap();
    fit();
  }

  function syncLine() {
    const lyric = state.lyric && typeof state.lyric === 'object' ? state.lyric : EMPTY_LYRIC;
    if (!state.hasTrack) {
      showMessage(state.ready ? '还没有播放歌曲' : '正在准备播放器…');
      return;
    }
    if (!lyric.has) {
      showMessage('纯音乐 / 暂无歌词');
      return;
    }
    if (!lyric.text) {
      showIntro(lyric);
      return;
    }
    const key = [state.title, state.artist, lyric.index, lyric.text].join('|');
    if (key !== currentKey || !chars.length) {
      buildLine(lyric, key);
    } else {
      prevEl.textContent = lyric.prev || '';
      nextEl.textContent = lyric.next || '';
    }
  }

  function paint() {
    if (!chars.length) return;
    const lyric = state.lyric;
    if (!lyric || !lyric.has || !lyric.text) return;
    const t = getTime();
    const t0 = Math.max(0, Number(lyric.lineStart) || 0);
    let end = Math.max(0, Number(lyric.lineEnd) || t0 + 6);
    if (end <= t0) end = t0 + 6;
    const span = Math.max(0.5, end - t0);
    let total = 0;
    const weights = chars.map(function (spanEl, i) {
      const ch = spanEl.textContent;
      let w = 1;
      if (/[\s\u3000]/.test(ch)) w = 0.2;
      else if (/[，。！？、,.!?…—~～·:：;；'"“”‘’（）()《》【】\-]/.test(ch)) w = 0.4;
      else if (/[A-Za-z0-9]/.test(ch)) w = 0.6;
      if (i === chars.length - 1) w *= 1.35;
      total += w;
      return w;
    });
    let cum = 0;
    for (let i = 0; i < chars.length; i += 1) {
      const a0 = t0 + span * cum / total;
      cum += weights[i];
      const a1 = t0 + span * cum / total;
      const p = (t - a0) / Math.max(0.08, a1 - a0);
      chars[i].classList.toggle('done', p >= 1);
      chars[i].classList.toggle('sing', p >= 0 && p < 1);
    }
  }

  function render(next) {
    if (!next || typeof next !== 'object') return;
    state = Object.assign({}, state, next);
    if (!state.lyric || typeof state.lyric !== 'object') state.lyric = EMPTY_LYRIC;
    receivedAt = performance.now();

    const has = !!state.hasTrack;
    shell.classList.toggle('is-empty', !has);
    shell.classList.toggle('is-playing', has && !!state.playing);
    shell.classList.toggle('is-locked', !!state.locked);

    const meta = has
      ? (state.title || '未知歌曲') + (state.artist ? ' · ' + state.artist : '')
      : 'Vex 音乐';
    if (song.textContent !== meta) song.textContent = meta;
    setCover(has ? (state.cover || '') : '');
    $('playBtn').setAttribute('aria-label', state.playing ? '暂停' : '播放');
    $('playBtn').title = state.playing ? '暂停' : '播放';

    syncLine();
    paint();
  }

  function clampFont(value) {
    return Math.max(-10, Math.min(16, value));
  }

  tools.addEventListener('click', function (event) {
    const btn = event.target.closest ? event.target.closest('button[data-c]') : null;
    if (!btn) return;
    event.preventDefault();
    event.stopPropagation();
    const act = btn.dataset.c;
    if (act === 'prev' || act === 'next') {
      if (api) api.command(act);
    } else if (act === 'play') {
      if (api) api.command('toggle');
    } else if (act === 'minus' || act === 'plus') {
      fontOffset = clampFont(fontOffset + (act === 'plus' ? 2 : -2));
      try { localStorage.setItem('vex.lyrics.font', String(fontOffset)); } catch (_err) {}
      fit();
    } else if (act === 'lock') {
      if (api && typeof api.setLocked === 'function') api.setLocked(!state.locked);
    } else if (act === 'close') {
      if (api && typeof api.close === 'function') api.close();
    }
  });

  curEl.addEventListener('dblclick', function () {
    if (api) api.command('toggle');
  });

  window.addEventListener('resize', function () { fit(); });

  setInterval(paint, 80);

  if (api && typeof api.onState === 'function') api.onState(render);
  if (api && typeof api.requestState === 'function') api.requestState();
  render(state);
})();
