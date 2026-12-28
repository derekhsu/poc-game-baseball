// 端對端測試：自己的網域使用的 Pages 網站，以本機模擬環境連同真正的 Worker 一起執行，不需要登入 Cloudflare。
// 遊戲規則與轉接層由其他測試檢查，這裡只檢查網頁、轉送連線與不該公開的路徑。
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const getFreePort = () => new Promise((resolve) => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

describe('Pages 網站', { timeout: 60000 }, () => {
  let child;
  let port;
  let state;

  before(async () => {
    // Pages 啟動時就讀取 _headers，所以要先建置
    execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'pipe' });
    port = await getFreePort();
    state = mkdtempSync(join(tmpdir(), 'wrangler-state-'));
    const args = ['pages', 'dev', '--cwd', 'pages', '-c', 'wrangler.jsonc', '-c', '../wrangler.jsonc', '--port', port, '--inspector-port', 0, '--persist-to', state];
    child = spawn(join(ROOT, 'node_modules/.bin/wrangler'), args, { cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    await new Promise((resolve, reject) => {
      const onData = (chunk) => {
        output += chunk;
        if (output.includes('Ready on')) resolve();
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.once('exit', () => reject(new Error(output)));
    });
  });

  after(async () => {
    const exited = new Promise((resolve) => { child.once('exit', resolve); });
    process.kill(-child.pid, 'SIGTERM'); // 連同 wrangler 開的子程序
    await exited;
    rmSync(state, { recursive: true, force: true });
  });

  const get = (path) => fetch(`http://127.0.0.1:${port}${path}`);

  const connect = () => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const queue = [];
    const waiters = [];
    ws.onerror = reject;
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.type === 'heartbeat') {
        ws.send(data);
        resolve({
          ws,
          send: (type, payload = {}) => ws.send(JSON.stringify({ type, ...payload })),
          // 略過其他訊息，只等指定的類型
          until: async (type) => {
            for (;;) {
              const next = queue.shift() ?? (await new Promise((res) => { waiters.push(res); }));
              if (next.type === type) return next;
            }
          },
        });
      } else if (waiters.length > 0) waiters.shift()(msg);
      else queue.push(msg);
    };
  });

  it('送出網頁與快取標頭，與 Worker 用的是同一份建置結果', async () => {
    const html = await (await get('/')).text();
    assert.equal(html, readFileSync(join(ROOT, '../client/dist/index.html'), 'utf8'));
    const [script] = html.match(/\/assets\/[^"]+\.js/);
    assert.match((await get(script)).headers.get('cache-control'), /immutable/);
    // Pages 找不到檔案時會送首頁（也是 200），所以要比對內容
    const model = Buffer.from(await (await get('/models/idle.fbx')).arrayBuffer());
    assert.ok(model.equals(readFileSync(join(ROOT, '../client/public/models/idle.fbx'))));
  });

  it('連線轉給遊戲的 Worker，兩人可以打一球', async () => {
    const [host, guest] = await Promise.all([connect(), connect()]);
    for (const player of [host, guest]) player.send('player:loaded');
    host.send('room:create');
    guest.send('room:join', { roomId: (await host.until('room:created')).roomId });
    await Promise.all([host, guest].map((player) => player.until('game:ready')));
    host.send('pitch:throw', { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
    await guest.until('pitch:incoming');
    guest.send('pitch:no_swing');
    for (const player of [host, guest]) assert.equal((await player.until('hit:result')).outcome, 'strike');
    guest.ws.close();
    await host.until('opponent:disconnected');
    host.ws.close();
  });

  it('揮棒紀錄的匯出路徑不轉送，/ws 只接受 WebSocket', async () => {
    const swings = await fetch(`http://127.0.0.1:${port}/swings`, { headers: { Authorization: 'Bearer any' } });
    assert.match(swings.headers.get('content-type'), /text\/html/); // Pages 找不到檔案時送首頁，沒有進到 Worker（會是 404 或 401）
    assert.equal((await get('/ws')).status, 426);
  });
});
