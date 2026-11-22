// server/test/messageHandler.test.js
// messageHandler.js 的特性測試：固定現有行為，不代表行為正確。
// 以假的連線物件直接呼叫 handleMessage / handleDisconnect，不開連接埠。
// 每個測試都建立全新的連線與房間，不依賴其他測試留下的狀態。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { handleMessage } = require('../messageHandler');
const { getRoom } = require('../room');
const { createFakeWs, lastMessage, messagesOfType } = require('./helpers/fakeWs');

const STRIKE_RESULT = { type: 'hit:result', outcome: 'strike', label: 'STRIKE!' };
const BALL_RESULT = { type: 'hit:result', outcome: 'ball', label: 'BALL' };
const HIT_RESULT = { type: 'hit:result', outcome: 'hit', label: 'HIT!' };
const FOUL_RESULT = { type: 'hit:result', outcome: 'foul', label: 'FOUL' };

// 建立 count:update 訊息；未指定的欄位為 0
function countUpdate({ strikes = 0, balls = 0, outs = 0, pitcher = 0, batter = 0 } = {}) {
  return { type: 'count:update', strikes, balls, outs, score: { pitcher, batter } };
}

// 清空多個假連線已收到的訊息，讓後續斷言只看到接下來送出的訊息
function clearSent(...sockets) {
  for (const ws of sockets) ws.sent.length = 0;
}

// host 建立房間（尚無人加入），回傳 host 連線與房間
function createWaitingRoom() {
  const host = createFakeWs();
  handleMessage(host, { type: 'room:create' });
  const room = getRoom(lastMessage(host).roomId);
  return { host, room };
}

// host 建立房間、guest 加入，並清空雙方已收到的訊息。
// 開局時 host 是投手、guest 是打者，房間狀態為 pitcher_turn。
function startGame() {
  const { host, room } = createWaitingRoom();
  const guest = createFakeWs();
  handleMessage(guest, { type: 'room:join', roomId: room.id });
  clearSent(host, guest);
  return { host, guest, room };
}

// 由目前的投手投一顆球；未指定時為好球帶中央的直球
function throwPitch(room, { pitchType = 'fastball', targetX = 0, targetY = 0, speed = 0.8 } = {}) {
  handleMessage(room.pitcher, { type: 'pitch:throw', pitchType, targetX, targetY, speed });
}

// 記下房間目前可觀察的狀態，用來確認被忽略的訊息沒有改動任何東西
function snapshot(room) {
  return {
    state: room.state,
    half: room.half,
    currentPitch: room.currentPitch,
    count: structuredClone(room.count),
    pitcher: room.pitcher,
    batter: room.batter,
  };
}

describe('room:create', () => {
  it("送出者收到 room:created，帶 roomId 與 role: 'pitcher'", () => {
    const host = createFakeWs();

    handleMessage(host, { type: 'room:create' });

    assert.equal(host.sent.length, 1);
    const created = host.sent[0];
    assert.deepEqual(Object.keys(created).sort(), ['role', 'roomId', 'type']);
    assert.equal(created.type, 'room:created');
    assert.equal(created.role, 'pitcher');
    assert.equal(created.roomId, host._roomId);
  });

  it('roomId 對應到一間等待中的房間，送出者是投手', () => {
    const host = createFakeWs();

    handleMessage(host, { type: 'room:create' });

    const room = getRoom(lastMessage(host).roomId);
    assert.equal(room.state, 'waiting');
    assert.equal(room.pitcher, host);
    assert.equal(room.batter, null);
  });
});

describe('room:join', () => {
  it('成功時雙方各收到 game:ready 與各自的 role', () => {
    const { host, room } = createWaitingRoom();
    const guest = createFakeWs();
    clearSent(host);

    handleMessage(guest, { type: 'room:join', roomId: room.id });

    assert.deepEqual(host.sent, [{ type: 'game:ready', role: 'pitcher' }]);
    assert.deepEqual(guest.sent, [{ type: 'game:ready', role: 'batter' }]);
    assert.equal(room.batter, guest);
    assert.equal(room.state, 'pitcher_turn');
  });

  it('代碼不存在時送出者收到 room:error / room_not_found', () => {
    const guest = createFakeWs();

    handleMessage(guest, { type: 'room:join', roomId: 'NO_SUCH_ROOM' });

    assert.deepEqual(guest.sent, [{ type: 'room:error', error: 'room_not_found' }]);
  });

  it('沒有帶 roomId 時送出者收到 room:error / room_not_found', () => {
    const guest = createFakeWs();

    handleMessage(guest, { type: 'room:join' });

    assert.deepEqual(guest.sent, [{ type: 'room:error', error: 'room_not_found' }]);
  });

  it('房間已滿時送出者收到 room:error / room_full，房內雙方不受影響', () => {
    const { host, guest, room } = startGame();
    const third = createFakeWs();
    const before = snapshot(room);

    handleMessage(third, { type: 'room:join', roomId: room.id });

    assert.deepEqual(third.sent, [{ type: 'room:error', error: 'room_full' }]);
    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });
});

describe('pitch:throw', () => {
  it('狀態為 pitcher_turn 時，打者收到 pitch:incoming，投手收到 pitch:confirmed', () => {
    const { host, guest } = startGame();

    handleMessage(host, {
      type: 'pitch:throw',
      pitchType: 'curveball',
      targetX: 0.25,
      targetY: -0.5,
      speed: 0.7,
    });

    assert.deepEqual(guest.sent, [
      { type: 'pitch:incoming', pitchType: 'curveball', targetX: 0.25, targetY: -0.5, speed: 0.7 },
    ]);
    assert.deepEqual(host.sent, [{ type: 'pitch:confirmed' }]);
  });

  it('房間狀態變為 ball_in_flight，並記下這一球（不含 speed）', () => {
    const { host, room } = startGame();

    handleMessage(host, {
      type: 'pitch:throw',
      pitchType: 'curveball',
      targetX: 0.25,
      targetY: -0.5,
      speed: 0.7,
    });

    assert.equal(room.state, 'ball_in_flight');
    assert.deepEqual(room.currentPitch, { type: 'curveball', targetX: 0.25, targetY: -0.5 });
  });

  it('房間還在 waiting 時沒有任何訊息送出，狀態不變', () => {
    const { host, room } = createWaitingRoom();
    clearSent(host);
    const before = snapshot(room);

    handleMessage(host, { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1 });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(snapshot(room), before);
  });

  it('球已在飛行中（ball_in_flight）時再投一次會被忽略，原本那一球不變', () => {
    const { host, guest, room } = startGame();
    throwPitch(room, { targetX: 0.1, targetY: 0.2 });
    clearSent(host, guest);
    const before = snapshot(room);

    handleMessage(host, { type: 'pitch:throw', pitchType: 'slider', targetX: 0.9, targetY: 0.9, speed: 1 });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });

  it('連線不屬於任何房間時沒有任何訊息送出、不丟出例外', () => {
    const stranger = createFakeWs();

    assert.doesNotThrow(() => {
      handleMessage(stranger, { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1 });
    });
    assert.deepEqual(stranger.sent, []);
  });

  // 現況：伺服器不驗證送出者的角色（spec 第 8 節列為不在範圍內），這裡只是把它固定下來
  it('由打者送出時同樣被接受：仍是打者收到 pitch:incoming、投手收到 pitch:confirmed', () => {
    const { host, guest, room } = startGame();

    handleMessage(guest, { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1 });

    assert.equal(messagesOfType(guest, 'pitch:incoming').length, 1);
    assert.equal(guest.sent.length, 1);
    assert.deepEqual(host.sent, [{ type: 'pitch:confirmed' }]);
    assert.equal(room.state, 'ball_in_flight');
  });
});

describe('swing:attempt', () => {
  it('安打：雙方依序收到 hit:result 與 count:update，房間狀態回到 pitcher_turn', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0 });

    const expected = [HIT_RESULT, countUpdate({ batter: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 0, score: { pitcher: 0, batter: 1 } });
  });

  it('界外：方向以這一球的 targetX 為基準，偏差 0.5 時 strikes 加 1', () => {
    const { host, guest, room } = startGame();
    throwPitch(room, { targetX: 0.5 });
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0 });

    const expected = [FOUL_RESULT, countUpdate({ strikes: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
  });

  it('揮空（timing 1.6）：好球', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.6, directionX: 0 });

    const expected = [STRIKE_RESULT, countUpdate({ strikes: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
  });

  it('對好球帶外的球揮空仍是好球，不是壞球', () => {
    const { host, guest, room } = startGame();
    throwPitch(room, { targetX: 1.5 });
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.6, directionX: 1.5 });

    assert.deepEqual(guest.sent, [STRIKE_RESULT, countUpdate({ strikes: 1 })]);
    assert.deepEqual(host.sent, [STRIKE_RESULT, countUpdate({ strikes: 1 })]);
  });

  it('狀態為 pitcher_turn（還沒投球）時被忽略', () => {
    const { host, guest, room } = startGame();
    const before = snapshot(room);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0 });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });

  it('同一球的第二次揮棒被忽略', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0 });
    clearSent(host, guest);
    const before = snapshot(room);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0 });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });

  it('連線不屬於任何房間時沒有任何訊息送出、不丟出例外', () => {
    const stranger = createFakeWs();

    assert.doesNotThrow(() => {
      handleMessage(stranger, { type: 'swing:attempt', timing: 1.0, directionX: 0 });
    });
    assert.deepEqual(stranger.sent, []);
  });
});

describe('pitch:no_swing', () => {
  it('好球帶內：雙方依序收到 hit:result（strike）與 count:update，房間狀態回到 pitcher_turn', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'pitch:no_swing' });

    const expected = [STRIKE_RESULT, countUpdate({ strikes: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
    assert.deepEqual(room.count, { strikes: 1, balls: 0, outs: 0, score: { pitcher: 0, batter: 0 } });
  });

  it('好球帶外：壞球', () => {
    const { host, guest, room } = startGame();
    throwPitch(room, { targetX: 1.5 });
    clearSent(host, guest);

    handleMessage(guest, { type: 'pitch:no_swing' });

    const expected = [BALL_RESULT, countUpdate({ balls: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
  });

  it('訊息裡帶了 timing 與 directionX 也不會被當成揮棒', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'pitch:no_swing', timing: 1.0, directionX: 0 });

    assert.deepEqual(guest.sent, [STRIKE_RESULT, countUpdate({ strikes: 1 })]);
  });

  it('計數會跨球累計：兩好球後第三個好球為出局，outs 加 1、球數歸零', () => {
    const { host, guest, room } = startGame();
    for (let i = 0; i < 2; i += 1) {
      throwPitch(room);
      handleMessage(guest, { type: 'pitch:no_swing' });
    }
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'pitch:no_swing' });

    const expected = [STRIKE_RESULT, countUpdate({ outs: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
    assert.equal(room.half, 'top');
  });

  it('第四個壞球：球數歸零，不加分，也沒有額外的訊息', () => {
    const { host, guest, room } = startGame();
    for (let i = 0; i < 3; i += 1) {
      throwPitch(room, { targetY: 1.5 });
      handleMessage(guest, { type: 'pitch:no_swing' });
    }
    throwPitch(room, { targetY: 1.5 });
    clearSent(host, guest);

    handleMessage(guest, { type: 'pitch:no_swing' });

    const expected = [BALL_RESULT, countUpdate()];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
  });

  it('狀態為 pitcher_turn（還沒投球）時被忽略', () => {
    const { host, guest, room } = startGame();
    const before = snapshot(room);

    handleMessage(guest, { type: 'pitch:no_swing' });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });

  it('連線不屬於任何房間時沒有任何訊息送出、不丟出例外', () => {
    const stranger = createFakeWs();

    assert.doesNotThrow(() => handleMessage(stranger, { type: 'pitch:no_swing' }));
    assert.deepEqual(stranger.sent, []);
  });
});

describe('未知的訊息', () => {
  it('未知的 type 不丟出例外、不送出訊息、不改變房間', () => {
    const { host, guest, room } = startGame();
    const before = snapshot(room);

    assert.doesNotThrow(() => handleMessage(host, { type: 'chat:message', text: 'hi' }));

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });

  it('沒有 type 的訊息不丟出例外、不送出訊息', () => {
    const stranger = createFakeWs();

    assert.doesNotThrow(() => handleMessage(stranger, {}));
    assert.deepEqual(stranger.sent, []);
  });
});
