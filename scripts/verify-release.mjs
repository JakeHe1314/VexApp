import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

function unquote(value) {
  const s = String(value || '').trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1);
  }
  return s;
}

export function parseLatestYml(text) {
  const result = { version: '', path: '', sha512: '', files: [] };
  let current = null;
  let inFiles = false;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line) continue;
    if (!/^\s/.test(line)) {
      inFiles = false;
      const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (!m) continue;
      const [, key, value] = m;
      if (key === 'files') { inFiles = true; continue; }
      if (key === 'version') result.version = unquote(value);
      else if (key === 'path') result.path = unquote(value);
      else if (key === 'sha512') result.sha512 = unquote(value);
      continue;
    }
    if (!inFiles) continue;
    const trimmed = line.trim();
    if (trimmed.startsWith('- ')) {
      current = { url: '', sha512: '', size: 0 };
      result.files.push(current);
      const rest = trimmed.slice(2);
      const m = rest.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (m && m[1] === 'url') current.url = unquote(m[2]);
      continue;
    }
    if (!current) continue;
    const m = trimmed.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!m) continue;
    if (m[1] === 'url') current.url = unquote(m[2]);
    else if (m[1] === 'sha512') current.sha512 = unquote(m[2]);
    else if (m[1] === 'size') current.size = Number(unquote(m[2]));
  }
  return result;
}

function sha512Base64(file) {
  return crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64');
}

function sha256Hex(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function statSize(file) {
  return fs.statSync(file).size;
}

export function verifyRelease(options = {}) {
  const root = options.root || process.cwd();
  const distDir = path.resolve(root, options.distDir || 'dist');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const version = String(options.version || pkg.version || '').trim();
  if (!version) throw new Error('package.json 缺少 version');

  const installerName = `VexApp-Setup-${version}.exe`;
  const portableName = `VexApp-${version}-portable.exe`;
  const blockmapName = `${installerName}.blockmap`;
  const latestPath = path.join(distDir, 'latest.yml');
  if (!fs.existsSync(latestPath)) throw new Error(`缺少 ${path.relative(root, latestPath)}`);
  const latest = parseLatestYml(fs.readFileSync(latestPath, 'utf8'));

  if (latest.version !== version) {
    throw new Error(`latest.yml 版本 ${latest.version || '(空)'} 与 package.json ${version} 不匹配`);
  }

  const files = latest.files || [];
  const installerEntry = files.find((f) => f.url === installerName) || files[0];
  if (!installerEntry) throw new Error('latest.yml 的 files 为空');
  if (installerEntry.url !== installerName) {
    throw new Error(`latest.yml 指向 ${installerEntry.url}，期望 ${installerName}`);
  }
  if (latest.path && latest.path !== installerName) {
    throw new Error(`latest.yml path=${latest.path}，期望 ${installerName}`);
  }

  const installerPath = path.join(distDir, installerName);
  const portablePath = path.join(distDir, portableName);
  const blockmapPath = path.join(distDir, blockmapName);
  for (const [label, file] of [['安装版', installerPath], ['便携版', portablePath], ['blockmap', blockmapPath]]) {
    if (!fs.existsSync(file)) throw new Error(`缺少${label}：${path.basename(file)}`);
    if (statSize(file) <= 0) throw new Error(`${label}是空文件：${path.basename(file)}`);
  }

  const actualSha512 = sha512Base64(installerPath);
  if (installerEntry.sha512 && installerEntry.sha512 !== actualSha512) {
    throw new Error('latest.yml files[].sha512 与实际安装包不匹配');
  }
  if (latest.sha512 && latest.sha512 !== actualSha512) {
    throw new Error('latest.yml 顶层 sha512 与实际安装包不匹配');
  }
  if (installerEntry.size && installerEntry.size !== statSize(installerPath)) {
    throw new Error(`latest.yml size=${installerEntry.size}，实际=${statSize(installerPath)}`);
  }

  const exes = fs.readdirSync(distDir).filter((name) => name.toLowerCase().endsWith('.exe')).sort();
  const expectedExes = [portableName, installerName].sort();
  if (exes.length !== expectedExes.length || exes.some((name, i) => name !== expectedExes[i])) {
    throw new Error(`dist 里的 exe 资产不匹配：实际 ${exes.join(', ') || '(无)'}，期望 ${expectedExes.join(', ')}`);
  }

  const sums = {};
  const sumLines = [];
  for (const name of expectedExes) {
    const hex = sha256Hex(path.join(distDir, name));
    sums[name] = hex;
    sumLines.push(`${hex}  ${name}`);
  }

  let sumsPath = '';
  if (options.writeSums !== false) {
    sumsPath = path.join(distDir, 'SHA256SUMS.txt');
    fs.writeFileSync(sumsPath, sumLines.join('\n') + '\n', 'utf8');
  }

  return {
    version,
    installer: installerName,
    portable: portableName,
    blockmap: blockmapName,
    installerSize: statSize(installerPath),
    portableSize: statSize(portablePath),
    sha512: actualSha512,
    sha256: sums,
    sha256Sums: sumsPath ? path.basename(sumsPath) : ''
  };
}

function main() {
  const args = process.argv.slice(2);
  let distDir = 'dist';
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dist' && args[i + 1]) { distDir = args[i + 1]; i += 1; }
  }
  const result = verifyRelease({ distDir, writeSums: true });
  console.log('[verify-release] OK ' + JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main();
  } catch (err) {
    console.error('[verify-release] FAIL ' + ((err && err.message) || err));
    process.exit(1);
  }
}
