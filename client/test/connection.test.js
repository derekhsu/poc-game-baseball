// 連線管理：中斷的通知、舊連線與主動關閉的分辨、自動重試的間隔，用假的 WebSocket 與模擬計時器測試。
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { RETRY_DELAYS_MS, createConnection } from '../src/connection.js';

function setup() {
  const sockets = [];
  const events = [];
  const connection = createConnection({
    createSocket: () => {
      // close() 只記錄：真正的 WebSocket 也是之後才觸發 onclose
      const socket = { readyState: 0, sent: [], closed: 0, send: (d) => socket.sent.push(d), close: () => { socket.closed += 1; socket.readyState = 2; } };
      sockets.push(socket);
      return socket;
    },
    onStatus: (status) => events.push(status),
    onOpen: () => events.push('onOpen'),
    onLost: () => events.push('onLost'),
    onMessage: (msg) => events.push(msg.type),
  });
  const open = (socket) => { socket.readyState = 1; socket.onopen(); };
  const drop = (socket) => { socket.readyState = 3; socket.onclose(); };
  const count = (name) => events.filter((e) => e === name).length;
  return { connection, sockets, events, open, drop, count };
}

describe('連線管理', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('重複呼叫 connect 只有一條連線（StrictMode 重複掛載）', () => {
    const { connection, sockets, events, open } = setup();
    connection.connect();
    connection.connect();
    open(sockets[0]);
    connection.connect();
    assert.equal(sockets.length, 1);
    assert.deepEqual(events, ['connecting', 'open', 'onOpen']);
  });

  it('連上後中斷：通知一次，等待重試時再呼叫 connect 不會提早連線', () => {
    const { connection, sockets, count, open, drop, events } = setup();
    connection.connect();
    open(sockets[0]);
    drop(sockets[0]);
    assert.equal(count('onLost'), 1);
    assert.equal(events.at(-2), 'offline'); // 先更新狀態，再通知
    connection.connect(); // 回到大廳時 Lobby 會呼叫
    assert.equal(sockets.length, 1);
    mock.timers.tick(RETRY_DELAYS_MS[0]);
    assert.equal(sockets.length, 2);
    for (let i = 1; i < 5; i++) { drop(sockets[i]); mock.timers.tick(60000); }
    assert.equal(count('onLost'), 1); // 重試失敗不再通知
  });

  it('伺服器還沒啟動：不算中斷，之後連上時照常觸發 onOpen', () => {
    const { connection, sockets, count, open, drop } = setup();
    connection.connect();
    drop(sockets[0]);
    mock.timers.tick(RETRY_DELAYS_MS[0]);
    open(sockets[1]);
    assert.equal(count('onLost'), 0);
    assert.equal(count('onOpen'), 1);
  });

  it('重試間隔逐次拉長到上限，連上後從頭算起', () => {
    const { connection, sockets, open, drop } = setup();
    const expectDelay = (ms) => {
      const n = sockets.length;
      drop(sockets.at(-1));
      mock.timers.tick(ms - 1);
      assert.equal(sockets.length, n);
      mock.timers.tick(1);
      assert.equal(sockets.length, n + 1);
    };
    connection.connect();
    RETRY_DELAYS_MS.forEach(expectDelay);
    expectDelay(RETRY_DELAYS_MS.at(-1));
    assert.ok(RETRY_DELAYS_MS[0] >= 1000);
    open(sockets.at(-1));
    expectDelay(RETRY_DELAYS_MS[0]);
  });

  it('自動重試時狀態維持 offline，手動重試才顯示 connecting', () => {
    const { connection, sockets, events, drop } = setup();
    connection.connect();
    drop(sockets[0]);
    mock.timers.tick(RETRY_DELAYS_MS[0]);
    drop(sockets[1]);
    assert.deepEqual(events, ['connecting', 'offline', 'offline']);
    connection.retryNow();
    assert.equal(sockets.length, 3);
    assert.equal(events.at(-1), 'connecting');
    connection.retryNow(); // 連線中再按沒有作用
    mock.timers.tick(60000); // 原本的計時器已取消
    assert.equal(sockets.length, 3);
  });

  it('主動關閉：不通知也不重試；之後可以重新連線，舊連線遲到的事件都忽略', () => {
    const { connection, sockets, events, count, open, drop } = setup();
    connection.connect();
    open(sockets[0]);
    connection.close();
    assert.equal(sockets[0].closed, 1);
    mock.timers.tick(60000);
    assert.equal(sockets.length, 1);

    connection.connect();
    open(sockets[1]);
    const before = events.length;
    sockets[0].onmessage({ data: '{"type":"hit:result"}' });
    sockets[0].onopen();
    drop(sockets[0]);
    assert.equal(events.length, before);
    assert.equal(count('onLost'), 0);
    sockets[1].onmessage({ data: '{"type":"room:created"}' });
    assert.equal(events.at(-1), 'room:created');
  });

  it('等待重試時主動關閉，計時器一併取消', () => {
    const { connection, sockets, drop } = setup();
    connection.connect();
    drop(sockets[0]);
    connection.close();
    mock.timers.tick(60000);
    assert.equal(sockets.length, 1);
  });

  it('只有連上時才送得出訊息', () => {
    const { connection, sockets, open, drop } = setup();
    connection.send({ type: 'a' });
    connection.connect();
    connection.send({ type: 'b' });
    open(sockets[0]);
    connection.send({ type: 'c' });
    drop(sockets[0]);
    connection.send({ type: 'd' });
    assert.deepEqual(sockets[0].sent, ['{"type":"c"}']);
  });
});
