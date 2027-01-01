'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

function makeFixture(version = '0.1.1', overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vex-release-'));
  const dist = path.join(root, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const installer = `VexApp-Setup-${version}.exe`;
  const portable = `VexApp-${version}-portable.exe`;
  const blockmap = `${installer}.blockmap`;
  const installerBytes = Buffer.from('MZ fake installer bytes');
  const portableBytes = Buffer.from('MZ fake portable bytes');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version }));
  fs.writeFileSync(path.join(dist, installer), installerBytes);
  fs.writeFileSync(path.join(dist, portable), portableBytes);
  fs.writeFileSync(path.join(dist, blockmap), '{"version":"1"}');
  const sha512 = crypto.createHash('sha512').update(installerBytes).digest('base64');
  const latest = [
    `version: ${overrides.latestVersion || version}`,
    'files:',
    `  - url: ${installer}`,
    `    sha512: ${overrides.sha512 || sha512}`,
    `    size: ${overrides.size || installerBytes.length}`,
    `path: ${installer}`,
    `sha512: ${overrides.sha512 || sha512}`,
    "releaseDate: '2027-01-01T00:00:00.000Z'",
    ''
  ].join('\n');
  fs.writeFileSync(path.join(dist, 'latest.yml'), latest);
  return { root, dist, installer, portable, blockmap, sha512 };
}

test('verifyRelease 校验 latest.yml、blockmap、双 exe 并生成 SHA256SUMS.txt', async () => {
  const { verifyRelease, parseLatestYml } = await import('../scripts/verify-release.mjs');
  const fixture = makeFixture();
  try {
    const parsed = parseLatestYml(fs.readFileSync(path.join(fixture.dist, 'latest.yml'), 'utf8'));
    assert.equal(parsed.version, '0.1.1');
    assert.equal(parsed.path, fixture.installer);
    assert.equal(parsed.files.length, 1);
    assert.equal(parsed.files[0].url, fixture.installer);
    assert.equal(parsed.files[0].sha512, fixture.sha512);

    const result = verifyRelease({ root: fixture.root, distDir: fixture.dist });
    assert.equal(result.version, '0.1.1');
    assert.equal(result.installer, fixture.installer);
    assert.equal(result.portable, fixture.portable);
    assert.equal(result.blockmap, fixture.blockmap);
    assert.equal(result.sha512, fixture.sha512);
    assert.ok(result.sha256[fixture.installer]);
    assert.ok(result.sha256[fixture.portable]);
    const sums = fs.readFileSync(path.join(fixture.dist, 'SHA256SUMS.txt'), 'utf8');
    assert.match(sums, new RegExp(result.sha256[fixture.installer] + '  ' + fixture.installer.replace(/\./g, '\\.')));
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('verifyRelease 会拒绝版本不匹配或 sha512 不匹配的 latest.yml', async () => {
  const { verifyRelease } = await import('../scripts/verify-release.mjs');

  const wrongVersion = makeFixture('0.1.1', { latestVersion: '0.1.0' });
  try {
    assert.throws(() => verifyRelease({ root: wrongVersion.root, distDir: wrongVersion.dist }), /不匹配/);
  } finally {
    fs.rmSync(wrongVersion.root, { recursive: true, force: true });
  }

  const wrongHash = makeFixture('0.1.1', { sha512: 'AAAA' });
  try {
    assert.throws(() => verifyRelease({ root: wrongHash.root, distDir: wrongHash.dist }), /sha512/);
  } finally {
    fs.rmSync(wrongHash.root, { recursive: true, force: true });
  }
});
