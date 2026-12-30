// 以本機模擬環境啟動 wrangler 的輔助程式。
// wrangler 會載入設定檔旁邊的 .dev.vars，cloudflare/ 的那一份是真的密鑰；pages dev 又不理會 --env-file。
// 所以把設定檔複製到暫存資料夾（路徑改成絕對路徑），旁邊放測試自己的假 .dev.vars。
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export const getFreePort = () => new Promise((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

/** 只處理 // 註解；字串裡的 //（例如網址）要保留 */
export const readJsonc = (path) =>
  JSON.parse(readFileSync(path, 'utf8').replace(/("(?:\\.|[^"\\])*")|\/\/.*$/gm, (_, string) => string ?? ''));

function writeConfigs(dir, env) {
  const absolute = (path, base = ROOT) => resolvePath(base, path);
  const worker = readJsonc(join(ROOT, 'wrangler.jsonc'));
  delete worker.$schema;
  worker.main = absolute(worker.main);
  worker.assets.directory = absolute(worker.assets.directory);
  worker.build = { ...worker.build, cwd: ROOT, watch_dir: absolute(worker.build.watch_dir) };
  writeFileSync(join(dir, 'wrangler.jsonc'), JSON.stringify(worker));
  writeFileSync(join(dir, '.dev.vars'), Object.entries(env).map(([name, value]) => `${name}=${value}\n`).join(''));

  mkdirSync(join(dir, 'pages'));
  const pages = readJsonc(join(ROOT, 'pages/wrangler.jsonc'));
  delete pages.$schema;
  pages.pages_build_output_dir = absolute(pages.pages_build_output_dir, join(ROOT, 'pages'));
  writeFileSync(join(dir, 'pages/wrangler.jsonc'), JSON.stringify(pages));
  cpSync(join(ROOT, 'pages/functions'), join(dir, 'pages/functions'), { recursive: true });
}

/**
 * @param {'dev' | 'pages' | string[]} mode 'dev' 是 Worker，'pages' 是 Pages 網站連同 Worker；
 *   陣列是另一個不需要上述設定檔的 wrangler 指令
 * @param {object} [options]
 * @param {number} [options.port]
 * @param {Record<string, string | number>} [options.env] 假的 .dev.vars，會覆寫 wrangler.jsonc 的 vars
 * @param {string} [options.state] 資料庫的資料夾；重新啟動要讀回同一份時指定，由呼叫端刪除
 * @returns {Promise<{ port: number, output: () => string, stop: () => Promise<void> }>}
 */
export async function startWrangler(mode, { port, env = {}, state } = {}) {
  port ??= await getFreePort();
  const dir = mkdtempSync(join(tmpdir(), 'wrangler-test-'));
  writeConfigs(dir, env);
  const config = join(dir, 'wrangler.jsonc');
  const command = {
    dev: ['dev', '-c', config],
    pages: ['pages', 'dev', '--cwd', join(dir, 'pages'), '-c', 'wrangler.jsonc', '-c', config],
  }[mode] ?? mode;
  const args = [...command, '--port', port, '--inspector-port', 0, '--persist-to', state ?? join(dir, 'state')];
  const child = spawn(join(ROOT, 'node_modules/.bin/wrangler'), args, {
    cwd: dir, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const exited = new Promise((resolve) => { child.once('exit', resolve); });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid, 'SIGTERM'); // 連同 wrangler 開的子程序
    await exited;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  };
  await new Promise((resolve, reject) => {
    const onData = (chunk) => {
      output += chunk;
      if (output.includes('Ready on')) resolve();
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    exited.then(() => reject(new Error(output)));
  });
  // 守門：讀到暫存資料夾以外的 .dev.vars 就停下來
  const loaded = [...output.matchAll(/secrets defined in (\S+)/g)].map(([, path]) => path);
  if (loaded.some((path) => !resolvePath(dir, path).includes('wrangler-test-') && !resolvePath(dir, 'pages', path).includes('wrangler-test-'))) {
    await stop();
    throw new Error('wrangler 載入了測試以外的 .dev.vars');
  }
  return { port, output: () => output, stop };
}
