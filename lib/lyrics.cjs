'use strict';

const LYRIC_ID_RE = /^\d{1,20}$/;
const TIMED_LYRIC_RE = /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sanitizeLyricId(value) {
  const id = String(value == null ? '' : value).trim();
  return LYRIC_ID_RE.test(id) ? id : '';
}

function hasTimedLyric(text) {
  return TIMED_LYRIC_RE.test(String(text || ''));
}

async function requestJson(fetchImpl, url, headers, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers,
      redirect: 'follow',
      signal: controller.signal
    });
    if (!res || !res.ok) {
      const err = new Error('HTTP ' + (res ? res.status : 'unknown'));
      err.code = 'http';
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function normalizeLrc(value) {
  return typeof value === 'string' ? value : '';
}

function normalizeYrc(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * 在线歌词兜底抓取：只在主进程调用，不受渲染层 CORS 限制。
 * 1) 网易云官方歌词接口（公开、无需登录，直接返回带时间轴的 LRC）
 * 2) api.vkeys.cn 备用（官方接口网络失败时才尝试）
 * 接口正常返回但没有时间轴（真纯音乐 / 只有制作名单）时返回 ok:true + 空 lrc，
 * 由渲染层显示“纯音乐 · 请欣赏”；网络失败返回 ok:false，渲染层显示重试而不是误报纯音乐。
 */
function createLyricFetcher(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 6500;
  const backupTimeoutMs = Math.min(timeoutMs, 4500);
  const cache = new Map();

  async function fetchFromNetease(id) {
    const url = `https://music.163.com/api/song/lyric?id=${encodeURIComponent(id)}&lv=1&kv=1&tv=-1`;
    const json = await requestJson(fetchImpl, url, {
      'User-Agent': USER_AGENT,
      Accept: 'application/json,text/plain,*/*',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      Referer: 'https://music.163.com/'
    }, timeoutMs);
    if (!json || (json.code !== undefined && json.code !== 200)) {
      const err = new Error('netease code ' + (json && json.code));
      err.code = 'upstream';
      throw err;
    }
    const lrc = normalizeLrc(json.lrc && json.lrc.lyric);
    const tlyric = normalizeLrc(json.tlyric && json.tlyric.lyric);
    const yrc = normalizeYrc(json.yrc && json.yrc.lyric);
    if (!hasTimedLyric(lrc) && !hasTimedLyric(yrc)) {
      return { ok: true, lrc: '', tlyric: '', yrc: '', source: 'netease' };
    }
    return {
      ok: true,
      lrc,
      tlyric: hasTimedLyric(tlyric) ? tlyric : '',
      yrc: hasTimedLyric(yrc) ? yrc : '',
      source: 'netease'
    };
  }

  async function fetchFromVkeys(id) {
    const url = `https://api.vkeys.cn/v2/music/netease/lyric?id=${encodeURIComponent(id)}`;
    const json = await requestJson(fetchImpl, url, {
      'User-Agent': USER_AGENT,
      Accept: 'application/json,text/plain,*/*',
      'Accept-Language': 'zh-CN,zh;q=0.9'
    }, backupTimeoutMs);
    const data = json && json.data;
    if (!data) {
      const err = new Error('vkeys empty payload');
      err.code = 'upstream';
      throw err;
    }
    const lrc = normalizeLrc(data.lrc || data.lyric);
    const yrc = normalizeYrc(data.yrc);
    if (!hasTimedLyric(lrc) && !hasTimedLyric(yrc)) {
      return { ok: true, lrc: '', tlyric: '', yrc: '', source: 'vkeys' };
    }
    return { ok: true, lrc, tlyric: '', yrc, source: 'vkeys' };
  }

  async function fetchLyric(rawId) {
    const id = sanitizeLyricId(rawId);
    if (!id) return { ok: false, error: 'invalid-id' };
    if (cache.has(id)) return Object.assign({}, cache.get(id));

    let neteaseError = null;
    try {
      const result = await fetchFromNetease(id);
      if (result.lrc || result.yrc) cache.set(id, result);
      return Object.assign({}, result);
    } catch (err) {
      neteaseError = err;
    }

    // 官方接口没返回可用时间轴（但请求成功）时不会是网络错误，上面已直接返回；
    // 走到这里说明官方接口请求失败，换备用接口再试一次。
    try {
      const result = await fetchFromVkeys(id);
      if (result.lrc || result.yrc) cache.set(id, result);
      return Object.assign({}, result);
    } catch (err) {
      return { ok: false, error: 'network', detail: String((neteaseError && neteaseError.message) || err.message || '') };
    }
  }

  return {
    fetchLyric,
    clearCache() {
      cache.clear();
    }
  };
}

module.exports = {
  sanitizeLyricId,
  hasTimedLyric,
  createLyricFetcher
};
