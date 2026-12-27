// server/test/resilience.e2e.test.js
// 端對端測試：壞掉的輸入只影響送出它的那一條連線，伺服器與其他房間照常運作。

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { getFreePort, startServer, stopServer, connectClient } = require('./helpers/e2e');

const SUITE_TIMEOUT_MS = 20000;

// 建立房間並讓兩人加入，回傳雙方連線；雙方都已收到 game:ready
async function startMatch(url, clients) {
  const host = await connectClient(url, 'host');
  const guest = await connectClient(url, 'guest');
  clients.push(host, guest);
  for (const client of [host, guest]) client.send('player:loaded');
  host.send('room:create');
  const { roomId } = await host.next();
  guest.send('room:join', { roomId });
  assert.equal((await waitFor(host, 'game:ready')).type, 'game:ready');
  assert.equal((await waitFor(guest, 'game:ready')).type, 'game:ready');
  return { host, guest };
}

// 取到指定 type 為止（之前的訊息略過）；一直沒有就由 next() 逾時
async function waitFor(client, type) {
  let msg;
  do msg = await client.next(); while (msg.type !== type);
  return msg;
}

describe('端對端：壞掉的輸入', { timeout: SUITE_TIMEOUT_MS }, () => {
  let server;
  const clients = [];

  before(async () => {
    server = await startServer(await getFreePort());
  });

  after(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await stopServer(server?.child);
  });

  const BAD_INPUTS = {
    // 保留位元與未定義的 opcode：ws 會在連線上觸發 error 事件
    '不合法的訊框': (ws) => ws._socket.write(Buffer.from([0xff, 0x80, 0, 0, 0, 0])),
    '過大的訊息': (ws) => ws.send('x'.repeat(200 * 1024)),
    '不是 JSON': (ws) => ws.send('{oops'),
    'null': (ws) => ws.send('null'),
    '數字': (ws) => ws.send('5'),
    '陣列': (ws) => ws.send('[]'),
  };

  for (const [name, sendBad] of Object.entries(BAD_INPUTS)) {
    it(`${name}：那條連線關閉、對手收到通知，其他房間照常進行`, async () => {
      const other = await startMatch(server.url, clients);
      const { host, guest } = await startMatch(server.url, clients);
      host.raw.on('error', () => {});

      sendBad(host.raw);

      assert.deepEqual(await guest.next(), { type: 'opponent:disconnected' });
      await host.closed;
      assert.equal(server.child.exitCode, null);
      other.host.send('pitch:throw', { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
      assert.equal((await other.guest.next()).type, 'pitch:incoming');
    });
  }

  it('不認得的 type 只是忽略，連線照常使用', async () => {
    const { host, guest } = await startMatch(server.url, clients);
    for (const type of ['nope', null, {}, 'toString']) host.send(type);
    host.send('pitch:throw', { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
    assert.equal((await guest.next()).type, 'pitch:incoming');
  });
});

describe('端對端：斷網與停止服務', { timeout: SUITE_TIMEOUT_MS }, () => {
  const clients = [];
  let server;

  after(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await stopServer(server?.child);
  });

  it('連線凍結（沒有關閉訊號）時通知對手；SIGTERM 正常關閉並以 0 結束', async () => {
    server = await startServer(await getFreePort(), { HEARTBEAT_MS: '100' });
    const { host, guest } = await startMatch(server.url, clients);

    host.raw._socket.pause(); // 不再讀取，也就不會回覆心跳
    assert.deepEqual(await guest.next(), { type: 'opponent:disconnected' });

    const exited = new Promise((resolve) => { server.child.once('exit', (code, signal) => resolve({ code, signal })); });
    server.child.kill('SIGTERM');
    assert.deepEqual(await guest.closed, { code: 4004, reason: 'server_shutdown' });
    assert.deepEqual(await exited, { code: 0, signal: null });
  });
});
