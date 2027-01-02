'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const web = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');

test('APP 搜歌优先走内置云端接口并保留 vkeys 降级', () => {
  assert.match(web, /var CLOUD_API = 'https:\/\/vexmusic-api\.netlify\.app\/api';/);
  assert.match(web, /fetchJsonTimeout\(CLOUD_API \+ '\/cloudsearch\?keywords='/);
  assert.match(web, /fetchCloudSearch\(q\)\.catch\(function\(\)\{ return fetchVkeysSearch\(q\); \}\)/);
  assert.match(web, /搜索失败：搜歌服务暂时连不上，请稍后再试/);
  assert.doesNotMatch(web, /fetch\(SEARCH_API \+ encodeURIComponent\(q\) \+ '&limit=12'\)/);
});

test('APP 歌词优先走主进程 / 云端接口并保留降级', () => {
  assert.match(web, /function rawLyricCloud\(id\)/);
  assert.match(web, /vexmusic-api\.netlify\.app\/api\/lyric\?id=/);
  assert.match(web, /function rawLyricVkeys\(id\)/);
  assert.match(web, /fetchJsonTimeout\(CLOUD_API \+ '\/lyric\?id='/);
});
