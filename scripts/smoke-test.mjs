import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const userDataDir = mkdtempSync(join(tmpdir(), 'vexapp-smoke-'));

const electronArgs = ['.', '--smoke-test', '--no-sandbox', `--user-data-dir=${userDataDir}`];
const useXvfb = process.platform === 'linux' && !process.env.DISPLAY;
const command = useXvfb ? 'xvfb-run' : electronPath;
const args = useXvfb
  ? ['-a', '-s', '-screen 0 1440x900x24', electronPath, ...electronArgs]
  : electronArgs;

const result = spawnSync(command, args, {
  cwd: root,
  encoding: 'utf8',
  timeout: 60000,
  env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' }
});

rmSync(userDataDir, { recursive: true, force: true });

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

const match = String(result.stdout || '').match(/VEXAPP_SMOKE (\{.*\})/);
let payload = null;
try {
  payload = match ? JSON.parse(match[1]) : null;
} catch (_err) {
  payload = null;
}

if (result.error) {
  console.error('[smoke] 启动 Electron 失败:', result.error.message);
  process.exit(1);
}
if (!payload || result.status !== 0) {
  console.error(`[smoke] 失败：exit=${result.status} signal=${result.signal || ''}`);
  process.exit(1);
}
if (!payload.ok) {
  console.error('[smoke] 页面或桌面窗口未通过自检:', payload);
  process.exit(1);
}
console.log('[smoke] PASS', JSON.stringify(payload));
