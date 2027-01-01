'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const shell = $('shell');
  const cover = $('cover');
  const title = $('title');
  const artist = $('artist');
  const now = $('now');
  const dur = $('dur');
  const fill = $('fill');
  const knob = $('knob');
  const bar = $('bar');
  const api = window.vexMini;

  let state = {
    ready: false,
    hasTrack: false,
    title: '',
    artist: '',
    cover: '',
    playing: false,
    currentTime: 0,
    duration: 0
  };
  let lastCover = '';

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

  function render(next) {
    if (!next || typeof next !== 'object') return;
    state = Object.assign({}, state, next);
    const has = !!state.hasTrack;
    shell.classList.toggle('is-empty', !has);
    shell.classList.toggle('is-playing', has && !!state.playing);
    title.textContent = has ? (state.title || '未知歌曲') : '还没点歌';
    artist.textContent = has ? (state.artist || 'Vex 音乐') : '去主窗口挑一张纸片吧';
    setCover(has ? (state.cover || '') : '');
    const duration = Math.max(0, Number(state.duration) || 0);
    const current = Math.max(0, Math.min(Number(state.currentTime) || 0, duration || Number(state.currentTime) || 0));
    const ratio = duration > 0 ? Math.max(0, Math.min(1, current / duration)) : 0;
    const pct = (ratio * 100).toFixed(2);
    fill.style.width = pct + '%';
    knob.style.left = pct + '%';
    bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    bar.setAttribute('aria-valuetext', fmt(current) + ' / ' + fmt(duration));
    now.textContent = fmt(current);
    dur.textContent = fmt(duration);
    $('toggle').setAttribute('aria-label', state.playing ? '暂停' : '播放');
    $('toggle').title = state.playing ? '暂停' : '播放';
  }

  function send(name, payload) {
    if (!api) return;
    try { api.command(name, payload); } catch (_err) {}
  }

  $('toggle').addEventListener('click', function () { send('toggle'); });
  $('prev').addEventListener('click', function () { send('prev'); });
  $('next').addEventListener('click', function () { send('next'); });
  $('openMain').addEventListener('click', function () { send('showMain'); });
  $('coverBtn').addEventListener('click', function () { send('showMain'); });
  $('closeMini').addEventListener('click', function () { if (api && api.close) api.close(); });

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

  if (api && typeof api.onState === 'function') api.onState(render);
  if (api && typeof api.requestState === 'function') api.requestState();
  render(state);
})();
