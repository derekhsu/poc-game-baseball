// 比賽名額與排隊（規格 docs/plans/2026-12-30-match-queue-design.md 第 2、3 節）。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { setupGame } = require('./helpers/game');
const { countRooms } = require('../room');

let env;
const setup = (vars = {}) => {
  env = setupGame({ MAX_ROOMS: '1', QUEUE_OFFER_SEC: '5', ...vars });
  return env;
};

beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] }));
afterEach(() => {
  env.game.close();
  mock.timers.reset();
});

/** 占住唯一的名額，再排 n 個人 */
function fill(n) {
  const holder = env.create();
  const waiting = Array.from({ length: n }, () => env.create());
  return { holder, waiting };
}
const aheadOf = (ws) => ws.last('room:queue')?.ahead;
const offered = (ws) => ws.last('room:queue')?.offerSec !== undefined;

describe('建立房間時排隊', () => {
  it('沒有名額時進入隊伍，先到先得', () => {
    setup();
    const { waiting: [a, b] } = fill(2);
    assert.deepEqual(a.all('room:queue'), [{ type: 'room:queue', ahead: 0 }]);
    assert.deepEqual(b.all('room:queue'), [{ type: 'room:queue', ahead: 1 }]);
    assert.equal(a.all('room:created').length, 0);
  });

  it('舊網頁沒帶 queue 時照舊回 room_limit，不進隊伍', () => {
    setup();
    env.create();
    const old = env.create(env.connect(), false);
    assert.deepEqual(old.last('room:error'), { type: 'room:error', error: 'room_limit' });
    assert.equal(old.all('room:queue').length, 0);
  });

  it('加入別人的房間不必排隊', () => {
    setup();
    const holder = env.create();
    const guest = env.connect();
    guest.say('room:join', { roomId: holder.last('room:created').roomId });
    assert.ok(guest.last('game:ready'));
  });

  it('打完的房間不佔名額', () => {
    setup();
    const { room } = env.match();
    env.playOut(room);
    const next = env.create();
    assert.ok(next.last('room:created'));
  });

  it('排隊中重複送出只回目前的順位，不會排兩次', () => {
    setup();
    const { holder, waiting: [a, b] } = fill(2);
    env.create(a);
    assert.equal(aheadOf(a), 0);
    holder.leave();
    assert.ok(offered(a));
    assert.equal(aheadOf(b), 0);
    a.say('room:leave_queue');
    assert.ok(offered(b)); // 沒有第二個 a 排在前面
  });
});

describe('輪到連線', () => {
  it('保留名額並送出剩餘秒數；按開始才建立房間', () => {
    setup();
    const { holder, waiting: [a, b] } = fill(2);
    holder.leave();
    assert.deepEqual(a.last('room:queue'), { type: 'room:queue', ahead: 0, offerSec: 5 });
    assert.equal(countRooms(), 0);
    assert.equal(aheadOf(b), 0);
    assert.ok(!offered(b));

    const late = env.create(); // 名額已保留給 a
    assert.equal(late.last('room:queue').ahead, 1);
    env.create(a);
    assert.ok(a.last('room:created'));
    assert.equal(countRooms(), 1);
    assert.ok(!offered(b));
  });

  it('逾時移出隊伍並換下一組；不早於畫面上的倒數', () => {
    setup();
    const { holder, waiting: [a, b] } = fill(2);
    holder.leave();
    env.advance(5000);
    assert.equal(a.all('room:queue_left').length, 0);
    env.advance(2000);
    assert.deepEqual(a.last('room:queue_left'), { type: 'room:queue_left', reason: 'expired' });
    assert.ok(offered(b));
  });

  it('期限過了但伺服器還沒收回時按開始，仍然算數', () => {
    setup();
    const { holder, waiting: [a] } = fill(1);
    holder.leave();
    mock.timers.setTime(Date.now() + 60000);
    env.create(a);
    assert.ok(a.last('room:created'));
  });

  it('收回之後才按開始：重新依目前的狀況處理', () => {
    setup();
    const { holder, waiting: [a, b] } = fill(2);
    holder.leave();
    env.advance(7000);
    env.create(a);
    assert.equal(a.all('room:created').length, 0);
    assert.equal(aheadOf(a), 0); // 名額已在 b 手上
    env.create(b);
    assert.ok(b.last('room:created'));
    assert.equal(countRooms(), 1);
  });

  it('輪到的人斷線，名額換下一組', () => {
    setup();
    const { holder, waiting: [a, b] } = fill(2);
    holder.leave();
    a.leave();
    assert.ok(offered(b));
  });

  it('輪到的人改去加入房間，名額換下一組', () => {
    setup({ MAX_ROOMS: '2' });
    const holder = env.create();
    const other = env.create();
    const [a, b] = [env.create(), env.create()];
    other.leave();
    assert.ok(offered(a));
    a.say('room:join', { roomId: holder.last('room:created').roomId });
    assert.ok(offered(b));
  });

  it('改去觀戰也一樣', () => {
    setup({ MAX_ROOMS: '2' });
    const host = env.create();
    host.say('room:set_spectating', { enabled: true });
    const other = env.create();
    const [a, b] = [env.create(), env.create()];
    other.leave();
    a.say('room:spectate', { watchId: host.last('room:spectating').watchId });
    assert.ok(offered(b));
  });

  it('取消排隊：回 left；輪到的那一刻取消也一樣，名額不遺失', () => {
    setup();
    const { holder, waiting: [a, b, c] } = fill(3);
    b.say('room:leave_queue');
    assert.deepEqual(b.last('room:queue_left'), { type: 'room:queue_left', reason: 'left' });
    assert.equal(aheadOf(c), 1);
    holder.leave();
    a.say('room:leave_queue');
    assert.ok(offered(c));
  });

  it('不在隊伍裡送 leave_queue 沒有作用', () => {
    setup();
    const ws = env.connect();
    ws.say('room:leave_queue');
    assert.equal(ws.all('room:queue_left').length, 0);
  });

  it('加入失敗時排隊順位不變', () => {
    setup();
    const { waiting: [a, b] } = fill(2);
    a.say('room:join', { roomId: 'NOPE00' });
    b.say('room:join_public', { listId: 'nope' });
    assert.equal(a.all('room:queue').length, 1);
    assert.equal(b.all('room:queue').length, 1);
  });

  it('順位改變才送', () => {
    setup();
    const { holder, waiting: [a, b] } = fill(2);
    env.advance(3000);
    assert.equal(a.all('room:queue').length, 1);
    assert.equal(b.all('room:queue').length, 1);
    holder.leave();
    assert.equal(b.all('room:queue').length, 2);
  });
});

describe('MatchQueue 的重送', () => {
  it('已輪到的人再要一次，只重送剩餘秒數', () => {
    const { createMatchQueue } = require('../matchQueue');
    setup();
    const queue = createMatchQueue({ maxRooms: 1, offerSec: 30, restart: () => {} });
    const ws = { readyState: 1, sent: [], send(raw) { ws.sent.push(JSON.parse(raw)); } };
    queue.enqueue(ws, 0);
    queue.sync(0);
    queue.enqueue(ws, 12_500);
    assert.deepEqual(ws.sent.at(-1), { type: 'room:queue', ahead: 0, offerSec: 18 });
    assert.deepEqual(queue.state(), { offered: [ws], queued: [] });
  });
});

describe('名額與換房', () => {
  it('換房時原本的房間會刪除：直接換，不必排隊，即使有人在排', () => {
    setup();
    const { holder, waiting: [a] } = fill(1);
    env.create(holder);
    assert.equal(holder.all('room:created').length, 2);
    assert.equal(aheadOf(a), 0);
    assert.equal(countRooms(), 1);
  });

  it('已在房間裡而換房需要排隊時，回 room_limit 並保留原本的房間', () => {
    setup();
    const { guest, room } = env.match(); // 第一球前的 guest 離開，房間會留下
    env.create(guest);
    assert.deepEqual(guest.last('room:error'), { type: 'room:error', error: 'room_limit' });
    assert.equal(guest.all('room:queue').length, 0);
    assert.equal(env.roomOf(guest), room);
  });

  it('第一球前 guest 離開不算釋出名額', () => {
    setup();
    const { guest } = env.match();
    const a = env.create();
    guest.leave();
    assert.ok(!offered(a));
  });
});

describe('再來一局', () => {
  /** 打完一場，名額再給別人占住 */
  function finishedAndFull() {
    const game = env.match();
    env.playOut(game.room);
    const holder = env.create();
    for (const ws of [game.host, game.guest]) ws.sent.length = 0;
    return { ...game, holder };
  }

  it('有名額而且沒人排隊就立刻開始', () => {
    setup();
    const { host, guest, room } = env.match();
    env.playOut(room);
    host.say('room:rematch');
    guest.say('room:rematch');
    assert.equal(room.state, 'pitcher_turn');
    assert.equal(guest.all('room:queue').length, 0);
  });

  it('沒有名額時雙方進入同一個順位：先回 room:rematch，再送 room:queue', () => {
    setup();
    const { host, guest, room } = finishedAndFull();
    host.say('room:rematch');
    guest.say('room:rematch');
    assert.equal(room.state, 'game_over');
    for (const ws of [host, guest]) {
      assert.deepEqual(ws.sent.filter((m) => m.type.startsWith('room:')).slice(-2), [
        { type: 'room:rematch', you: true, opponent: true },
        { type: 'room:queue', ahead: 0 },
      ]);
    }
  });

  it('輪到打完的房間直接開始', () => {
    setup();
    const { host, guest, room, holder } = finishedAndFull();
    host.say('room:rematch');
    guest.say('room:rematch');
    const after = env.create();
    assert.equal(aheadOf(after), 1);
    holder.leave();
    assert.equal(room.state, 'pitcher_turn');
    assert.ok(host.last('game:ready'));
    assert.ok(guest.last('game:ready'));
    assert.equal(aheadOf(after), 0);
  });

  it('重複按不會排兩次', () => {
    setup();
    const { host, guest, holder } = finishedAndFull();
    for (const ws of [host, guest, host, guest]) ws.say('room:rematch');
    const after = env.create();
    assert.equal(aheadOf(after), 1);
    holder.leave();
    assert.equal(host.all('game:ready').length, 1);
  });

  it('任一方離開時整個房間離開隊伍', () => {
    setup();
    const { host, guest, holder } = finishedAndFull();
    host.say('room:rematch');
    guest.say('room:rematch');
    const after = env.create();
    guest.leave();
    assert.equal(aheadOf(after), 0);
    holder.leave();
    assert.ok(offered(after));
  });

  it('玩家改去建立房間或開別的房間時，原本的房間離開隊伍', () => {
    setup();
    const { host, guest, holder } = finishedAndFull();
    host.say('room:rematch');
    guest.say('room:rematch');
    guest.say('room:join', { roomId: holder.last('room:created').roomId });
    assert.ok(guest.last('game:ready'));
    assert.equal(host.last('opponent:disconnected').finished, true);
    assert.equal(aheadOf(env.create()), 0);
  });

  it('排隊的房間送 leave_queue 沒有作用', () => {
    setup();
    const { host, guest, room, holder } = finishedAndFull();
    host.say('room:rematch');
    guest.say('room:rematch');
    host.say('room:leave_queue');
    holder.leave();
    assert.equal(room.state, 'pitcher_turn');
  });
});
