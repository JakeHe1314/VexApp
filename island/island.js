'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const shell = $('shell');
  const cover = $('cover');
  const title = $('title');
  const artist = $('artist');
  const clock = $('clock');
  const now = $('now');
  const dur = $('dur');
  const fill = $('fill');
  const knob = $('knob');
  const bar = $('bar');
  const lyricsBtn = $('lyricsBtn');
  const api = window.vexIsland;

  let state = {
    ready: false,
    hasTrack: false,
    title: '',
    artist: '',
    cover: '',
    playing: false,
    currentTime: 0,
    duration: 0,
    lyricsOpen: false
  };
  let lastCover = '';
  let receivedAt = performance.now();
  let expanded = false;
  let collapseTimer = 0;

  function fmt(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const m = Math.floor(s / 60);
    return m + ':' + String(s % 60).padStart(2, '0');
  }

  function setCover(url) {
    if (url === lastCover) return;
    lastCover = url;
    cover.classList.remove('is-broken');
    if (url && /^(https?:|data:)/i.test(url)) {
      cover.src = url;
    } else {
      cover.removeAttribute('src');
    }
  }

  cover.addEventListener('error', function () {
    cover.classList.add('is-broken');
  });

  function estimateTime() {
    const base = Math.max(0, Number(state.currentTime) || 0);
    const duration = Math.max(0, Number(state.duration) || 0);
    const elapsed = state.playing ? (performance.now() - receivedAt) / 1000 : 0;
    const t = base + elapsed;
    return duration > 0 ? Math.max(0, Math.min(t, duration)) : Math.max(0, t);
  }

  function paintTime() {
    const has = !!state.hasTrack;
    const duration = Math.max(0, Number(state.duration) || 0);
    const current = has ? estimateTime() : 0;
    const ratio = duration > 0 ? Math.max(0, Math.min(1, current / duration)) : 0;
    const pct = (ratio * 100).toFixed(2);
    fill.style.width = pct + '%';
    knob.style.left = pct + '%';
    clock.textContent = has ? fmt(current) : '0:00';
    now.textContent = has ? fmt(current) : '0:00';
    dur.textContent = has ? fmt(duration) : '0:00';
    bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    bar.setAttribute('aria-valuetext', fmt(current) + ' / ' + fmt(duration));
  }

  function render(next) {
    if (!next || typeof next !== 'object') return;
    state = Object.assign({}, state, next);
    receivedAt = performance.now();
    const has = !!state.hasTrack;
    shell.classList.toggle('is-empty', !has);
    shell.classList.toggle('is-playing', has && !!state.playing);
    title.textContent = has ? (state.title || '未知歌曲') : 'Vex 音乐';
    artist.textContent = has ? (state.artist || 'Vex 音乐') : '还没点歌';
    setCover(has ? (state.cover || '') : '');
    lyricsBtn.classList.toggle('is-on', !!state.lyricsOpen);
    $('toggle').setAttribute('aria-label', state.playing ? '暂停' : '播放');
    $('toggle').title = state.playing ? '暂停' : '播放';
    paintTime();
  }

  function send(name, payload) {
    if (!api) return;
    try { api.command(name, payload); } catch (_err) {}
  }

  function setExpanded(next) {
    const value = !!next;
    if (value === expanded) return;
    expanded = value;
    shell.classList.toggle('expanded', value);
    if (api && typeof api.setExpanded === 'function') {
      try { api.setExpanded(value); } catch (_err) {}
    }
  }

  shell.addEventListener('mouseenter', function () {
    clearTimeout(collapseTimer);
    collapseTimer = 0;
    setExpanded(true);
  });

  shell.addEventListener('mouseleave', function () {
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(function () {
      collapseTimer = 0;
      setExpanded(false);
    }, 240);
  });

  $('toggle').addEventListener('click', function () { send('toggle'); });
  $('prev').addEventListener('click', function () { send('prev'); });
  $('next').addEventListener('click', function () { send('next'); });
  $('coverBtn').addEventListener('click', function () { send('showMain'); });
  $('mainBtn').addEventListener('click', function () { send('showMain'); });
  lyricsBtn.addEventListener('click', function () { send('toggleLyrics'); });

  function seekByRatio(ratio) {
    if (!state.hasTrack || !(state.duration > 0)) return;
    send('seekRatio', Math.max(0, Math.min(1, ratio)));
  }

  bar.addEventListener('click', function (event) {
    if (!state.hasTrack || !(state.duration > 0)) return;
    const rect = bar.getBoundingClientRect();
    if (!rect.width) return;
    seekByRatio((event.clientX - rect.left) / rect.width);
  });

  bar.addEventListener('keydown', function (event) {
    if (!state.hasTrack || !(state.duration > 0)) return;
    const cur = state.currentTime / state.duration;
    if (event.key === 'ArrowLeft') { event.preventDefault(); seekByRatio(cur - 0.05); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); seekByRatio(cur + 0.05); }
    else if (event.key === 'Home') { event.preventDefault(); seekByRatio(0); }
    else if (event.key === 'End') { event.preventDefault(); seekByRatio(0.999); }
  });

  setInterval(function () {
    if (state.hasTrack && state.playing) paintTime();
  }, 120);

  if (api && typeof api.onState === 'function') api.onState(render);
  if (api && typeof api.requestState === 'function') api.requestState();
  render(state);
})();
