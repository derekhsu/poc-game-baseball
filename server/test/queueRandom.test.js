// 固定種子的隨機操作：大量建立、加入、離開、斷線、取消、逾時、打完與再來一局，每一步檢查名額與隊伍。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { setupGame, PITCH } = require('./helpers/game');
const { countRooms, getRooms } = require('../room');

const MAX_ROOMS = 3;
const STEPS = 3000;

// mulberry32：同一個種子得到同一串操作
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(seed) {
  const env = setupGame({
    MAX_ROOMS: String(MAX_ROOMS), QUEUE_OFFER_SEC: '4', MAX_CONNECTIONS: '1000',
    WAITING_LIMIT_SEC: '6', CLOSING_NOTICE_SEC: '2', IDLE_LIMIT_SEC: '12', IDLE_NOTICE_SEC: '3',
  });
  const random = createRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const clients = [];
  const alive = () => clients.filter((ws) => !ws.closed && ws.readyState === 1);
  const connect = () => {
    const ws = env.connect();
    clients.push(ws);
    return ws;
  };
  const seen = { offers: 0, expired: 0, queuedRooms: 0, restarted: 0, closedWaiting: 0, closedIdle: 0, cancelled: 0 };

  const check = (step) => {
    const { offered, queued } = env.game.queueState();
    const active = getRooms().filter((room) => room.state !== 'game_over').length;
    const at = `種子 ${seed} 第 ${step} 步`;
    assert.ok(active + offered.length <= MAX_ROOMS, `${at}：進行中 ${active} ＋已輪到 ${offered.length} 超過上限`);
    if (active + offered.length < MAX_ROOMS) assert.equal(queued.length, 0, `${at}：有空名額但隊伍有 ${queued.length} 組`);
    const all = [...offered, ...queued];
    assert.equal(new Set(all).size, all.length, `${at}：同一組排了兩次`);
    seen.offers += offered.length;
    seen.queuedRooms += queued.filter((entry) => entry.state === 'game_over').length;
  };

  const actions = [
    () => { if (alive().length < 30) connect(); },
    () => { if (alive().length < 30) env.create(connect(), random() < 0.9); },
    (ws) => env.create(ws, random() < 0.9),
    (ws) => {
      const room = pick(getRooms().filter((r) => r.state === 'waiting'));
      ws.say('room:join', { roomId: room?.id ?? 'NOPE00' });
    },
    (ws) => ws.say('room:set_spectating', { enabled: true }),
    (ws) => {
      const room = pick(getRooms().filter((r) => r.watchId));
      if (room) ws.say('room:spectate', { watchId: room.watchId });
    },
    (ws) => ws.say('room:leave_queue'),
    (ws) => { if (random() < 0.5) ws.leave(); },
    () => env.advance(1000 * Math.ceil(random() * 3)),
    () => {
      const room = pick(getRooms().filter((r) => r.state === 'pitcher_turn'));
      if (room) env.playOut(room);
    },
    () => {
      const room = pick(getRooms().filter((r) => r.state === 'pitcher_turn'));
      if (room) room.pitcher.say(PITCH.type, PITCH);
    },
    () => {
      const room = pick(getRooms().filter((r) => r.state === 'game_over'));
      if (!room) return;
      for (const ws of [room.pitcher, room.batter]) if (random() < 0.8) ws.say('room:rematch');
    },
  ];

  for (let step = 0; step < STEPS; step += 1) {
    if (alive().length === 0) connect();
    pick(actions)(pick(alive()));
    check(step);
  }
  seen.expired = clients.reduce((n, ws) => n + ws.all('room:queue_left').filter((m) => m.reason === 'expired').length, 0);
  const total = (type, match) => clients.reduce((n, ws) => n + ws.all(type).filter(match).length, 0);
  seen.closedWaiting = total('room:closed', (m) => m.reason === 'waiting');
  seen.closedIdle = total('room:closed', (m) => m.reason === 'idle');
  seen.cancelled = total('room:closing', (m) => m.sec === null);
  seen.restarted = clients.reduce((n, ws) => n + Math.max(ws.all('game:ready').length - 1, 0), 0);

  for (const ws of alive()) ws.leave();
  check(STEPS);
  env.advance(2000);
  return { env, seen };
}

describe('隨機操作', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] }));
  afterEach(() => mock.timers.reset());

  it('名額不多開、有空位時隊伍是空的、同一組不排兩次，最後沒有殘留', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const stop = mock.method(globalThis, 'clearInterval');
      const start = mock.method(globalThis, 'setInterval');
      const { env, seen } = run(seed);
      // 各種情況都要真的發生過，否則檢查等於沒做
      for (const [name, times] of Object.entries(seen)) assert.ok(times > 0, `種子 ${seed} 沒有出現 ${name}`);
      assert.equal(countRooms(), 0);
      assert.deepEqual(env.game.queueState(), { offered: [], queued: [] });
      const heartbeats = start.mock.calls.filter((call) => call.arguments[1] === 1000).length;
      const cleared = stop.mock.calls.filter((call) => call.arguments[0] !== null && call.arguments[0] !== undefined).length;
      assert.equal(cleared, heartbeats, '心跳計時器沒有停掉');
      env.game.close();
      start.mock.restore();
      stop.mock.restore();
    }
  });
});
