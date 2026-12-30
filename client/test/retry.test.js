// 被拒絕或連不上時的重試（規格第 6 節）：用假時鐘算出一個分頁一整天的連線次數。
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { CLOSE } from '../../server/connections.js';
import { LEGACY_TRIES, REJECT_DELAYS_MS, REJECT_RETRIES, RETRY_DELAYS_MS, SLOW_RETRY_MS, STABLE_MS, createConnection } from '../src/connection.js';

/** 連著的分頁一天用掉的請求次數（心跳回覆）；被拒絕的分頁必須比它少 */
const CONNECTED_TAB_PER_DAY = 432;
const DAY_MS = 86_400_000;

/** 每次連線都在收到第一則訊息前以 reason 關閉 */
function setup({ random = () => 0.5 } = {}) {
  const sockets = [];
  const statuses = [];
  const connection = createConnection({
    createSocket: () => {
      const socket = { readyState: 0, send: () => {}, close: () => {} };
      sockets.push(socket);
      return socket;
    },
    onStatus: (status, reason, isStopped) => statuses.push({ status, reason, isStopped }),
    onOpen: () => {}, onLost: () => {}, onMessage: () => {},
    random,
  });
  const reject = (reason) => sockets.at(-1).onclose({ reason });
  /** 一天中每一次嘗試都被同一個原因拒絕，回傳嘗試的次數 */
  const day = (reason) => {
    connection.connect();
    reject(reason);
    for (let passed = 0; passed < DAY_MS; passed += 500) {
      const before = sockets.length;
      mock.timers.tick(500);
      if (sockets.length > before) reject(reason);
    }
    return sockets.length;
  };
  /** 走到下一次嘗試，回傳等了多久 */
  const nextDelay = () => {
    const before = sockets.length;
    let waited = 0;
    while (sockets.length === before && waited < DAY_MS) {
      mock.timers.tick(100);
      waited += 100;
    }
    return waited;
  };
  return { connection, sockets, statuses, reject, day, nextDelay };
}

describe('重試', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }));
  afterEach(() => mock.timers.reset());

  // 這兩種在比賽中遇到時要能馬上重連；server_error 只有第一次，見下面
  const NETWORK_LIKE = ['server_shutdown', 'server_error'];
  // 每一種關閉原因取自伺服器的清單，新增原因時這裡也會算到。random 0 是最短的間隔，次數最多
  const rejected = Object.values(CLOSE).map(([, reason]) => reason).filter((reason) => !NETWORK_LIKE.includes(reason));
  for (const reason of [...rejected, 'something_new']) {
    const expected = reason === 'daily_limit' ? 1 : 1 + REJECT_RETRIES;
    it(`${reason}：一天 ${expected} 次`, () => {
      const tries = setup({ random: () => 0 }).day(reason);
      assert.equal(tries, expected);
      assert.ok(tries < CONNECTED_TAB_PER_DAY);
    });
  }

  it('server_error：一天 12 次，第一次馬上重連，之後算拒絕', () => {
    assert.equal(setup({ random: () => 0 }).day('server_error'), 2 + REJECT_RETRIES);
  });

  for (const reason of ['', 'server_shutdown']) {
    it(`${reason || '網路中斷'}：一天少於連著的分頁`, () => {
      const tries = setup().day(reason);
      assert.ok(tries < CONNECTED_TAB_PER_DAY, `${tries} 次`);
      assert.ok(tries > LEGACY_TRIES, '不會停止');
    });
  }

  it('拒絕後的間隔是 1、2、4 分鐘，之後 5 分鐘，各加減 20%', () => {
    for (const [random, factor] of [[0, 0.8], [0.5, 1], [1, 1.2]]) {
      const { connection, reject, nextDelay } = setup({ random: () => random });
      connection.connect();
      for (const base of [60_000, 120_000, 240_000, 300_000, 300_000]) {
        reject('server_full');
        assert.equal(nextDelay(), base * factor);
      }
      connection.close();
    }
    assert.equal(REJECT_DELAYS_MS.length, 4);
  });

  it('停止後狀態帶著 isStopped；重新掛載不會再連，使用者按「再試一次」才從頭算', () => {
    const { connection, sockets, statuses, day, reject, nextDelay } = setup();
    day('server_full');
    assert.deepEqual(statuses.at(-1), { status: 'offline', reason: 'server_full', isStopped: true });
    assert.equal(statuses.at(-3).isStopped, false);
    const before = sockets.length;
    connection.connect();
    assert.equal(sockets.length, before);
    connection.retryNow();
    assert.equal(sockets.length, before + 1);
    reject('server_full');
    assert.equal(nextDelay(), 60_000);
  });

  it('網路中斷照舊 1、2、4、8 秒，連續 30 次後改為每 5 分鐘', () => {
    const { connection, reject, nextDelay } = setup();
    connection.connect();
    const delays = [];
    for (let i = 0; i < LEGACY_TRIES + 2; i += 1) {
      reject('');
      delays.push(nextDelay());
    }
    assert.deepEqual(delays.slice(0, 5), [1000, 2000, 4000, 8000, 8000]);
    assert.equal(delays[LEGACY_TRIES - 1], 8000);
    assert.equal(delays[LEGACY_TRIES], SLOW_RETRY_MS);
    assert.equal(delays.at(-1), SLOW_RETRY_MS);
  });

  const heartbeat = (socket) => socket.onmessage({ data: '{"type":"heartbeat"}' });
  /** 維持連線 ms：照常收心跳，看門狗才不會判定斷線 */
  const stay = (socket, ms) => {
    socket.readyState = 1;
    heartbeat(socket);
    for (let passed = 0; passed < ms; passed += 10_000) {
      mock.timers.tick(Math.min(10_000, ms - passed));
      heartbeat(socket);
    }
  };

  it('伺服器錯誤照網路中斷的節奏，馬上重連', () => {
    const { connection, sockets, reject, nextDelay } = setup();
    connection.connect();
    stay(sockets.at(-1), 1000);
    reject('server_error');
    assert.equal(nextDelay(), RETRY_DELAYS_MS[0]);
  });

  it('連線穩定滿 5 分鐘，拒絕次數才歸零', () => {
    assert.equal(STABLE_MS, 300_000);
    const { connection, sockets, reject, nextDelay } = setup();
    connection.connect();
    reject('server_full');
    assert.equal(nextDelay(), 60_000);
    stay(sockets.at(-1), STABLE_MS - 1000);
    reject('too_many_messages');
    assert.equal(nextDelay(), 120_000);
    stay(sockets.at(-1), STABLE_MS);
    reject('too_many_messages');
    assert.equal(nextDelay(), 60_000);
  });

  it('每次都連上才被踢，也會在 10 次後停止，不會每分鐘循環', () => {
    const { connection, sockets, statuses, reject, nextDelay } = setup();
    connection.connect();
    for (let i = 0; i < REJECT_RETRIES; i += 1) {
      stay(sockets.at(-1), 1000);
      reject('too_many_messages');
      nextDelay();
    }
    stay(sockets.at(-1), 1000);
    reject('too_many_messages');
    assert.equal(statuses.at(-1).isStopped, true);
  });

  it('伺服器固定出錯時不會每秒重連：第一次馬上重連，之後照被拒絕的節奏並停止', () => {
    const { connection, sockets, statuses, reject, nextDelay } = setup();
    connection.connect();
    stay(sockets.at(-1), 1000);
    reject('server_error');
    assert.equal(nextDelay(), RETRY_DELAYS_MS[0]);
    for (let i = 0; i < REJECT_RETRIES; i += 1) {
      stay(sockets.at(-1), 1000);
      reject('server_error');
      assert.ok(nextDelay() >= REJECT_DELAYS_MS[0]);
    }
    stay(sockets.at(-1), 1000);
    reject('server_error');
    assert.equal(statuses.at(-1).isStopped, true);
  });

  it('穩定滿 5 分鐘後再遇到伺服器出錯，仍馬上重連', () => {
    const { connection, sockets, reject, nextDelay } = setup();
    connection.connect();
    reject('server_error');
    nextDelay();
    stay(sockets.at(-1), STABLE_MS);
    reject('server_error');
    assert.equal(nextDelay(), RETRY_DELAYS_MS[0]);
  });

  it('網路中斷的次數照舊：收到第一則心跳就歸零', () => {
    const { connection, sockets, reject, nextDelay } = setup();
    connection.connect();
    reject('');
    nextDelay();
    reject('');
    assert.equal(nextDelay(), RETRY_DELAYS_MS[1]);
    stay(sockets.at(-1), 1000);
    reject('');
    assert.equal(nextDelay(), RETRY_DELAYS_MS[0]);
  });
});
