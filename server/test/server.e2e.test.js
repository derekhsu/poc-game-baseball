// server/test/server.e2e.test.js
// 端對端特性測試：以子行程啟動真正的 server/index.js，用兩個 ws 用戶端走完一場比賽。
// 目的是固定伺服器「目前」對外送出的訊息（包含已知錯誤的比分），不代表行為正確。

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { getFreePort, startServer, stopServer, connectClient } = require('./helpers/e2e');

// 整個測試（含啟動與清理）的上限；伺服器卡住時讓測試失敗，而不是讓整個測試行程掛著
const SUITE_TIMEOUT_MS = 20000;

const STRIKES_PER_OUT = 3;
const OUTS_PER_HALF = 3;

describe('端對端：走完一場比賽', { timeout: SUITE_TIMEOUT_MS }, () => {
  let server;
  let host; // 建立房間的一方：上半局投球、下半局打擊
  let guest; // 加入房間的一方：上半局打擊、下半局投球

  before(async () => {
    const port = await getFreePort();
    server = await startServer(port);
    host = await connectClient(server.url, 'host');
    guest = await connectClient(server.url, 'guest');
  });

  // 不論前面成功或失敗都要執行：關閉所有用戶端並結束子行程
  after(async () => {
    await Promise.all([host, guest].filter(Boolean).map((client) => client.close()));
    await stopServer(server?.child);
  });

  // 投一顆好球帶中央的球，等打者收到 pitch:incoming、投手收到 pitch:confirmed。
  // 一定要等打者收到球才回傳：伺服器狀態此時才是 ball_in_flight，太早送出揮棒會被忽略。
  async function throwPitch(pitcher, batter) {
    pitcher.send('pitch:throw', { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.8 });

    assert.deepEqual(await batter.next(), {
      type: 'pitch:incoming',
      pitchType: 'fastball',
      targetX: 0,
      targetY: 0,
      speed: 0.8,
    });
    assert.deepEqual(await pitcher.next(), { type: 'pitch:confirmed' });
  }

  // 雙方都應依序收到 hit:result 與 count:update
  async function expectResult(outcome, label, count) {
    for (const client of [host, guest]) {
      assert.deepEqual(await client.next(), { type: 'hit:result', outcome, label }, client.name);
      assert.deepEqual(await client.next(), { type: 'count:update', ...count }, client.name);
    }
  }

  // 打一支安打：時機完美、方向正對落點
  async function playHit(pitcher, batter, count) {
    await throwPitch(pitcher, batter);
    batter.send('swing:attempt', { timing: 1.0, directionX: 0 });
    await expectResult('hit', 'HIT!', count);
  }

  // 以 9 次「好球帶內投球 + 未揮棒」結束半局，每一球都核對計數
  async function playNineCalledStrikes(pitcher, batter, score) {
    for (let outs = 0; outs < OUTS_PER_HALF; outs += 1) {
      for (let strikes = 1; strikes <= STRIKES_PER_OUT; strikes += 1) {
        const isOut = strikes === STRIKES_PER_OUT;

        await throwPitch(pitcher, batter);
        batter.send('pitch:no_swing');
        await expectResult('strike', 'STRIKE!', {
          strikes: isOut ? 0 : strikes,
          balls: 0,
          outs: isOut ? outs + 1 : outs,
          score,
        });
      }
    }
  }

  it('上半局 guest 1 支安打、下半局 host 2 支安打，固定雙方收到的訊息', async () => {
    // 建立與加入房間
    host.send('room:create');
    const created = await host.next();
    assert.equal(created.type, 'room:created');
    assert.equal(created.role, 'pitcher');
    assert.equal(created.seat, 'host');
    assert.match(created.roomId, /^.{6}$/);
    assert.deepEqual(Object.keys(created).sort(), ['role', 'roomId', 'seat', 'type']);

    guest.send('room:join', { roomId: created.roomId });
    assert.deepEqual(await host.next(), { type: 'game:ready', role: 'pitcher', seat: 'host' });
    assert.deepEqual(await guest.next(), { type: 'game:ready', role: 'batter', seat: 'guest' });

    // 上半局：host 投球、guest 打擊
    await playHit(host, guest, { strikes: 0, balls: 0, outs: 0, score: { pitcher: 0, batter: 1 } });
    await playNineCalledStrikes(host, guest, { pitcher: 0, batter: 1 });

    for (const client of [host, guest]) {
      assert.deepEqual(
        await client.next(),
        { type: 'inning:switch', half: 'bottom', score: { pitcher: 0, batter: 1 } },
        client.name,
      );
    }

    // 下半局：攻守交換，guest 投球、host 打擊
    await playHit(guest, host, { strikes: 0, balls: 0, outs: 0, score: { pitcher: 0, batter: 2 } });
    await playHit(guest, host, { strikes: 0, balls: 0, outs: 0, score: { pitcher: 0, batter: 3 } });
    await playNineCalledStrikes(guest, host, { pitcher: 0, batter: 3 });

    // 已知錯誤的現況，Phase 3 會改寫：
    // 比分以角色為鍵，上下半局的得分全部累加在 score.batter，score.pitcher 永遠是 0，
    // 所以 guest 1 分、host 2 分的比賽被回報成 { pitcher: 0, batter: 3 }、winner 為 'batter'。
    for (const client of [host, guest]) {
      assert.deepEqual(
        await client.next(),
        { type: 'game:over', winner: 'batter', score: { pitcher: 0, batter: 3 } },
        client.name,
      );
    }

    // game:over 之後沒有多餘的訊息：再送一則一定會有回覆的訊息，
    // 回覆若緊接在 game:over 之後，代表中間沒有其他訊息。
    for (const client of [host, guest]) {
      client.send('room:join', { roomId: 'NO_SUCH_ROOM' });
      assert.deepEqual(
        await client.next(),
        { type: 'room:error', error: 'room_not_found' },
        client.name,
      );
      assert.deepEqual(client.pending(), [], client.name);
    }
  });
});
