// 端對端測試：以 wrangler 的本機模擬環境執行真正的 Worker 與 Durable Object，不需要登入 Cloudflare。
// 規則與房間的細節由 server/test 檢查，這裡只檢查轉接層、上限、心跳與揮棒紀錄。
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const KEY = 'local-test-key';
const VARS = { EXPORT_KEY: KEY, HEARTBEAT_MS: 300, MAX_CONNECTIONS: 6, MAX_ROOMS: 2, MESSAGE_BURST: 30, ROOM_LIST_PUSH_MS: 100, SWING_LOG_MAX_ROWS: 3 };
const PITCH = { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };

const getFreePort = () => new Promise((resolve) => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

describe('Cloudflare 本機模擬', { timeout: 60000 }, () => {
  let child;
  let port;
  let state;
  let open = [];

  before(async () => {
    port = await getFreePort();
    state = mkdtempSync(join(tmpdir(), 'wrangler-state-'));
    const vars = Object.entries(VARS).flatMap(([name, value]) => ['--var', `${name}:${value}`]);
    child = spawn(join(ROOT, 'node_modules/.bin/wrangler'), ['dev', '--port', port, '--inspector-port', 0, '--persist-to', state, ...vars], {
      cwd: ROOT, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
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

  // 收到第一則心跳才算連上；replies 為 false 時不回覆心跳，等同斷網
  const connect = ({ replies = true } = {}) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const queue = [];
    const waiters = [];
    const client = {
      ws,
      lists: [], // 公開房間列表隨時會到，另外收著，不參與順序的比對
      send: (type, payload = {}) => ws.send(JSON.stringify({ type, ...payload })),
      next: () => (queue.length > 0 ? Promise.resolve(queue.shift()) : new Promise((res) => { waiters.push(res); })),
      closed: new Promise((res) => { ws.onclose = ({ code, reason }) => res({ code, reason }); }),
    };
    open.push(client);
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.type === 'heartbeat') {
        if (replies) ws.send(data);
        resolve(client);
      } else if (msg.type === 'room:list') client.lists.push(msg);
      else if (waiters.length > 0) waiters.shift()(msg);
      else queue.push(msg);
    };
    client.closed.then(reject);
  });

  const closeAll = async () => {
    for (const { ws } of open) ws.close();
    await Promise.all(open.map(({ closed }) => closed));
    open = [];
  };

  const startMatch = async (guestOptions) => {
    const [host, guest] = await Promise.all([connect(), connect(guestOptions)]);
    for (const client of [host, guest]) client.send('player:loaded');
    host.send('room:create');
    const { roomId } = await host.next();
    guest.send('room:join', { roomId });
    for (const client of [host, guest]) assert.equal((await client.next()).type, 'game:ready');
    return { host, guest, roomId };
  };

  it('打一球並得到判定；紀錄可用金鑰匯出、不含房間代碼、有筆數上限', async () => {
    const { host, guest, roomId } = await startMatch();
    for (const swing of [{ timing: 1, directionX: 0, directionY: 0, power: 0 }, null, null, null]) {
      host.send('pitch:throw', PITCH);
      assert.equal((await guest.next()).type, 'pitch:incoming');
      if (swing) guest.send('swing:attempt', swing);
      else guest.send('pitch:no_swing');
      assert.equal((await guest.next()).outcome, swing ? 'hit' : 'strike');
      assert.equal((await guest.next()).type, 'count:update');
    }

    const url = `http://127.0.0.1:${port}/swings`;
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
    const text = await (await fetch(url, { headers: { Authorization: `Bearer ${KEY}` } })).text();
    const records = text.trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(records.map((r) => [r.outcome, r.swung]), [['hit', true], ['strike', false], ['strike', false]]);
    assert.ok(!text.includes(roomId));
    await closeAll();
  });

  it('壞掉的輸入只影響那條連線', async () => {
    const sendBadFrame = async (roomId) => {
      const socket = net.connect(port, '127.0.0.1');
      socket.on('error', () => {});
      socket.write('GET /ws HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
      await new Promise((resolve) => { socket.once('data', resolve); });
      const body = Buffer.from(JSON.stringify({ type: 'room:join', roomId }));
      socket.write(Buffer.concat([Buffer.from([0x81, 0x80 | body.length, 0, 0, 0, 0]), body])); // 遮罩為 0 的文字訊框
      return () => socket.write(Buffer.from([0xff, 0x80, 0, 0, 0, 0]));
    };

    const other = await startMatch();
    const host = await connect();
    host.send('room:create');
    const breakIt = await sendBadFrame((await host.next()).roomId);
    assert.equal((await host.next()).type, 'room:loading');
    breakIt();
    assert.equal((await host.next()).type, 'room:waiting'); // 還沒投球，房間保留

    for (const bad of ['{oops', 'null', '5', '[]', 'x'.repeat(5000)]) {
      const client = await connect();
      client.ws.send(bad);
      assert.deepEqual(await client.closed, { code: 4000, reason: 'bad_message' });
    }
    other.host.send('pitch:throw', PITCH);
    assert.equal((await other.guest.next()).type, 'pitch:incoming');
    await closeAll();
  });

  it('沒有回覆心跳（斷網）時通知對手，並關閉那條連線', async () => {
    const { host, guest } = await startMatch({ replies: false });
    assert.equal((await host.next()).type, 'room:waiting');
    // 只是停頓過久、網路其實還通的一方也要知道，否則會停在「已連上」卻沒有任何回應
    const timeout = new Promise((resolve) => { setTimeout(resolve, 2000, '沒有關閉'); });
    assert.notEqual(await Promise.race([guest.closed, timeout]), '沒有關閉');
    await closeAll();
  });

  it('觀戰者用另一組代碼進場、收到與玩家相同的結果，離線後比賽照常', async () => {
    const [host, guest, spectator] = await Promise.all([connect(), connect(), connect()]);
    for (const client of [host, guest]) client.send('player:loaded');
    host.send('room:create');
    const { roomId } = await host.next();
    host.send('room:set_spectating', { enabled: true });
    const { watchId } = await host.next();
    spectator.send('room:spectate', { watchId });
    assert.equal((await spectator.next()).state, 'waiting');
    assert.equal((await host.next()).watching, 1);

    guest.send('room:join', { roomId });
    assert.equal((await spectator.next()).state, 'pitcher_turn');
    for (const client of [host, guest]) {
      assert.equal((await client.next()).type, 'game:ready');
      assert.equal((await client.next()).type, 'room:spectating');
    }
    host.send('pitch:throw', PITCH);
    assert.equal((await guest.next()).type, 'pitch:incoming');
    assert.deepEqual(await spectator.next(), { type: 'pitch:incoming', ...PITCH });
    guest.send('pitch:no_swing');
    assert.deepEqual(await spectator.next(), await guest.next());
    assert.deepEqual(await spectator.next(), await guest.next());

    spectator.ws.close();
    assert.equal((await guest.next()).watching, 0);
    host.send('pitch:throw', PITCH);
    assert.equal((await guest.next()).type, 'pitch:incoming');
    await closeAll();
  });

  // 依序讀到指定種類的訊息為止
  const until = async (client, type) => {
    for (;;) {
      const msg = await client.next();
      if (msg.type === type) return msg;
    }
  };

  // 好球帶中央、不揮棒：上下半局各九球
  const playOut = async (host, guest) => {
    for (const [pitcher, batter] of [[host, guest], [guest, host]]) {
      for (let i = 0; i < 9; i += 1) {
        pitcher.send('pitch:throw', PITCH);
        await until(batter, 'pitch:incoming');
        batter.send('pitch:no_swing');
        await until(pitcher, 'count:update');
      }
    }
    for (const client of [host, guest]) await until(client, 'game:over');
  };

  it('暱稱出現在公開列表與開賽訊息，不寫進揮棒紀錄', async () => {
    const [host, guest, visitor] = await Promise.all([connect(), connect(), connect()]);
    host.send('player:set_name', { name: ' 阿\u200b明 ' });
    for (const client of [host, guest]) client.send('player:loaded');
    host.send('room:create');
    const { roomId } = await host.next();
    host.send('room:set_public', { enabled: true });
    await host.next();
    await new Promise((resolve) => { setTimeout(resolve, 300); }); // ROOM_LIST_PUSH_MS 是 100
    assert.deepEqual(visitor.lists.at(-1).waiting.map((r) => r.name), ['阿明']);

    guest.send('player:set_name', { name: '小華' });
    guest.send('room:join', { roomId });
    for (const client of [host, guest]) assert.deepEqual((await client.next()).names, { host: '阿明', guest: '小華' });

    host.send('pitch:throw', PITCH);
    await until(guest, 'pitch:incoming');
    guest.send('swing:attempt', { timing: 1, directionX: 0, directionY: 0, power: 0 });
    await until(guest, 'count:update');
    const text = await (await fetch(`http://127.0.0.1:${port}/swings`, { headers: { Authorization: `Bearer ${KEY}` } })).text();
    assert.ok(text.trim() !== '' && !/阿明|小華/.test(text));
    await closeAll();
  });

  it('打完後對手離開，另一方收到 finished', async () => {
    const { host, guest } = await startMatch();
    await playOut(host, guest);
    guest.ws.close();
    assert.deepEqual(await host.next(), { type: 'opponent:disconnected', finished: true });
    await closeAll();
  });

  it('第一球前對手離開：房主回到等待，下一個人可以用原本的代碼加入', async () => {
    const { host, guest, roomId } = await startMatch();
    guest.ws.close();
    assert.deepEqual(await host.next(), { type: 'room:waiting', role: 'pitcher', seat: 'host' });
    assert.deepEqual(await host.next(), { type: 'room:public', enabled: false });
    const next = await connect();
    next.send('player:loaded');
    next.send('room:join', { roomId });
    for (const client of [host, next]) assert.equal((await client.next()).type, 'game:ready');
    await closeAll();
  });

  it('打完後雙方再來一局', async () => {
    const { host, guest } = await startMatch();
    await playOut(host, guest);

    guest.send('room:rematch');
    assert.deepEqual(await guest.next(), { type: 'room:rematch', you: true, opponent: false });
    assert.deepEqual(await host.next(), { type: 'room:rematch', you: false, opponent: true });
    host.send('room:rematch');
    assert.deepEqual(await host.next(), { type: 'game:ready', role: 'pitcher', seat: 'host', names: { host: null, guest: null } });
    assert.deepEqual(await guest.next(), { type: 'game:ready', role: 'batter', seat: 'guest', names: { host: null, guest: null } });
    host.send('pitch:throw', PITCH);
    await until(guest, 'pitch:incoming');
    guest.send('pitch:no_swing');
    assert.deepEqual((await until(guest, 'count:update')).score, { host: 0, guest: 0 });
    await closeAll();
  });

  it('公開房間推送給在首頁的人，以列表代碼加入', async () => {
    const [host, guest] = await Promise.all([connect(), connect()]);
    const listed = async (count) => {
      const deadline = Date.now() + 3000;
      while (guest.lists.at(-1)?.waiting.length !== count) {
        assert.ok(Date.now() < deadline, `沒有收到 ${count} 間公開房間`);
        await new Promise((resolve) => { setTimeout(resolve, 10); });
      }
      return guest.lists.at(-1).waiting;
    };
    await listed(0);
    host.send('room:create');
    const { roomId } = await host.next();
    host.send('room:set_public', { enabled: true });
    assert.deepEqual(await host.next(), { type: 'room:public', enabled: true });
    const [{ listId, waitedSec }] = await listed(1);
    assert.ok(waitedSec >= 0 && waitedSec < 5);
    assert.ok(!JSON.stringify(guest.lists).includes(roomId));
    guest.send('room:join_public', { listId });
    assert.equal((await guest.next()).type, 'room:loading');
    await closeAll();
  });

  it('連線、房間與訊息頻率的上限都告知原因', async () => {
    const clients = await Promise.all(Array.from({ length: VARS.MAX_CONNECTIONS }, () => connect()));
    await assert.rejects(connect(), { code: 4001, reason: 'server_full' });
    for (const [i, client] of clients.slice(0, 3).entries()) {
      client.send('room:create');
      const reply = await client.next();
      if (i < VARS.MAX_ROOMS) assert.equal(reply.type, 'room:created');
      else assert.deepEqual(reply, { type: 'room:error', error: 'room_limit' });
    }
    for (let i = 0; i < 100; i += 1) clients[5].send('ping');
    assert.deepEqual(await clients[5].closed, { code: 4002, reason: 'too_many_messages' });
    await closeAll();
  });

  it('網頁由靜態檔提供，有雜湊的檔案長期快取', async () => {
    const page = await fetch(`http://127.0.0.1:${port}/?room=ABC123`);
    assert.match(page.headers.get('cache-control'), /max-age=0/);
    const script = (await page.text()).match(/\/assets\/[^"]+\.js/)[0];
    assert.match((await fetch(`http://127.0.0.1:${port}${script}`)).headers.get('cache-control'), /immutable/);
    assert.match((await fetch(`http://127.0.0.1:${port}/models/idle.fbx`)).headers.get('cache-control'), /max-age=0/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/nope`)).status, 404);
  });
});
