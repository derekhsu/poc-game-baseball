// 對手在第一球前離開時保留房間，以及打完後再來一局。以假的連線物件直接呼叫 handleMessage。
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { configure, handleMessage, handleDisconnect } = require('../messageHandler');
const { clearRooms, countRooms, getRoom } = require('../room');
const { setPublic, createRoomListPusher } = require('../publicRooms');
const { createFakeWs, lastMessage, messagesOfType } = require('./helpers/fakeWs');

afterEach(() => {
  configure({});
  clearRooms();
});

const clearSent = (...sockets) => {
  for (const ws of sockets) ws.sent.length = 0;
};
const types = (ws) => ws.sent.map((m) => m.type);
const PITCH = { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };

function createRoom(options) {
  const host = createFakeWs(options);
  handleMessage(host, { type: 'room:create' });
  return { host, room: getRoom(lastMessage(host).roomId) };
}
function join(room, options) {
  const guest = createFakeWs(options);
  handleMessage(guest, { type: 'room:join', roomId: room.id });
  return guest;
}
function start(options) {
  const { host, room } = createRoom(options);
  const guest = join(room);
  clearSent(host, guest);
  return { host, guest, room };
}
// 好球帶中央、不揮棒：每三球一個出局
function playOut(room) {
  while (room.state !== 'game_over') {
    handleMessage(room.pitcher, PITCH);
    handleMessage(room.batter, { type: 'pitch:no_swing' });
  }
}
function finish() {
  const game = start();
  playOut(game.room);
  clearSent(game.host, game.guest);
  return game;
}
const rematch = (ws) => handleMessage(ws, { type: 'room:rematch' });

function assertWaiting(room, host, guest) {
  assert.equal(getRoom(room.id), room);
  assert.equal(room.state, 'waiting');
  assert.equal(room.pitcher, host);
  assert.equal(room.batter, null);
  assert.equal(room.matchId, null);
  assert.deepEqual([guest._roomId, guest._role, guest._seat], [null, null, null]);
  assert.deepEqual([host._roomId, host._role, host._seat], [room.id, 'pitcher', 'host']);
}

describe('第一球前對手離開', () => {
  it('開賽後還沒投球：房主回到等待，先收到 room:waiting 再收到公開狀態', () => {
    const { host, guest, room } = start();
    handleDisconnect(guest);
    assertWaiting(room, host, guest);
    assert.deepEqual(host.sent, [
      { type: 'room:waiting', role: 'pitcher', seat: 'host' },
      { type: 'room:public', enabled: false },
    ]);
  });

  it('雙方載入中離開也一樣', () => {
    const { host, room } = createRoom({ isLoaded: false });
    const guest = join(room);
    assert.equal(room.state, 'loading');
    handleDisconnect(guest);
    assertWaiting(room, host, guest);
  });

  it('不合法的投球不算投過', () => {
    const { host, guest, room } = start();
    handleMessage(host, { ...PITCH, targetX: 9 });
    handleDisconnect(guest);
    assertWaiting(room, host, guest);
  });

  it('投過球後離開照舊結束：房間刪除', () => {
    const { host, guest, room } = start();
    handleMessage(host, PITCH);
    clearSent(host);
    handleDisconnect(guest);
    assert.deepEqual(host.sent, [{ type: 'opponent:disconnected' }]);
    assert.equal(getRoom(room.id), undefined);
  });

  it('房主離開照舊刪除房間', () => {
    const { host, guest, room } = start();
    handleDisconnect(host);
    assert.deepEqual(guest.sent, [{ type: 'opponent:disconnected' }]);
    assert.equal(getRoom(room.id), undefined);
  });

  it('guest 建立新房或加入別的房間也算離開', () => {
    const first = start();
    handleMessage(first.guest, { type: 'room:create' });
    assert.equal(first.room.state, 'waiting');
    assert.equal(first.guest._seat, 'host');

    const second = start();
    handleMessage(second.guest, { type: 'room:join', roomId: first.room.id });
    // first.guest 已是別間的房主，first 原本的房主仍在等
    assert.equal(second.room.state, 'waiting');
    assert.equal(first.room.batter, second.guest);
  });

  it('連續三個人加入又離開，房間與代碼都保留，每次一組新的 matchId', () => {
    const { host, room } = createRoom();
    const ids = new Set();
    for (let i = 0; i < 3; i += 1) {
      const guest = join(room);
      ids.add(room.matchId);
      handleDisconnect(guest);
      assertWaiting(room, host, guest);
    }
    assert.equal(ids.size, 3);
    assert.equal(messagesOfType(host, 'room:waiting').length, 3);
  });

  it('離開後第二個人加入可以打完整場', () => {
    const { host, room } = createRoom();
    handleDisconnect(join(room));
    const guest = join(room);
    clearSent(host, guest);
    playOut(room);
    for (const ws of [host, guest]) assert.equal(messagesOfType(ws, 'game:over').length, 1);
  });

  it('公開的房間換一組列表代碼，重新算等待時間', () => {
    const { host, room } = createRoom();
    setPublic(host, true);
    const oldListId = room.listId;
    const guest = join(room);
    assert.equal(room.listId, null);
    room.createdAt -= 100000;
    clearSent(host);
    handleDisconnect(guest);
    assert.equal(typeof room.listId, 'string');
    assert.notEqual(room.listId, oldListId);
    assert.ok(Date.now() - room.createdAt < 1000);
    assert.deepEqual(host.sent[1], { type: 'room:public', enabled: true });
  });

  it('觀眾留在房間收到 waiting 快照，房主重新收到觀戰狀態，下一位加入時接著看', () => {
    const { host, room } = createRoom();
    handleMessage(host, { type: 'room:set_spectating', enabled: true });
    const spectator = createFakeWs();
    handleMessage(spectator, { type: 'room:spectate', watchId: room.watchId });
    const guest = join(room);
    clearSent(host, spectator);
    handleDisconnect(guest);
    assert.deepEqual(types(host), ['room:waiting', 'room:public', 'room:spectating']);
    assert.deepEqual(host.sent[2], { type: 'room:spectating', enabled: true, watching: 1, watchId: room.watchId });
    assert.deepEqual(types(spectator), ['spectate:state']);
    assert.equal(spectator.sent[0].state, 'waiting');
    join(room);
    assert.equal(lastMessage(spectator).state, 'pitcher_turn');
  });

  it('房間已滿額時 guest 不能藉建立新房讓房間數超過上限', () => {
    const { guest, room } = start();
    configure({ maxRooms: countRooms() });
    clearSent(guest);
    handleMessage(guest, { type: 'room:create' });
    assert.deepEqual(guest.sent, [{ type: 'room:error', error: 'room_limit' }]);
    assert.equal(room.batter, guest);
    assert.equal(countRooms(), 1);
  });
});

describe('打完後離開', () => {
  for (const leaver of ['host', 'guest']) {
    it(`${leaver} 離開：房間刪除，另一方收到帶 finished 的通知`, () => {
      const game = finish();
      const stayer = leaver === 'host' ? game.guest : game.host;
      handleDisconnect(game[leaver]);
      assert.deepEqual(stayer.sent, [{ type: 'opponent:disconnected', finished: true }]);
      assert.equal(getRoom(game.room.id), undefined);
    });
  }
});

describe('再來一局', () => {
  it('只有一方按：兩人都知道狀態，房間不變', () => {
    const { host, guest, room } = finish();
    rematch(guest);
    assert.deepEqual(guest.sent, [{ type: 'room:rematch', you: true, opponent: false }]);
    assert.deepEqual(host.sent, [{ type: 'room:rematch', you: false, opponent: true }]);
    assert.equal(room.state, 'game_over');
  });

  it('重複按只回覆送出的人，房間與對手都不受影響', () => {
    const { host, guest, room } = finish();
    rematch(guest);
    clearSent(host, guest);
    rematch(guest);
    assert.deepEqual(guest.sent, [{ type: 'room:rematch', you: true, opponent: false }]);
    assert.deepEqual(host.sent, []);
    assert.equal(room.state, 'game_over');
  });

  it('兩人都按：同一個房間從頭開始，房主先投，matchId 換新', () => {
    const { host, guest, room } = finish();
    const oldMatch = room.matchId;
    assert.equal(room.pitcher, guest);
    rematch(host);
    rematch(guest);
    assert.equal(room.state, 'pitcher_turn');
    assert.equal(room.pitcher, host);
    assert.equal(room.batter, guest);
    assert.deepEqual([host._role, guest._role], ['pitcher', 'batter']);
    assert.equal(room.half, 'top');
    assert.equal(room.battingSeat, 'guest');
    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 0, score: { host: 0, guest: 0 } });
    assert.equal(room.currentPitch, null);
    assert.notEqual(room.matchId, oldMatch);
    assert.deepEqual(lastMessage(host), { type: 'game:ready', role: 'pitcher', seat: 'host', names: { host: null, guest: null } });
    assert.deepEqual(lastMessage(guest), { type: 'game:ready', role: 'batter', seat: 'guest', names: { host: null, guest: null } });

    // 新的一場打得完，先後與勝負照常
    clearSent(host, guest);
    playOut(room);
    assert.equal(messagesOfType(host, 'inning:switch').length, 1);
    assert.equal(messagesOfType(host, 'game:over').length, 1);
    rematch(host);
    assert.equal(lastMessage(guest).opponent, true);
  });

  it('再來一局後第一球前 guest 離開：房主回到等待', () => {
    const { host, guest, room } = finish();
    rematch(host);
    rematch(guest);
    clearSent(host);
    handleDisconnect(guest);
    assertWaiting(room, host, guest);
    assert.equal(lastMessage(host).type, 'room:public');
  });

  it('比賽中、等待中、觀戰者與不在房間的人送出時沒有作用', () => {
    const { host, guest, room } = start();
    const waiting = createRoom();
    const stranger = createFakeWs();
    clearSent(waiting.host);
    for (const ws of [host, guest, waiting.host, stranger]) rematch(ws);
    assert.deepEqual([host.sent, guest.sent, waiting.host.sent, stranger.sent], [[], [], [], []]);
    assert.equal(room.state, 'pitcher_turn');
  });

  it('觀戰者送出沒有作用，也收不到 room:rematch', () => {
    const { host, room } = createRoom();
    handleMessage(host, { type: 'room:set_spectating', enabled: true });
    const spectator = createFakeWs();
    handleMessage(spectator, { type: 'room:spectate', watchId: room.watchId });
    const guest = join(room);
    playOut(room);
    clearSent(spectator, host);
    rematch(spectator);
    rematch(guest);
    assert.deepEqual(spectator.sent, []);
    assert.deepEqual(types(host), ['room:rematch']);
  });

  it('公開而且開放觀戰的房間，再來一局後重新列為比賽中', async () => {
    const { host, room } = createRoom();
    handleMessage(host, { type: 'room:set_spectating', enabled: true });
    setPublic(host, true);
    const guest = join(room);
    playOut(room);
    const visitor = createFakeWs();
    const pusher = createRoomListPusher({ getSockets: () => [visitor], maxListed: 10, pushMs: 0 });
    pusher.sync();
    assert.equal(lastMessage(visitor).playing.length, 0);
    rematch(host);
    rematch(guest);
    pusher.sync();
    await new Promise((done) => setTimeout(done, 5));
    assert.equal(lastMessage(visitor).playing.length, 1);
    pusher.stop();
  });
});
