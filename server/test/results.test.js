// 戰績的掛勾與個人頁面的訊息。伺服器只傳帳號編號、比分與勝負，資料庫由各執行環境提供。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer } = require('../gameServer');
const { readConfig } = require('../config');
const { messagesOfType } = require('./helpers/fakeWs');

const A = { id: 'account-secret-a', name: '阿德' };
const B = { id: 'account-secret-b', name: '小明' };
const PROFILE = { since: '2026-12', wins: 1, losses: 0, draws: 0, runsFor: 1, runsAgainst: 0, recent: [] };

function setup(options = {}) {
  const logs = [];
  const results = [];
  const asked = [];
  const game = createGameServer({
    config: readConfig({ HEARTBEAT_MS: '3600000', MESSAGE_BURST: '1000' }),
    log: (line) => logs.push(line),
    onResult: (result) => results.push(result),
    getProfile: (id) => { asked.push(id); return PROFILE; },
    ...options,
  });
  const join = (...account) => {
    const ws = {
      readyState: 1,
      sent: [],
      closed: null,
      send(raw) { ws.sent.push(JSON.parse(raw)); },
      close(...args) { ws.closed = args; ws.readyState = 2; },
      say: (type, payload = {}) => game.receive(ws, JSON.stringify({ type, ...payload })),
      last: (type) => messagesOfType(ws, type).at(-1),
    };
    game.accept(ws, ...account);
    ws.say('player:loaded');
    return ws;
  };
  return { game, join, logs, results, asked };
}

function startMatch(join, hostAccount, guestAccount) {
  const host = join(hostAccount);
  const guest = join(guestAccount);
  host.say('room:create');
  guest.say('room:join', { roomId: host.last('room:created').roomId });
  return [host, guest];
}

/** 上下半局各九球。hitter 是在自己打擊的第一球打出安打的一方 */
function playOut(host, guest, hitter, pitches = 9) {
  for (const [pitcher, batter] of [[host, guest], [guest, host]]) {
    for (let i = 0; i < 40 && !host.last('game:over'); i += 1) {
      const before = messagesOfType(host, 'inning:switch').length;
      pitcher.say('pitch:throw', { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
      if (i === 0 && batter === hitter) batter.say('swing:attempt', { timing: 1, directionX: 0, directionY: 0, power: 1 });
      else batter.say('pitch:no_swing');
      if (messagesOfType(host, 'inning:switch').length > before) break;
    }
  }
  assert.ok(host.last('game:over'), '比賽沒有結束');
}

describe('戰績', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('打完時把兩個席位的帳號、比分與勝負交出去，再來一局各記一次', () => {
    const { game, join, results } = setup();
    const [host, guest] = startMatch(join, A, B);
    playOut(host, guest, guest);
    const over = host.last('game:over');
    assert.ok(over.score.guest > 0 && over.score.host === 0);
    assert.deepEqual(results, [{ accounts: { host: A.id, guest: B.id }, score: over.score, winner: 'guest' }]);

    for (const ws of [host, guest]) {
      ws.sent.length = 0;
      ws.say('room:rematch');
    }
    playOut(host, guest, null);
    assert.equal(results.length, 2);
    assert.equal(results[1].winner, 'draw');
    game.close();
  });

  it('一方是訪客、或兩邊是同一個帳號時不記', () => {
    for (const pair of [[A, null], [null, B], [null, null], [A, { ...A }]]) {
      const { game, join, results } = setup();
      const [host, guest] = startMatch(join, ...pair);
      playOut(host, guest, null);
      assert.deepEqual(results, [], JSON.stringify(pair));
      game.close();
    }
  });

  it('中途離開不記', () => {
    const { game, join, results } = setup();
    const [host, guest] = startMatch(join, A, B);
    host.say('pitch:throw', { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
    game.leave(guest);
    assert.deepEqual(results, []);
    game.close();
  });

  it('記戰績丟出例外時，game:over 照常送出，紀錄裡沒有帳號編號', () => {
    const { game, join, logs } = setup({ onResult: () => { throw new Error('資料庫壞了'); } });
    const [host, guest] = startMatch(join, A, B);
    playOut(host, guest, null);
    for (const ws of [host, guest]) {
      assert.ok(ws.last('game:over'));
      assert.equal(ws.closed, null);
    }
    assert.deepEqual(logs, ['戰績寫入失敗：資料庫壞了']);
    game.close();
  });
});

describe('account:profile', () => {
  // 斷言失敗時跳過 game.close()，心跳計時器會讓行程不結束
  beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('只回給登入的本人，內容裡沒有帳號編號', () => {
    const { game, join, asked } = setup();
    const user = join(A);
    const other = join(B);
    user.say('account:profile');
    assert.deepEqual(user.last('account:profile'), { type: 'account:profile', ...PROFILE });
    assert.equal(other.last('account:profile'), undefined);
    assert.deepEqual(asked, [A.id]);
    assert.ok(!JSON.stringify(user.sent).includes('account-secret'));
    game.close();
  });

  it('訪客與不能登入的連線忽略', () => {
    const { game, join, asked } = setup();
    for (const ws of [join(null), join()]) {
      ws.say('account:profile');
      assert.equal(ws.last('account:profile'), undefined);
      assert.equal(ws.closed, null);
    }
    assert.deepEqual(asked, []);
    game.close();
  });

  it('查不到或查詢丟出例外時不回覆，連線不中斷', () => {
    for (const getProfile of [() => null, () => { throw new Error('資料庫壞了'); }]) {
      const { game, join } = setup({ getProfile });
      const user = join(A);
      user.say('account:profile');
      assert.equal(user.last('account:profile'), undefined);
      assert.equal(user.closed, null);
      game.close();
    }
  });
});
