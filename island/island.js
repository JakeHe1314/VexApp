'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.vexIsland;

  const stage = $('stage');
  const capsule = $('capsule');
  const coverBtn = $('coverBtn');
  const coverImg = $('coverImg');
  const titleBtn = $('titleBtn');
  const titleEl = $('title');
  const titleLine = titleEl.parentElement;
  const sublineEl = $('subline');
  const openBtn = $('openBtn');
  const collapseBtn = $('collapseBtn');
  const progress = $('progress');
  const nowEl = $('now');
  const durEl = $('dur');
  const prevBtn = $('prev');
  const toggleBtn = $('toggle');
  const nextBtn = $('next');
  const favBtn = $('favBtn');

  const COLLAPSED_WIDTH = 292;
  const COLLAPSED_HEIGHT = 42;
  const EXPANDED_WIDTH = 472;
  const EXPANDED_HEIGHT = 136;
  const NOTICE_WIDTH = 396;
  const NOTICE_HEIGHT = 64;
  const CAPSULE_TOP = 8;
  const LEAVE_DELAY_MS = 380;

  const state = {
    ready: false,
    hasTrack: false,
    trackId: '',
    title: '',
    artist: '',
    cover: '',
    playing: false,
    currentTime: 0,
    duration: 0,
    volume: 80,
    favorite: false,
    appTheme: '',
    lyric: { has: false, prev: '', text: '', next: '', lineStart: 0, lineEnd: 0, index: -1, count: 0 }
  };
  const settings = {
    enabled: true,
    autoCollapse: true,
    transientMs: 2000,
    theme: 'dynamic',
    opacity: 0.92,
    hideOnFullscreen: true,
    resolvedTheme: 'dynamic'
  };

  let mode = 'collapsed';
  let pointerInside = false;
  let suppressHoverUntilLeave = false;
  let interactive = false;
  let collapseTimer = 0;
  let noticeTimer = 0;
  let notice = null;
  let receivedAt = performance.now();
  let scrubbing = false;
  let ticker = 0;
  let lastCoverUrl = '__init__';
  let lastMarqueeText = '';
  let entranceTimer = 0;
  let swapTimer = 0;
  let themeReady = false;
  let entranceCount = 0;

  function fmt(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const m = Math.floor(s / 60);
    return m + ':' + String(s % 60).padStart(2, '0');
  }

  function isValidCover(url) {
    return typeof url === 'string' && /^(https?:|data:image\/)/i.test(url);
  }

  function pulseCover() {
    if (swapTimer) clearTimeout(swapTimer);
    coverBtn.classList.remove('is-swapping');
    void coverBtn.offsetWidth;
    coverBtn.classList.add('is-swapping');
    swapTimer = setTimeout(function () {
      swapTimer = 0;
      coverBtn.classList.remove('is-swapping');
    }, 460);
  }

  function setCover(url) {
    const next = isValidCover(url) ? url : '';
    if (next === lastCoverUrl) return;
    const previous = lastCoverUrl;
    lastCoverUrl = next;
    coverImg.classList.remove('is-broken');
    if (next) {
      coverImg.src = next;
    } else {
      coverImg.removeAttribute('src');
    }
    if (previous !== '__init__' && next && next !== previous) pulseCover();
  }

  coverImg.addEventListener('load', function () {
    coverImg.classList.remove('is-broken');
  });
  coverImg.addEventListener('error', function () {
    coverImg.classList.add('is-broken');
  });

  function resolveTheme() {
    let theme = 'dynamic';
    if (settings.theme === 'paper' || settings.theme === 'glass' || settings.theme === 'dynamic') {
      theme = settings.theme;
    } else if (settings.theme === 'follow') {
      theme = state.appTheme === 'paper' ? 'paper' : 'glass';
    } else if (settings.resolvedTheme === 'paper' || settings.resolvedTheme === 'glass' || settings.resolvedTheme === 'dynamic') {
      theme = settings.resolvedTheme;
    }
    stage.dataset.theme = theme;
  }

  function playEntrance() {
    if (document.hidden) return;
    if (entranceTimer) clearTimeout(entranceTimer);
    stage.classList.remove('is-entering');
    void capsule.offsetWidth;
    stage.classList.add('is-entering');
    entranceCount += 1;
    stage.dataset.entranceCount = String(entranceCount);
    entranceTimer = setTimeout(function () {
      entranceTimer = 0;
      stage.classList.remove('is-entering');
    }, 940);
  }

  function applySettings(raw) {
    if (!raw || typeof raw !== 'object') return;
    const prevTheme = stage.dataset.theme;
    Object.assign(settings, raw);
    const alpha = Number(settings.opacity);
    stage.style.setProperty('--alpha', String(Number.isFinite(alpha) ? Math.min(1, Math.max(0.5, alpha)) : 0.92));
    resolveTheme();
    if (themeReady && stage.dataset.theme !== prevTheme) playEntrance();
    themeReady = true;
    if (settings.autoCollapse && !pointerInside && !notice && mode === 'expanded') scheduleCollapse();
  }

  function updateSubline() {
    if (notice) {
      sublineEl.textContent = notice.text;
      return;
    }
    if (!state.hasTrack) {
      sublineEl.textContent = '还没点歌';
      return;
    }
    const artist = String(state.artist || '').trim();
    const lyricText = state.lyric && state.lyric.has ? String(state.lyric.text || '').trim() : '';
    const parts = [];
    if (artist) parts.push(artist);
    if (lyricText) parts.push(lyricText);
    sublineEl.textContent = parts.join(' · ') || '正在播放';
  }

  function updateMarquee(force) {
    if (mode !== 'collapsed') {
      titleLine.classList.remove('marquee');
      lastMarqueeText = '';
      return;
    }
    const text = titleEl.textContent || '';
    if (!force && text === lastMarqueeText && titleLine.classList.contains('marquee')) return;
    lastMarqueeText = text;
    const overflow = titleEl.scrollWidth - titleLine.clientWidth;
    if (state.hasTrack && overflow > 4) {
      titleLine.style.setProperty('--marquee-shift', '-' + Math.ceil(overflow) + 'px');
      titleLine.style.setProperty('--marquee-duration', Math.max(5, Math.min(14, overflow / 18 + 4)).toFixed(1) + 's');
      titleLine.classList.add('marquee');
    } else {
      titleLine.classList.remove('marquee');
    }
  }

  function estimateTime() {
    const duration = Math.max(0, Number(state.duration) || 0);
    let t = Math.max(0, Number(state.currentTime) || 0);
    if (state.playing) t += (performance.now() - receivedAt) / 1000;
    return duration > 0 ? Math.max(0, Math.min(t, duration)) : Math.max(0, t);
  }

  function paintProgress(atSeconds) {
    if (!state.hasTrack) {
      progress.value = '0';
      progress.style.setProperty('--pct', '0%');
      nowEl.textContent = '0:00';
      durEl.textContent = '0:00';
      progress.setAttribute('aria-valuetext', '0:00 / 0:00');
      return;
    }
    const duration = Math.max(0, Number(state.duration) || 0);
    if (!scrubbing) {
      const cur = Math.max(0, Math.min(Number(atSeconds) || 0, duration || Number(atSeconds) || 0));
      const ratio = duration > 0 ? cur / duration : 0;
      const val = String(Math.round(ratio * 1000));
      if (progress.value !== val) progress.value = val;
      progress.style.setProperty('--pct', (ratio * 100).toFixed(2) + '%');
      nowEl.textContent = fmt(cur);
      durEl.textContent = fmt(duration);
      progress.setAttribute('aria-valuetext', fmt(cur) + ' / ' + fmt(duration));
    } else {
      const ratio = Math.max(0, Math.min(1, (Number(progress.value) || 0) / 1000));
      progress.style.setProperty('--pct', (ratio * 100).toFixed(2) + '%');
      nowEl.textContent = fmt(ratio * duration);
      durEl.textContent = fmt(duration);
      progress.setAttribute('aria-valuetext', fmt(ratio * duration) + ' / ' + fmt(duration));
    }
  }

  function stopTicker() {
    if (ticker) {
      clearInterval(ticker);
      ticker = 0;
    }
  }

  function syncTicker() {
    const should = mode !== 'collapsed' && state.hasTrack && state.playing && !scrubbing && !document.hidden;
    if (should && !ticker) {
      ticker = setInterval(function () {
        if (document.hidden) return;
        paintProgress(estimateTime());
      }, 250);
    } else if (!should && ticker) {
      stopTicker();
    }
  }

  function setMode(next, force) {
    if (next !== 'collapsed' && next !== 'expanded' && next !== 'notice') next = 'collapsed';
    if (mode === next && !force) {
      updateSubline();
      syncTicker();
      return;
    }
    mode = next;
    stage.dataset.mode = mode;
    updateSubline();
    updateMarquee(true);
    syncTicker();
    if (mode === 'collapsed') {
      setTimeout(function () {
        if (mode === 'collapsed') updateMarquee(true);
      }, 340);
    }
  }

  function showNotice(event) {
    if (!event || typeof event !== 'object') return;
    if (event.kind === 'collapse') {
      clearNotice();
      if (pointerInside) setInteractive(false);
      setMode('collapsed', true);
      return;
    }
    const text = String(event.text || '').trim().slice(0, 100);
    if (!text) return;
    if (event.kind === 'preview' || event.kind === 'entrance') playEntrance();
    const duration = Math.min(2500, Math.max(1500, Number(event.duration) || Number(settings.transientMs) || 2000));
    if (noticeTimer) clearTimeout(noticeTimer);
    notice = { kind: String(event.kind || 'info'), text: text };
    stage.dataset.notice = notice.kind;
    setMode('notice', true);
    noticeTimer = setTimeout(function () {
      noticeTimer = 0;
      notice = null;
      stage.dataset.notice = '';
      updateSubline();
      if (pointerInside || !settings.autoCollapse) setMode('expanded');
      else setMode('collapsed');
    }, duration);
  }

  function clearNotice() {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = 0;
    }
    notice = null;
    stage.dataset.notice = '';
  }

  function renderState(next) {
    if (!next || typeof next !== 'object') return;
    Object.assign(state, next);
    receivedAt = performance.now();

    const has = !!state.hasTrack;
    const playing = has && !!state.playing;
    stage.classList.toggle('is-empty', !has);
    stage.classList.toggle('is-playing', playing);
    capsule.classList.toggle('is-playing', playing);

    titleEl.textContent = has ? (String(state.title || '').trim() || '未知歌曲') : 'Vex 音乐';
    setCover(has ? state.cover : '');

    resolveTheme();

    prevBtn.disabled = !has;
    toggleBtn.disabled = !has;
    nextBtn.disabled = !has;
    favBtn.disabled = !has;
    progress.disabled = !has;
    toggleBtn.title = playing ? '暂停' : '播放';
    toggleBtn.setAttribute('aria-label', playing ? '暂停' : '播放');

    const favOn = has && !!state.favorite;
    favBtn.classList.toggle('is-on', favOn);
    favBtn.setAttribute('aria-pressed', favOn ? 'true' : 'false');
    favBtn.title = favOn ? '取消收藏' : '收藏';
    favBtn.setAttribute('aria-label', favOn ? '取消收藏' : '收藏这首歌');

    updateSubline();
    paintProgress(estimateTime());
    updateMarquee();
    syncTicker();
  }

  function setInteractive(next) {
    next = !!next;
    if (interactive === next) return;
    interactive = next;
    if (api && typeof api.setInteractive === 'function') {
      try { api.setInteractive(interactive); } catch (_err) {}
    }
  }

  function getHitRect() {
    const cur = capsule.getBoundingClientRect();
    let left = cur.left, top = cur.top, right = cur.right, bottom = cur.bottom;
    const target = mode === 'collapsed'
      ? { w: COLLAPSED_WIDTH, h: COLLAPSED_HEIGHT }
      : mode === 'notice'
        ? { w: NOTICE_WIDTH, h: NOTICE_HEIGHT }
        : { w: EXPANDED_WIDTH, h: EXPANDED_HEIGHT };
    const tx = (window.innerWidth - target.w) / 2;
    left = Math.min(left, tx);
    right = Math.max(right, tx + target.w);
    top = Math.min(top, CAPSULE_TOP);
    bottom = Math.max(bottom, CAPSULE_TOP + target.h);
    const pad = 3;
    return { left: left - pad, top: top - pad, right: right + pad, bottom: bottom + pad };
  }

  function pointInside(x, y) {
    const r = getHitRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  function scheduleCollapse() {
    if (!settings.autoCollapse || notice || mode === 'collapsed') return;
    if (collapseTimer) clearTimeout(collapseTimer);
    collapseTimer = setTimeout(function () {
      collapseTimer = 0;
      if (pointerInside || notice) return;
      if (settings.autoCollapse) setMode('collapsed');
    }, LEAVE_DELAY_MS);
  }

  function onPointerMove(x, y) {
    const inside = pointInside(x, y);
    if (inside) {
      if (!pointerInside) pointerInside = true;
      if (!interactive) setInteractive(true);
      if (suppressHoverUntilLeave) return;
      if (collapseTimer) {
        clearTimeout(collapseTimer);
        collapseTimer = 0;
      }
      if (!notice && mode === 'collapsed') setMode('expanded');
    } else {
      if (pointerInside) pointerInside = false;
      suppressHoverUntilLeave = false;
      if (interactive) setInteractive(false);
      scheduleCollapse();
    }
  }

  window.addEventListener('mousemove', function (event) {
    onPointerMove(event.clientX, event.clientY);
  }, { passive: true });

  document.addEventListener('mouseleave', function () {
    pointerInside = false;
    setInteractive(false);
    scheduleCollapse();
  });

  document.addEventListener('visibilitychange', function () {
    stage.classList.toggle('is-hidden', document.hidden);
    if (document.hidden) stopTicker();
    else {
      syncTicker();
      playEntrance();
    }
  });

  function openMain() {
    if (api && typeof api.showMain === 'function') {
      try { api.showMain(); } catch (_err) {}
    }
  }

  function sendCommand(name, payload) {
    if (!api || typeof api.command !== 'function') return;
    try { api.command(name, payload); } catch (_err) {}
  }

  coverBtn.addEventListener('click', openMain);
  titleBtn.addEventListener('click', openMain);
  openBtn.addEventListener('click', openMain);

  collapseBtn.addEventListener('click', function (event) {
    event.stopPropagation();
    clearNotice();
    updateSubline();
    suppressHoverUntilLeave = true;
    setMode('collapsed', true);
  });

  prevBtn.addEventListener('click', function () { if (state.hasTrack) sendCommand('prev'); });
  nextBtn.addEventListener('click', function () { if (state.hasTrack) sendCommand('next'); });
  toggleBtn.addEventListener('click', function () { if (state.hasTrack) sendCommand('toggle'); });
  favBtn.addEventListener('click', function () { if (state.hasTrack) sendCommand('toggleFavorite'); });

  function finishScrub(commit) {
    if (!scrubbing) return;
    scrubbing = false;
    progress.classList.remove('is-scrubbing');
    const ratio = Math.max(0, Math.min(1, (Number(progress.value) || 0) / 1000));
    if (commit && state.hasTrack && state.duration > 0) sendCommand('seekRatio', ratio);
    paintProgress(estimateTime());
    syncTicker();
  }

  progress.addEventListener('pointerdown', function () {
    if (!state.hasTrack || !(state.duration > 0)) return;
    scrubbing = true;
    progress.classList.add('is-scrubbing');
    stopTicker();
  });
  progress.addEventListener('input', function () {
    if (!state.hasTrack) return;
    scrubbing = true;
    paintProgress(estimateTime());
  });
  progress.addEventListener('change', function () { finishScrub(true); });
  progress.addEventListener('pointerup', function () { finishScrub(true); });
  progress.addEventListener('pointercancel', function () { finishScrub(false); });
  window.addEventListener('pointerup', function () { if (scrubbing) finishScrub(true); });

  if (api) {
    if (typeof api.onState === 'function') api.onState(renderState);
    if (typeof api.onSettings === 'function') api.onSettings(applySettings);
    if (typeof api.onEvent === 'function') api.onEvent(showNotice);
    if (typeof api.requestSettings === 'function') api.requestSettings();
    if (typeof api.requestState === 'function') api.requestState();
  }

  applySettings(settings);
  renderState(state);
  setMode('collapsed', true);
  requestAnimationFrame(function () {
    requestAnimationFrame(function () { playEntrance(); });
  });
})();
