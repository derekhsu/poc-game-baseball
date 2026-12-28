// 公開房間：開關、以列表代碼加入、列表的內容與推送時機。
// 經由 gameServer 收送訊息，與真正的連線走同一條路，但不開連接埠。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer } = require('../gameServer');
const { DEFAULTS, readConfig } = require('../config');
const { getRoom } = require('../room');
const { lastMessage, messagesOfType } = require('./helpers/fakeWs');

const PUSH_MS = DEFAULTS.ROOM_LIST_PUSH_MS;
const EMPTY = { type: 'room:list', waiting: [], playing: [] };
const PITCH = { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };

// 心跳間隔拉長，測試快轉時間時連線才不會因為沒有回覆而中斷
function setup(env = {}) {
  const logs = [];
  const game = createGameServer({ config: readConfig({ HEARTBEAT_MS: '3600000', ...env }), log: (line) => logs.push(line) });
  const join = ({ isLoaded = true } = {}) => {
    const ws = {
      readyState: 1,
      sent: [],
      closed: null,
      send(raw) { ws.sent.push(JSON.parse(raw)); },
      close(...args) { ws.closed = args; ws.readyState = 2; },
      say: (type, payload = {}) => game.receive(ws, JSON.stringify({ type, ...payload })),
      lists: () => messagesOfType(ws, 'room:list'),
      list: () => messagesOfType(ws, 'room:list').at(-1),
    };
    game.accept(ws);
    if (isLoaded) ws.say('player:loaded');
    return ws;
  };
  const openRoom = ({ isPublic = true, spectate = false, ...options } = {}) => {
    const host = join(options);
    host.say('room:create');
    const { roomId } = lastMessage(host);
    if (spectate) host.say('room:set_spectating', { enabled: true });
    const watchId = lastMessage(host).watchId;
    if (isPublic) host.say('room:set_public', { enabled: true });
    return { host, room: getRoom(roomId), roomId, watchId };
  };
  return { game, join, openRoom, logs };
}

const push = () => mock.timers.tick(PUSH_MS);

function playHalf(room) {
  const { half } = room;
  for (let i = 0; i < 9; i += 1) {
    room.pitcher.say('pitch:throw', PITCH);
    room.batter.say('pitch:no_swing');
  }
  assert.ok(room.half !== half || room.state === 'game_over');
}

let env;
beforeEach(() => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  env = setup();
});
afterEach(() => {
  env.game.close();
  mock.timers.reset();
});

describe('公開的開關', () => {
  it('預設私人；房主開啟後得到回應，回應不含列表代碼', () => {
    const visitor = env.join();
    const { host } = env.openRoom({ isPublic: false });
    assert.equal(messagesOfType(host, 'room:public').length, 0);
    push();
    assert.deepEqual(visitor.lists(), [EMPTY]);

    host.say('room:set_public', { enabled: true });
    assert.deepEqual(lastMessage(host), { type: 'room:public', enabled: true });
    push();
    assert.equal(visitor.list().waiting.length, 1);
    host.say('room:set_public', { enabled: false });
    assert.deepEqual(lastMessage(host), { type: 'room:public', enabled: false });
    push();
    assert.deepEqual(visitor.list(), EMPTY);
  });

  it('只有房主在等待對手時能改；內容不合法或不在房間裡時忽略', () => {
    const { host, room } = env.openRoom({ isPublic: false });
    const stranger = env.join();
    stranger.say('room:set_public', { enabled: true });
    for (const enabled of [undefined, null, 1, 'true', {}]) host.say('room:set_public', { enabled });
    assert.equal(room.isPublic, false);

    const guest = env.join({ isLoaded: false });
    guest.say('room:join', { roomId: room.id });
    assert.equal(room.state, 'loading');
    for (const ws of [host, guest]) ws.say('room:set_public', { enabled: true });
    guest.say('player:loaded');
    assert.equal(room.state, 'pitcher_turn');
    for (const ws of [host, guest]) ws.say('room:set_public', { enabled: true });
    assert.equal(room.isPublic, false);
    assert.equal(messagesOfType(host, 'room:public').length, 0);
  });
});

describe('從列表加入', () => {
  it('以列表代碼加入，結果與輸入房間代碼相同；加入者看不到房間代碼', () => {
    const { host, roomId } = env.openRoom();
    const guest = env.join();
    const [{ listId }] = guest.list().waiting;
    assert.ok(listId.length >= 12);
    guest.say('room:join_public', { listId });
    assert.deepEqual(lastMessage(guest), { type: 'game:ready', role: 'batter', seat: 'guest', names: { host: null, guest: null } });
    assert.deepEqual(lastMessage(host), { type: 'game:ready', role: 'pitcher', seat: 'host', names: { host: null, guest: null } });
    assert.ok(!JSON.stringify(guest.sent).includes(roomId));
  });

  it('兩人同時加入：先到的開賽，後到的留在首頁並立刻收到新的列表', () => {
    const { room } = env.openRoom();
    const [first, second] = [env.join(), env.join()];
    const { listId } = first.list().waiting[0];
    first.say('room:join_public', { listId });
    second.say('room:join_public', { listId });
    assert.equal(room.batter, first);
    assert.deepEqual(second.sent.slice(-2), [{ type: 'room:error', error: 'public_room_gone' }, EMPTY]);
  });

  it('取消公開、再次公開、有人用房間代碼加入、房主離開後，舊的列表代碼都失效，原因相同', () => {
    const visitor = env.join();
    const tryOld = (listId) => {
      visitor.say('room:join_public', { listId });
      assert.deepEqual(messagesOfType(visitor, 'room:error').at(-1), { type: 'room:error', error: 'public_room_gone' });
      assert.equal(messagesOfType(visitor, 'game:ready').length, 0);
    };
    const { host, roomId } = env.openRoom();
    push();
    const old = visitor.list().waiting[0].listId;
    host.say('room:set_public', { enabled: false });
    tryOld(old);
    host.say('room:set_public', { enabled: true });
    tryOld(old);
    const { listId } = visitor.list().waiting[0];
    assert.notEqual(listId, old);
    env.join().say('room:join', { roomId });
    tryOld(listId);

    const other = env.openRoom();
    push();
    const last = visitor.list().waiting[0].listId;
    env.game.leave(other.host);
    tryOld(last);
  });

  it('奇怪的代碼、私人房間與房間代碼都找不到，不會加入任何房間', () => {
    const { room, roomId } = env.openRoom({ isPublic: false });
    const visitor = env.join();
    const values = [undefined, null, 1, {}, [], '', roomId, 'x'.repeat(100)];
    for (const listId of values) visitor.say('room:join_public', { listId });
    assert.equal(messagesOfType(visitor, 'room:error').filter((m) => m.error === 'public_room_gone').length, values.length);
    assert.equal(room.batter, null);
  });

  it('在等待自己的房間時加入別人的：舊房間關閉；失敗時保留', () => {
    const mine = env.openRoom();
    mine.host.say('room:join_public', { listId: 'nope' });
    assert.equal(getRoom(mine.roomId), mine.room);
    const visitor = env.join();
    env.openRoom();
    push();
    const { listId } = visitor.list().waiting[1];
    mine.host.say('room:join_public', { listId });
    assert.equal(getRoom(mine.roomId), undefined);
    assert.equal(lastMessage(mine.host).seat, 'guest');
  });
});

describe('列表的內容', () => {
  it('等最久的在前，時間是已經過多久，不含時刻與房間代碼', () => {
    const a = env.openRoom({ spectate: true });
    mock.timers.tick(60000);
    const b = env.openRoom();
    mock.timers.tick(5400);
    const visitor = env.join();
    const { waiting, playing } = visitor.list();
    assert.deepEqual(waiting.map((r) => r.waitedSec), [65, 5]);
    assert.deepEqual(waiting.map((r) => Object.keys(r).sort()), [['listId', 'name', 'waitedSec'], ['listId', 'name', 'waitedSec']]);
    assert.deepEqual(playing, []);
    const text = JSON.stringify(visitor.sent);
    for (const secret of [a.roomId, b.roomId, a.watchId]) assert.ok(!text.includes(secret));
  });

  it('公開而且開放觀戰的比賽，從載入中到打完之前都看得到人數；沒有比分', () => {
    const { room, watchId, roomId } = env.openRoom({ spectate: true });
    const guest = env.join({ isLoaded: false });
    guest.say('room:join', { roomId });
    const visitor = env.join();
    assert.deepEqual(visitor.list(), { type: 'room:list', waiting: [], playing: [{ watchId, watching: 0, names: { host: null, guest: null } }] });
    guest.say('player:loaded');
    const watcher = env.join();
    watcher.say('room:spectate', { watchId });
    assert.equal(lastMessage(watcher).state, 'pitcher_turn');
    push();
    assert.deepEqual(visitor.list().playing, [{ watchId, watching: 1, names: { host: null, guest: null } }]);
    const before = visitor.lists().length;
    playHalf(room);
    push();
    assert.equal(visitor.lists().length, before); // 比賽的進展不影響列表
    playHalf(room);
    assert.equal(room.state, 'game_over');
    push();
    assert.deepEqual(visitor.list(), EMPTY);
  });

  it('只公開或只開放觀戰的比賽都不出現；私人房間的任何變化都不會觸發推送', () => {
    const visitor = env.join();
    const secret = env.openRoom({ isPublic: false, spectate: true });
    push();
    env.join().say('room:spectate', { watchId: secret.watchId });
    push();
    env.join().say('room:join', { roomId: secret.roomId });
    push();
    env.game.leave(secret.host);
    push();
    assert.equal(visitor.lists().length, 1);

    const { roomId } = env.openRoom();
    env.join().say('room:join', { roomId });
    push();
    assert.deepEqual(visitor.list(), EMPTY);
  });

  it('筆數有上限，等待對手的優先', () => {
    env.game.close();
    env = setup({ MAX_LISTED_ROOMS: '3' });
    const live = env.openRoom({ spectate: true });
    env.join().say('room:join', { roomId: live.roomId });
    env.openRoom();
    env.openRoom();
    const visitor = env.join();
    assert.deepEqual([visitor.list().waiting.length, visitor.list().playing.length], [2, 1]);
    env.openRoom();
    env.openRoom();
    push();
    assert.deepEqual([visitor.list().waiting.length, visitor.list().playing.length], [3, 0]);
  });
});

describe('列表的推送', () => {
  it('只送給在首頁的人；在房間裡與觀戰中的人不會收到', () => {
    const live = env.openRoom({ spectate: true });
    const guest = env.join();
    guest.say('room:join', { roomId: live.roomId });
    const watcher = env.join();
    watcher.say('room:spectate', { watchId: live.watchId });
    const waiting = env.openRoom();
    const visitor = env.join();
    const inside = [live.host, guest, watcher, waiting.host];
    const before = inside.map((ws) => ws.lists().length);
    env.openRoom();
    push();
    assert.equal(visitor.list().waiting.length, 2);
    assert.deepEqual(inside.map((ws) => ws.lists().length), before);
  });

  it('變動集中後才送，間隔至少 ROOM_LIST_PUSH_MS；變回原樣就不送', () => {
    const visitor = env.join();
    env.openRoom();
    env.openRoom();
    mock.timers.tick(PUSH_MS - 1);
    assert.equal(visitor.lists().length, 1);
    mock.timers.tick(1);
    assert.equal(visitor.lists().length, 2);
    assert.equal(visitor.list().waiting.length, 2);
    mock.timers.tick(PUSH_MS * 10); // 只有等待時間變長，不算變動
    assert.equal(visitor.lists().length, 2);

    const { host } = env.openRoom();
    env.game.leave(host);
    push();
    assert.equal(visitor.lists().length, 2);
  });

  it('對手離開後回到首頁的人，立刻收到一次最新的列表', () => {
    const { host, roomId } = env.openRoom({ isPublic: false });
    const guest = env.join();
    guest.say('room:join', { roomId });
    env.openRoom();
    const before = guest.lists().length;
    env.game.leave(host);
    assert.equal(guest.lists().length, before + 1);
    assert.deepEqual(guest.sent.slice(-2).map((m) => m.type), ['opponent:disconnected', 'room:list']);
    assert.equal(guest.list().waiting.length, 1);
  });

  it('沒有要送的變動時不留計時器；停止服務後不再推送', () => {
    const timers = mock.method(globalThis, 'setTimeout');
    const visitor = env.join();
    for (let i = 0; i < 5; i += 1) visitor.say('heartbeat');
    env.openRoom({ isPublic: false });
    assert.equal(timers.mock.callCount(), 0);
    env.openRoom();
    assert.equal(timers.mock.callCount(), 1);
    timers.mock.restore();
    env.game.close();
    visitor.readyState = 1;
    push();
    assert.equal(visitor.lists().length, 1);
  });

  it('人數已滿而被拒絕的連線不會收到列表', () => {
    env.game.close();
    env = setup({ MAX_CONNECTIONS: '1' });
    env.join();
    assert.equal(env.join().lists().length, 0);
  });

  it('房間數達上限時留在首頁，列表照常更新', () => {
    env.game.close();
    env = setup({ MAX_ROOMS: '1' });
    const { host } = env.openRoom();
    const visitor = env.join();
    visitor.say('room:create');
    assert.equal(lastMessage(visitor).error, 'room_limit');
    env.game.leave(host);
    push();
    assert.deepEqual(visitor.list(), EMPTY);
  });
});
