// server/test/room.test.js
// room.js 的特性測試：固定現有行為，不代表行為正確。
// room.js 的房間存在模組層級的 Map，沒有清除的 API；
// 每個測試都用全新的假連線與全新的房間，不依賴其他測試留下的狀態。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  createRoom,
  joinRoom,
  getRoom,
  getRoomByWs,
  removePlayer,
  broadcast,
  sendTo,
} = require('../room');
const { createFakeWs, lastMessage, messagesOfType } = require('./helpers/fakeWs');

const CLOSED = 3; // 與 ws 套件的 WebSocket.CLOSED 相同

// 建立一間兩人都已加入的房間
function createFullRoom() {
  const pitcher = createFakeWs();
  const batter = createFakeWs();
  const room = createRoom(pitcher);
  joinRoom(room.id, batter);
  return { room, pitcher, batter };
}

describe('createRoom', () => {
  it('房間代碼為 6 個字元且全為大寫', () => {
    const room = createRoom(createFakeWs());

    assert.equal(typeof room.id, 'string');
    assert.equal(room.id.length, 6);
    assert.equal(room.id, room.id.toUpperCase());
  });

  it('初始狀態：state 為 waiting、half 為 top、計數歸零、沒有進行中的投球', () => {
    const room = createRoom(createFakeWs());

    assert.equal(room.state, 'waiting');
    assert.equal(room.half, 'top');
    assert.equal(room.currentPitch, null);
    assert.deepEqual(room.count, {
      strikes: 0,
      balls: 0,
      outs: 0,
      score: { host: 0, guest: 0 },
    });
  });

  it('pitcher 是傳入的連線，batter 為 null', () => {
    const ws = createFakeWs();

    const room = createRoom(ws);

    assert.equal(room.pitcher, ws);
    assert.equal(room.batter, null);
  });

  it('設定連線的 _roomId 與 _role', () => {
    const ws = createFakeWs();

    const room = createRoom(ws);

    assert.equal(ws._roomId, room.id);
    assert.equal(ws._role, 'pitcher');
  });

  it("傳入的連線 _seat 為 'host'（建立房間的一方）", () => {
    const ws = createFakeWs();

    createRoom(ws);

    assert.equal(ws._seat, 'host');
  });

  it("room.battingSeat 為 'guest'：建立方先投球，加入方先打擊", () => {
    const room = createRoom(createFakeWs());

    assert.equal(room.battingSeat, 'guest');
  });

  it('不會送出任何訊息', () => {
    const ws = createFakeWs();

    createRoom(ws);

    assert.deepEqual(ws.sent, []);
  });

  it('每次呼叫建立不同的房間，計數物件各自獨立', () => {
    const first = createRoom(createFakeWs());
    const second = createRoom(createFakeWs());

    assert.notEqual(first, second);
    assert.notEqual(first.id, second.id);
    assert.notEqual(first.count, second.count);
  });
});

describe('joinRoom', () => {
  it("代碼不存在時回傳 { error: 'room_not_found' }，不設定連線的欄位", () => {
    const ws = createFakeWs();

    const result = joinRoom('NO_SUCH_ROOM', ws);

    assert.deepEqual(result, { error: 'room_not_found' });
    assert.equal(ws._roomId, undefined);
    assert.equal(ws._role, undefined);
  });

  it("已有打者時回傳 { error: 'room_full' }，原本的打者不變", () => {
    const { room, batter } = createFullRoom();
    const third = createFakeWs();

    const result = joinRoom(room.id, third);

    assert.deepEqual(result, { error: 'room_full' });
    assert.equal(room.batter, batter);
    assert.equal(third._roomId, undefined);
    assert.equal(third._role, undefined);
  });

  it('成功時回傳 { room }，設定 batter、_role、_roomId，state 變為 pitcher_turn', () => {
    const pitcher = createFakeWs();
    const batter = createFakeWs();
    const room = createRoom(pitcher);

    const result = joinRoom(room.id, batter);

    assert.deepEqual(Object.keys(result), ['room']);
    assert.equal(result.room, room);
    assert.equal(room.batter, batter);
    assert.equal(room.pitcher, pitcher);
    assert.equal(batter._role, 'batter');
    assert.equal(batter._roomId, room.id);
    assert.equal(room.state, 'pitcher_turn');
  });

  it("成功時加入的連線 _seat 為 'guest'，建立方的 _seat 仍為 'host'，battingSeat 不變", () => {
    const { room, pitcher, batter } = createFullRoom();

    assert.equal(batter._seat, 'guest');
    assert.equal(pitcher._seat, 'host');
    assert.equal(room.battingSeat, 'guest');
  });

  // 防護用的測試：加入失敗時本來就不該碰連線，實作前就會通過
  it('代碼不存在時不設定連線的 _seat', () => {
    const ws = createFakeWs();

    joinRoom('NO_SUCH_ROOM', ws);

    assert.equal(ws._seat, undefined);
  });

  it('房間已滿時不設定被拒絕連線的 _seat，房內雙方的 _seat 不變', () => {
    const { room, pitcher, batter } = createFullRoom();
    const third = createFakeWs();

    joinRoom(room.id, third);

    assert.equal(third._seat, undefined);
    assert.equal(pitcher._seat, 'host');
    assert.equal(batter._seat, 'guest');
  });

  it("加入自己等待中的房間時回傳 { error: 'room_full' }，房間與連線都不變", () => {
    const host = createFakeWs();
    const room = createRoom(host);

    assert.deepEqual(joinRoom(room.id, host), { error: 'room_full' });

    assert.equal(room.pitcher, host);
    assert.equal(room.batter, null);
    assert.equal(room.state, 'waiting');
    assert.equal(host._roomId, room.id);
    assert.equal(host._role, 'pitcher');
    assert.equal(host._seat, 'host');
  });

  it('不會送出任何訊息', () => {
    const { pitcher, batter } = createFullRoom();

    assert.deepEqual(pitcher.sent, []);
    assert.deepEqual(batter.sent, []);
  });
});

describe('getRoom', () => {
  it('以代碼找到房間', () => {
    const room = createRoom(createFakeWs());

    assert.equal(getRoom(room.id), room);
  });

  it('找不到時回傳 undefined', () => {
    assert.equal(getRoom('NO_SUCH_ROOM'), undefined);
  });
});

describe('getRoomByWs', () => {
  it('投手與打者的連線都找得到同一間房間', () => {
    const { room, pitcher, batter } = createFullRoom();

    assert.equal(getRoomByWs(pitcher), room);
    assert.equal(getRoomByWs(batter), room);
  });

  it('連線不屬於任何房間時回傳 undefined', () => {
    assert.equal(getRoomByWs(createFakeWs()), undefined);
  });
});

describe('removePlayer', () => {
  it('移除投手後 pitcher 為 null，batter 不變，回傳房間', () => {
    const { room, pitcher, batter } = createFullRoom();

    const result = removePlayer(pitcher);

    assert.equal(result, room);
    assert.equal(room.pitcher, null);
    assert.equal(room.batter, batter);
  });

  it('移除打者後 batter 為 null，pitcher 不變，回傳房間', () => {
    const { room, pitcher, batter } = createFullRoom();

    const result = removePlayer(batter);

    assert.equal(result, room);
    assert.equal(room.batter, null);
    assert.equal(room.pitcher, pitcher);
  });

  it('連線不屬於任何房間時回傳 null', () => {
    assert.equal(removePlayer(createFakeWs()), null);
  });

  it('移除後房間從 Map 刪除，雙方都不再屬於這個房間', () => {
    const { room, pitcher, batter } = createFullRoom();

    removePlayer(pitcher);

    assert.equal(getRoom(room.id), undefined);
    for (const ws of [pitcher, batter]) {
      assert.equal(getRoomByWs(ws), undefined);
      assert.equal(ws._roomId, null);
      assert.equal(ws._role, null);
      assert.equal(ws._seat, null);
    }
  });

  it('等待中的房主離開後，房間從 Map 刪除', () => {
    const host = createFakeWs();
    const room = createRoom(host);

    removePlayer(host);

    assert.equal(getRoom(room.id), undefined);
    assert.deepEqual(joinRoom(room.id, createFakeWs()), { error: 'room_not_found' });
  });
});

describe('broadcast', () => {
  it('雙方都收到 { type, ...payload }', () => {
    const { room, pitcher, batter } = createFullRoom();

    broadcast(room, 'hit:result', { outcome: 'hit', label: 'HIT!' });

    const expected = [{ type: 'hit:result', outcome: 'hit', label: 'HIT!' }];
    assert.deepEqual(pitcher.sent, expected);
    assert.deepEqual(batter.sent, expected);
  });

  it('省略 payload 時訊息只有 type', () => {
    const { room, pitcher, batter } = createFullRoom();

    broadcast(room, 'pitch:confirmed');

    assert.deepEqual(lastMessage(pitcher), { type: 'pitch:confirmed' });
    assert.deepEqual(lastMessage(batter), { type: 'pitch:confirmed' });
  });

  it('readyState 不是 1 的連線不會收到', () => {
    const { room, pitcher, batter } = createFullRoom();
    batter.readyState = CLOSED;

    broadcast(room, 'count:update', { strikes: 1 });

    assert.deepEqual(messagesOfType(pitcher, 'count:update'), [{ type: 'count:update', strikes: 1 }]);
    assert.deepEqual(batter.sent, []);
  });

  it('batter 為 null 時不丟出例外，投手照常收到', () => {
    const pitcher = createFakeWs();
    const room = createRoom(pitcher);

    assert.doesNotThrow(() => broadcast(room, 'game:ready', { role: 'pitcher' }));
    assert.deepEqual(pitcher.sent, [{ type: 'game:ready', role: 'pitcher' }]);
  });

  it('pitcher 為 null 時不丟出例外，打者照常收到', () => {
    const { room, pitcher, batter } = createFullRoom();
    removePlayer(pitcher);

    assert.doesNotThrow(() => broadcast(room, 'opponent:disconnected'));
    assert.deepEqual(batter.sent, [{ type: 'opponent:disconnected' }]);
    assert.deepEqual(pitcher.sent, []);
  });
});

describe('sendTo', () => {
  it('連線收到 { type, ...payload }', () => {
    const ws = createFakeWs();

    sendTo(ws, 'room:created', { roomId: 'ABC123', role: 'pitcher' });

    assert.deepEqual(ws.sent, [{ type: 'room:created', roomId: 'ABC123', role: 'pitcher' }]);
  });

  it('省略 payload 時訊息只有 type', () => {
    const ws = createFakeWs();

    sendTo(ws, 'pitch:confirmed');

    assert.deepEqual(lastMessage(ws), { type: 'pitch:confirmed' });
  });

  it('readyState 不是 1 的連線不會收到', () => {
    const ws = createFakeWs({ readyState: CLOSED });

    sendTo(ws, 'room:error', { error: 'room_full' });

    assert.deepEqual(ws.sent, []);
  });

  it('連線為 null 或 undefined 時不丟出例外', () => {
    assert.doesNotThrow(() => sendTo(null, 'opponent:disconnected', {}));
    assert.doesNotThrow(() => sendTo(undefined, 'opponent:disconnected', {}));
  });
});
