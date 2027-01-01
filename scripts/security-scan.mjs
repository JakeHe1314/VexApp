import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist']);
const SKIP_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.exe', '.dll', '.zip', '.gz', '.tgz',
  '.mp3', '.wav', '.woff', '.woff2', '.ttf', '.otf'
]);
const FORBIDDEN_FILES = [
  /^\.env(\..+)?$/i,
  /\.(pem|key|p12|pfx|jks)$/i,
  /^id_(rsa|ed25519|ecdsa)$/i,
  /\.(log|sqlite|db)$/i,
  /^\.DS_Store$/,
  /^Thumbs\.db$/i
];
const SECRET_PATTERNS = [
  { name: 'github-token', re: /gh[pousr]_[A-Za-z0-9]{20,}/ },
  { name: 'github-pat', re: /github_pat_[A-Za-z0-9_]{20,}/ },
  { name: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'aws-key', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'slack-token', re: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{20,}/ }
];
const LOCAL_PATH_PATTERNS = [
  { name: 'windows-user-path', re: /C:\\Users\\[^\s"'<>]+/i },
  { name: 'unix-home-path', re: /\/home\/[A-Za-z0-9._-]+\// },
  { name: 'mac-user-path', re: /\/Users\/[A-Za-z0-9._-]+\// }
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

export function scanRepository(root) {
  const selfScript = path.resolve(root, 'scripts', 'security-scan.mjs');
  const problems = [];
  for (const file of walk(root)) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const base = path.basename(file);
    if (file === selfScript) continue;
    if (FORBIDDEN_FILES.some((re) => re.test(base))) {
      problems.push({ file: rel, reason: 'forbidden-file' });
      continue;
    }
    if (SKIP_EXT.has(path.extname(base).toLowerCase())) continue;
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (_err) {
      continue;
    }
    if (text.includes('\u0000')) continue;
    for (const rule of SECRET_PATTERNS) {
      if (rule.re.test(text)) problems.push({ file: rel, reason: rule.name });
    }
    for (const rule of LOCAL_PATH_PATTERNS) {
      if (rule.re.test(text)) problems.push({ file: rel, reason: rule.name });
    }
  }
  return problems;
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const problems = scanRepository(root);
  if (problems.length) {
    for (const item of problems) console.error(`[security-scan] ${item.file}: ${item.reason}`);
    process.exit(1);
  }
  console.log('[security-scan] OK 未发现密钥、本地绝对路径或调试文件');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
