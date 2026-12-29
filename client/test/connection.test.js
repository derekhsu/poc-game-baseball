// 連線管理：中斷的通知、舊連線與主動關閉的分辨、自動重試的間隔，用假的 WebSocket 與模擬計時器測試。
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { FULL_RETRY_MS, LOST_TICKS, PROBE_TICKS, RETRY_DELAYS_MS, WATCH_MS, createConnection } from '../src/connection.js';

const HEARTBEAT = '{"type":"heartbeat"}';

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
    onStatus: (status, reason) => events.push(reason ? `${status}:${reason}` : status),
    onOpen: () => events.push('onOpen'),
    onLost: (reason) => events.push(reason ? `onLost:${reason}` : 'onLost'),
    onMessage: (msg) => events.push(msg.type),
  });
  const beat = (socket) => socket.onmessage({ data: HEARTBEAT });
  const open = (socket) => { socket.readyState = 1; beat(socket); }; // 伺服器接受後會立刻送一次心跳
  const drop = (socket, reason = '') => { socket.readyState = 3; socket.onclose({ reason }); };
  const count = (name) => events.filter((e) => e === name).length;
  return { connection, sockets, events, beat, open, drop, count };
}

describe('連線管理', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }));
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
    for (let i = 1; i < 5; i++) { drop(sockets[i]); mock.timers.tick(RETRY_DELAYS_MS[Math.min(i, 3)]); }
    assert.equal(count('onLost'), 1); // 重試失敗不再通知
  });

  it('伺服器滿員時每分鐘才重試一次；使用者可以立刻重試，其他原因維持原本的間隔', () => {
    const { connection, sockets, events, count, drop } = setup();
    connection.connect();
    for (let i = 0; i < 3; i += 1) {
      sockets[i].readyState = 1; // 先接受再關閉，不算連上
      drop(sockets[i], 'server_full');
      mock.timers.tick(FULL_RETRY_MS - 1);
      assert.equal(sockets.length, i + 1);
      mock.timers.tick(1);
      assert.equal(sockets.length, i + 2);
    }
    assert.equal(events.at(-1), 'offline:server_full');
    assert.equal(count('onOpen') + count('onLost'), 0);
    drop(sockets[3], 'server_full');
    connection.retryNow();
    assert.equal(sockets.length, 5);
    drop(sockets[4]);
    mock.timers.tick(RETRY_DELAYS_MS[0]);
    assert.equal(sockets.length, 6);
  });

  it('第一則訊息交給 onOpen：帳號要在送出任何訊息之前套用', () => {
    let first;
    const socket = { readyState: 1, send: () => {}, close: () => {} };
    const connection = createConnection({
      createSocket: () => socket, onStatus: () => {}, onOpen: (msg) => { first = msg; }, onLost: () => {}, onMessage: () => {},
    });
    connection.connect();
    socket.onmessage({ data: '{"type":"heartbeat","account":{"name":"阿德"}}' });
    assert.deepEqual(first, { type: 'heartbeat', account: { name: '阿德' } });
    connection.close();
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
    mock.timers.tick(RETRY_DELAYS_MS.at(-1)); // 原本的計時器已取消
    assert.equal(sockets.length, 3);
  });

  it('主動關閉：不通知也不重試；之後可以重新連線，舊連線遲到的事件都忽略', () => {
    const { connection, sockets, events, beat, count, open, drop } = setup();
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
    beat(sockets[0]);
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
    assert.deepEqual(sockets[0].sent, [HEARTBEAT, '{"type":"c"}']);
  });

  it('連續多次都連不上才標示 unreachable，連上後重新計算', () => {
    const { connection, sockets, events, open, drop } = setup();
    connection.connect();
    for (const ms of RETRY_DELAYS_MS) {
      drop(sockets.at(-1));
      assert.equal(events.at(-1), 'offline');
      mock.timers.tick(ms);
    }
    drop(sockets.at(-1));
    assert.equal(events.at(-1), 'offline:unreachable');
    mock.timers.tick(RETRY_DELAYS_MS.at(-1));
    open(sockets.at(-1));
    drop(sockets.at(-1));
    assert.deepEqual(events.slice(-2), ['offline', 'onLost']);
  });

  it('伺服器主動關閉時，把原因一併通知', () => {
    const { connection, sockets, events, open, drop } = setup();
    connection.connect();
    open(sockets[0]);
    drop(sockets[0], 'too_many_messages');
    assert.deepEqual(events.slice(-2), ['offline:too_many_messages', 'onLost:too_many_messages']);
  });

  it('斷網（沒有關閉事件）：先詢問，仍沒有回應才通知一次並重試', () => {
    const { connection, sockets, count, open, drop } = setup();
    connection.connect();
    open(sockets[0]);
    mock.timers.tick(WATCH_MS * PROBE_TICKS);
    assert.deepEqual(sockets[0].sent, [HEARTBEAT, '{"type":"ping"}']);
    mock.timers.tick(WATCH_MS * (LOST_TICKS - PROBE_TICKS) - 1);
    assert.equal(count('onLost'), 0);
    mock.timers.tick(1);
    assert.equal(count('onLost'), 1);
    assert.equal(sockets[0].closed, 1);
    drop(sockets[0]); // 瀏覽器很久之後才觸發的 onclose
    assert.equal(count('onLost'), 1);
    mock.timers.tick(RETRY_DELAYS_MS[0]);
    assert.equal(sockets.length, 2);
    assert.ok(WATCH_MS * LOST_TICKS <= 30000);
  });

  it('有心跳就不會斷線；計時器停很久才觸發（背景分頁、休眠）也不會誤判', () => {
    const { connection, sockets, count, open, beat } = setup();
    connection.connect();
    open(sockets[0]);
    for (let i = 0; i < 20; i++) {
      // 計時器停住後先觸發幾次，積著的訊息才送到
      mock.timers.tick(WATCH_MS * (LOST_TICKS - 1));
      beat(sockets[0]);
    }
    assert.equal(count('onLost'), 0);
    assert.equal(sockets.length, 1);
  });

  it('心跳要回覆；心跳與 pong 不會交給遊戲處理', () => {
    const { connection, sockets, events, open } = setup();
    connection.connect();
    open(sockets[0]);
    sockets[0].onmessage({ data: '{"type":"pong"}' });
    assert.deepEqual(events, ['connecting', 'open', 'onOpen']);
    assert.deepEqual(sockets[0].sent, [HEARTBEAT]);
  });

  it('連線中一直沒有結果時放棄重試，不算中斷', () => {
    const { connection, sockets, count } = setup();
    connection.connect();
    mock.timers.tick(WATCH_MS * LOST_TICKS);
    mock.timers.tick(RETRY_DELAYS_MS[0]);
    assert.equal(sockets.length, 2);
    assert.equal(count('onLost'), 0);
  });
});
