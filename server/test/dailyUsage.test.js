// 每日用量保護（規格第 5 節與第 6 節的 daily_limit）。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { setupGame, PITCH } = require('./helpers/game');
const { createDailyUsage, SAVE_MS } = require('../dailyUsage');

const DAY_MS = 86_400_000;
const START = Date.UTC(2027, 0, 1, 12);

describe('dailyUsage 的估算', () => {
  let clock;
  const make = (options = {}) => {
    clock = START;
    return createDailyUsage({ limit: 100, stopPercent: 80, closePercent: 90, now: () => clock, ...options });
  };
  const add = (usage, connections, messages = 0) => {
    for (let i = 0; i < connections; i += 1) usage.connection();
    for (let i = 0; i < messages; i += 1) usage.message();
  };

  it('連線以 2 計，訊息每 20 則算 1', () => {
    const usage = make();
    add(usage, 39, 39); // 78 + 1.95
    assert.equal(usage.level(), 0);
    add(usage, 0, 1); // 80
    assert.equal(usage.level(), 1);
    add(usage, 5); // 90
    assert.equal(usage.level(), 2);
  });

  it('UTC 換日後歸零', () => {
    const usage = make();
    add(usage, 50);
    assert.equal(usage.level(), 2);
    clock = Date.UTC(2027, 0, 1, 23, 59, 59);
    assert.equal(usage.level(), 2);
    clock += 1000;
    assert.equal(usage.level(), 0);
  });

  it('啟動時讀回今天的用量；別天的不算', () => {
    const today = make({ load: () => ({ day: '2027-01-01', connections: 45, messages: 0 }) });
    assert.equal(today.level(), 2);
    const old = make({ load: () => ({ day: '2026-12-31', connections: 45, messages: 0 }) });
    assert.equal(old.level(), 0);
  });

  it('tick 每 5 分鐘存一次；flush 立刻存；沒有變動不寫', () => {
    const saved = [];
    const usage = make({ save: (record) => saved.push(record) });
    add(usage, 1, 2);
    usage.tick();
    assert.equal(saved.length, 0);
    clock += SAVE_MS;
    usage.tick();
    assert.deepEqual(saved, [{ day: '2027-01-01', connections: 1, messages: 2 }]);
    clock += SAVE_MS;
    usage.tick();
    usage.flush();
    assert.equal(saved.length, 1);
    add(usage, 1);
    usage.flush();
    assert.deepEqual(saved.at(-1), { day: '2027-01-01', connections: 2, messages: 2 });
  });

  it('讀寫失敗只記錄', () => {
    const logs = [];
    const fail = () => { throw new Error('壞了'); };
    const usage = make({ load: fail, save: fail, log: (line) => logs.push(line) });
    add(usage, 1);
    usage.flush();
    assert.equal(usage.level(), 0);
    assert.deepEqual(logs, ['用量讀取失敗：壞了', '用量寫入失敗：壞了']);
  });
});

describe('遊戲伺服器的用量保護', () => {
  let env;
  let saved;
  // 一天 1000 次：80% 是 800，90% 是 900。預先讀回的用量決定停在哪一段
  const setup = (connections = 0, vars = {}) => {
    saved = [];
    let record = { day: new Date().toISOString().slice(0, 10), connections, messages: 0 };
    env = setupGame({ DAILY_REQUEST_LIMIT: '1000', ...vars }, {
      usageStore: { load: () => record, save: (next) => { record = next; saved.push(next); } },
    });
    return env;
  };
  /** 用被馬上關掉的連線把用量往上推 */
  const push = (times) => {
    for (let i = 0; i < times; i += 1) env.connect().leave();
  };
  const reach = (level) => {
    while (env.game.usageLevel() < level) push(1);
  };

  beforeEach(() => {
    mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
    mock.timers.setTime(START);
  });
  afterEach(() => {
    env.game.close();
    mock.timers.reset();
  });

  it('最後一人離開時存檔', () => {
    setup();
    const ws = env.connect();
    assert.equal(saved.length, 0);
    ws.leave();
    assert.deepEqual(saved, [{ day: '2027-01-01', connections: 1, messages: 1 }]);
  });

  it('有人連著時每 5 分鐘存一次', () => {
    setup();
    env.connect();
    env.advance(SAVE_MS * 2 + 2000);
    assert.equal(saved.length, 2);
  });

  it('第一段：不開新比賽，清空隊伍並說明；等待中的房間仍可加入', () => {
    setup(0, { MAX_ROOMS: '1' });
    const host = env.create();
    const queued = env.create();
    reach(1);
    assert.deepEqual(queued.last('room:queue_left'), { type: 'room:queue_left', reason: 'daily_limit' });
    for (const queue of [true, false]) {
      assert.deepEqual(env.create(env.connect(), queue).last('room:error'), { type: 'room:error', error: 'daily_limit' });
    }
    const guest = env.connect();
    guest.say('room:join', { roomId: host.last('room:created').roomId });
    assert.ok(guest.last('game:ready'));
  });

  it('第一段：再來一局不開始，已經在等的一方也收到說明', () => {
    setup();
    const { host, guest, room } = env.match();
    env.playOut(room);
    host.say('room:rematch');
    reach(1);
    guest.say('room:rematch');
    assert.equal(room.state, 'game_over');
    for (const ws of [host, guest]) {
      assert.deepEqual(ws.last('room:queue_left'), { type: 'room:queue_left', reason: 'daily_limit' });
    }
    assert.deepEqual(guest.last('room:rematch'), { type: 'room:rematch', you: true, opponent: true });
    assert.equal(host.closed, null);
  });

  it('第二段：關閉大廳、等待中的房間與它的觀眾，也拒絕新連線；比賽中的照常', () => {
    setup();
    const { host, guest, room } = env.match();
    host.say('room:spectate', { watchId: 'x' }); // 玩家送的觀戰要求不影響
    const waiting = env.create();
    waiting.say('room:set_spectating', { enabled: true });
    const audience = env.connect();
    audience.say('room:spectate', { watchId: waiting.last('room:spectating').watchId });
    const lobby = env.connect();
    reach(2);
    for (const ws of [waiting, audience, lobby]) assert.deepEqual(ws.closed, [4005, 'daily_limit']);
    const late = env.connect();
    assert.deepEqual(late.closed, [4005, 'daily_limit']);
    assert.equal(late.all('heartbeat').length, 0);
    assert.equal(host.closed, null);
    room.pitcher.say(PITCH.type, PITCH);
    assert.ok(guest.last('pitch:incoming'));
  });

  it('第二段：打完後停一下讓結果播完，再關閉玩家', () => {
    setup();
    const { host, guest, room } = env.match();
    reach(2);
    env.playOut(room);
    env.advance(5000);
    assert.equal(host.closed, null);
    assert.equal(guest.closed, null);
    env.advance(8000);
    for (const ws of [host, guest]) assert.deepEqual(ws.closed, [4005, 'daily_limit']);
  });

  it('第二段：一方打完就離開時，另一方仍看得完結果', () => {
    setup();
    const { host, guest, room } = env.match();
    reach(2);
    env.playOut(room);
    guest.leave();
    env.advance(3000);
    assert.equal(host.closed, null);
    env.advance(10000);
    assert.deepEqual(host.closed, [4005, 'daily_limit']);
  });

  it('第二段：比賽中一方離開，另一方回到大廳後立刻關閉', () => {
    setup();
    const { host, guest, room } = env.match();
    room.pitcher.say(PITCH.type, PITCH);
    reach(2);
    guest.leave();
    assert.deepEqual(host.closed, [4005, 'daily_limit']);
  });

  it('換日後恢復', () => {
    setup(450);
    assert.deepEqual(env.connect().closed, [4005, 'daily_limit']);
    mock.timers.setTime(START + DAY_MS);
    const ws = env.create();
    assert.ok(ws.last('room:created'));
  });
});
