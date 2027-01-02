'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeLyricId,
  hasTimedLyric,
  createLyricFetcher
} = require('../lib/lyrics.cjs');

const LRC = '[00:30.60]我没转身\n[00:31.71]一直走一直梦\n[00:33.69]一直疯一直没停留';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    }
  };
}

test('歌词 ID 只允许纯数字，时间轴检测识别 LRC / YRC 标签', () => {
  assert.equal(sanitizeLyricId('1456890009'), '1456890009');
  assert.equal(sanitizeLyricId(' 1456890009 '), '1456890009');
  assert.equal(sanitizeLyricId('../1456890009'), '');
  assert.equal(sanitizeLyricId('1456890009&x=1'), '');
  assert.equal(sanitizeLyricId(''), '');
  assert.equal(hasTimedLyric(LRC), true);
  assert.equal(hasTimedLyric('[00:12.345]逐字歌词'), true);
  assert.equal(hasTimedLyric('只有纯文本没有时间轴'), false);
  assert.equal(hasTimedLyric(''), false);
});

test('优先走网易云官方歌词接口，带时间轴时缓存结果不再重复请求', async () => {
  const calls = [];
  const fetcher = createLyricFetcher({
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ code: 200, lrc: { lyric: LRC }, tlyric: { lyric: '' } });
    }
  });
  const first = await fetcher.fetchLyric('1456890009');
  assert.equal(first.ok, true);
  assert.equal(first.source, 'netease');
  assert.match(first.lrc, /一直疯一直没停留/);
  assert.equal(first.tlyric, '');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /music\.163\.com\/api\/song\/lyric\?id=1456890009/);
  assert.match(calls[0].init.headers.Referer, /music\.163\.com/);
  assert.ok(calls[0].init.signal, '需要带 AbortController 超时信号');

  const second = await fetcher.fetchLyric('1456890009');
  assert.deepEqual(second, first);
  assert.equal(calls.length, 1, '命中缓存后不应再次请求');
});

test('官方接口成功但没有时间轴（纯音乐）时返回 ok + 空歌词，不误判为网络失败', async () => {
  let called = 0;
  const fetcher = createLyricFetcher({
    fetchImpl: async () => {
      called += 1;
      return jsonResponse({ code: 200, lrc: { lyric: '' }, tlyric: { lyric: '' } });
    }
  });
  const result = await fetcher.fetchLyric('2038191895');
  assert.equal(result.ok, true);
  assert.equal(result.lrc, '');
  assert.equal(called, 1, '官方接口正常响应时不需要再打备用接口');
});

test('官方接口失败时回退到备用接口，两者都失败返回 network 错误', async () => {
  const urls = [];
  const fetcher = createLyricFetcher({
    fetchImpl: async (url) => {
      urls.push(url);
      if (url.includes('music.163.com')) return jsonResponse({}, 503);
      return jsonResponse({ data: { lrc: LRC, yrc: '' } });
    }
  });
  const result = await fetcher.fetchLyric('1456890009');
  assert.equal(result.ok, true);
  assert.equal(result.source, 'vkeys');
  assert.equal(urls.length, 2);

  const failing = createLyricFetcher({
    fetchImpl: async () => {
      throw new Error('ECONNRESET');
    }
  });
  const failed = await failing.fetchLyric('1456890009');
  assert.equal(failed.ok, false);
  assert.equal(failed.error, 'network');
});

test('非法 ID 不发请求', async () => {
  let called = 0;
  const fetcher = createLyricFetcher({
    fetchImpl: async () => {
      called += 1;
      return jsonResponse({});
    }
  });
  const result = await fetcher.fetchLyric('abc');
  assert.equal(result.ok, false);
  assert.equal(result.error, 'invalid-id');
  assert.equal(called, 0);
});
