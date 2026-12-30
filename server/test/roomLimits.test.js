// 占用名額的限制（規格第 4 節）：等對手太久、比賽沒有進展。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { setupGame, PITCH } = require('./helpers/game');
const { countRooms } = require('../room');

const LIMITS = { WAITING_LIMIT_SEC: '10', CLOSING_NOTICE_SEC: '5', IDLE_LIMIT_SEC: '12', IDLE_NOTICE_SEC: '4' };
let env;
const setup = (vars = {}) => {
  env = setupGame({ MAX_ROOMS: '1', ...LIMITS, ...vars });
  return env;
};
const notices = (ws) => ws.all('room:closing').map((m) => [m.reason, m.sec]);
const closed = (ws) => ws.all('room:closed').map((m) => m.reason);

beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] }));
afterEach(() => {
  env.game.close();
  mock.timers.reset();
});

describe('等對手太久', () => {
  it('沒有人排隊時不管等多久都不關', () => {
    setup();
    const host = env.create();
    env.advance(60_000);
    assert.deepEqual(notices(host), []);
    assert.equal(countRooms(), 1);
  });

  it('超過上限而且有人排隊：預告，時間到仍有人排隊才關閉，名額給排隊的人', () => {
    setup();
    const host = env.create();
    const next = env.create();
    env.advance(9000);
    assert.deepEqual(notices(host), []);
    env.advance(1000);
    assert.deepEqual(notices(host), [['waiting', 5]]);
    env.advance(5000);
    assert.deepEqual(closed(host), [], '不可比畫面的倒數早');
    env.advance(2000);
    assert.deepEqual(closed(host), ['waiting']);
    assert.equal(countRooms(), 0);
    assert.equal(host._roomId, null);
    assert.ok(next.last('room:queue').offerSec);
  });

  it('等很久之後才有人排隊，房主一樣有完整的預告時間', () => {
    setup();
    const host = env.create();
    env.advance(60_000);
    env.create();
    assert.deepEqual(notices(host), [['waiting', 5]]);
    env.advance(5000);
    assert.deepEqual(closed(host), []);
  });

  it('隊伍空了就取消；再有人排隊時重新給完整的預告', () => {
    setup();
    const host = env.create();
    const next = env.create();
    env.advance(11_000);
    next.say('room:leave_queue');
    assert.deepEqual(notices(host), [['waiting', 5], ['waiting', null]]);
    env.advance(20_000);
    assert.equal(countRooms(), 1);
    env.create();
    assert.deepEqual(notices(host).at(-1), ['waiting', 5]);
  });

  it('有人加入就取消', () => {
    setup();
    const host = env.create();
    env.create();
    env.advance(11_000);
    const guest = env.connect();
    guest.say('room:join', { roomId: host.last('room:created').roomId });
    assert.deepEqual(notices(host).at(-1), ['waiting', null]);
    assert.deepEqual(closed(host), []);
  });

  it('房主重開房間不能重算等待時間，已發出的預告也照舊', () => {
    setup();
    const host = env.create();
    env.create();
    env.advance(8000);
    env.create(host);
    env.advance(2000);
    assert.deepEqual(notices(host), [['waiting', 5]]);
    env.advance(3000);
    env.create(host);
    assert.deepEqual(host.sent.filter((m) => m.type.startsWith('room:')).slice(-2).map((m) => [m.type, m.sec]),
      [['room:created', undefined], ['room:closing', 2]]);
    env.advance(4000);
    assert.deepEqual(closed(host), ['waiting']);
  });

  it('對手在第一球前離開後，等待時間重新起算', () => {
    setup();
    const { host, guest } = env.match();
    env.advance(5000);
    guest.leave();
    env.create();
    env.advance(9000);
    assert.deepEqual(notices(host).filter(([reason]) => reason === 'waiting'), []);
    env.advance(1000);
    assert.deepEqual(notices(host).at(-1), ['waiting', 5]);
  });

  it('一次只關排隊需要的房間，等最久的先關，其他的取消預告', () => {
    setup({ MAX_ROOMS: '2' });
    const first = env.create();
    env.advance(1000);
    const second = env.create();
    env.advance(20_000);
    env.create();
    env.advance(7000);
    assert.deepEqual(closed(first), ['waiting']);
    assert.deepEqual(closed(second), []);
    assert.deepEqual(notices(second).at(-1), ['waiting', null]);
  });

  it('房間關閉時，觀戰者收到 player_left', () => {
    setup();
    const host = env.create();
    host.say('room:set_spectating', { enabled: true });
    const audience = env.connect();
    audience.say('room:spectate', { watchId: host.last('room:spectating').watchId });
    env.create();
    env.advance(18_000);
    assert.deepEqual(audience.last('spectate:ended'), { type: 'spectate:ended', reason: 'player_left' });
    assert.equal(audience._watching, null);
  });
});

describe('比賽沒有進展', () => {
  it('投手不投：預告後結束，雙方都收到，不論有沒有人排隊', () => {
    setup();
    const { host, guest } = env.match();
    env.advance(7000);
    assert.deepEqual(notices(host), []);
    env.advance(1000);
    for (const ws of [host, guest]) assert.deepEqual(notices(ws), [['idle', 4]]);
    env.advance(4000);
    assert.deepEqual(closed(host), []);
    env.advance(2000);
    for (const ws of [host, guest]) assert.deepEqual(closed(ws), ['idle']);
    assert.equal(countRooms(), 0);
    assert.equal(guest._roomId, null);
  });

  it('預告後投球就取消，重新起算', () => {
    setup();
    const { host, guest, room } = env.match();
    env.advance(9000);
    room.pitcher.say(PITCH.type, PITCH);
    for (const ws of [host, guest]) assert.deepEqual(notices(ws).at(-1), ['idle', null]);
    env.advance(7000);
    assert.equal(countRooms(), 1);
    env.advance(9000);
    assert.equal(countRooms(), 0); // 打者一直不回應也會結束
  });

  it('判定一球也算進展', () => {
    setup();
    const { room } = env.match();
    for (let i = 0; i < 3; i += 1) {
      env.advance(6000);
      room.pitcher.say(PITCH.type, PITCH);
      env.advance(6000);
      room.batter.say('pitch:no_swing');
    }
    assert.equal(countRooms(), 1);
    assert.deepEqual(notices(room.pitcher), []);
  });

  it('心跳、移動站位、不合法的投球與多餘的訊息不算', () => {
    setup();
    const { host, room } = env.match();
    for (let i = 0; i < 14; i += 1) {
      env.advance(1000);
      room.batter?.say('batter:move', { stance: i % 2 });
      room.pitcher?.say('pitch:throw', { pitchType: 'nope' });
      room.batter?.say('pitch:no_swing');
      host.say('player:loaded');
    }
    assert.deepEqual(closed(host), ['idle']);
  });

  it('載入中的一方一直沒載入完也會結束；載入完成算進展', () => {
    setup();
    const host = env.create();
    const slow = env.connect({ loaded: false });
    slow.say('room:join', { roomId: host.last('room:created').roomId });
    env.advance(7000);
    slow.say('player:loaded');
    env.advance(7000);
    assert.equal(countRooms(), 1);

  });

  it('對手一直沒載入完，已載入的一方重送 player:loaded 也不能拖住房間', () => {
    setup();
    const host = env.create();
    const slow = env.connect({ loaded: false });
    slow.say('room:join', { roomId: host.last('room:created').roomId });
    for (let i = 0; i < 14; i += 1) {
      env.advance(1000);
      host.say('player:loaded');
    }
    assert.deepEqual([closed(host), closed(slow)], [['idle'], ['idle']]);
  });

  it('打完的房間不受限制', () => {
    setup();
    const { host, room } = env.match();
    env.playOut(room);
    env.advance(60_000);
    assert.deepEqual(notices(host), []);
    assert.equal(countRooms(), 1);
  });

  it('再來一局重新起算', () => {
    setup();
    const { host, guest, room } = env.match();
    env.playOut(room);
    env.advance(60_000);
    host.say('room:rematch');
    guest.say('room:rematch');
    env.advance(6000);
    assert.equal(countRooms(), 1);
    assert.deepEqual(notices(host), []);
  });

  it('結束的比賽不記戰績', () => {
    const results = [];
    env = setupGame(LIMITS, { onResult: (result) => results.push(result) });
    env.match();
    env.advance(20_000);
    assert.equal(countRooms(), 0);
    assert.deepEqual(results, []);
  });
});
