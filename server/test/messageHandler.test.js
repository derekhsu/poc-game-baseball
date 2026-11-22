// server/test/messageHandler.test.js
// messageHandler.js 的特性測試：固定現有行為，不代表行為正確。
// 以假的連線物件直接呼叫 handleMessage / handleDisconnect，不開連接埠。
// 每個測試都建立全新的連線與房間，不依賴其他測試留下的狀態。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { handleMessage, handleInningOver, handleDisconnect } = require('../messageHandler');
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

// 由目前的打者打一支安打：好球帶中央的球，時機完美、方向正對落點
function playHit(room) {
  throwPitch(room);
  handleMessage(room.batter, { type: 'swing:attempt', timing: 1.0, directionX: 0 });
}

// 由目前的打者連續放過好球帶中央的球，共 strikes 個好球
function playCalledStrikes(room, strikes) {
  for (let i = 0; i < strikes; i += 1) {
    throwPitch(room);
    handleMessage(room.batter, { type: 'pitch:no_swing' });
  }
}

// 把目前的半局打到「兩出局兩好球、下一球已投出」，再清空雙方的訊息。
// 接下來只要打者不揮棒，就是這個半局的第三個出局。
function playUntilLastStrike(room, ...sockets) {
  playCalledStrikes(room, 8);
  throwPitch(room);
  clearSent(...sockets);
}

// 以 9 個未揮棒的好球結束目前的半局
function retireSide(room) {
  playCalledStrikes(room, 9);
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
  it("送出者收到 room:created，帶 roomId、role: 'pitcher' 與 seat: 'host'", () => {
    const host = createFakeWs();

    handleMessage(host, { type: 'room:create' });

    assert.equal(host.sent.length, 1);
    const created = host.sent[0];
    assert.deepEqual(Object.keys(created).sort(), ['role', 'roomId', 'seat', 'type']);
    assert.equal(created.type, 'room:created');
    assert.equal(created.role, 'pitcher');
    assert.equal(created.seat, 'host');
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
  it('成功時雙方各收到 game:ready 與各自的 role 及 seat', () => {
    const { host, room } = createWaitingRoom();
    const guest = createFakeWs();
    clearSent(host);

    handleMessage(guest, { type: 'room:join', roomId: room.id });

    assert.deepEqual(host.sent, [{ type: 'game:ready', role: 'pitcher', seat: 'host' }]);
    assert.deepEqual(guest.sent, [{ type: 'game:ready', role: 'batter', seat: 'guest' }]);
    assert.equal(room.batter, guest);
    assert.equal(room.state, 'pitcher_turn');
  });

  // seat 必須取自連線的 _seat，不能在訊息處理裡寫死字串：
  // 加入前把建立方的 _seat 換成別的值，送出的 seat 要跟著變
  it('game:ready 的 seat 取自連線的 _seat', () => {
    const { host, room } = createWaitingRoom();
    const guest = createFakeWs();
    clearSent(host);
    host._seat = 'seat-from-connection';

    handleMessage(guest, { type: 'room:join', roomId: room.id });

    assert.deepEqual(host.sent, [{ type: 'game:ready', role: 'pitcher', seat: 'seat-from-connection' }]);
    assert.deepEqual(guest.sent, [{ type: 'game:ready', role: 'batter', seat: guest._seat }]);
    assert.equal(guest._seat, 'guest');
  });

  it('建立方已斷線的房間仍可加入：不丟出例外，加入方收到帶 seat 的 game:ready', () => {
    const { host, room } = createWaitingRoom();
    handleDisconnect(host);
    clearSent(host);
    const guest = createFakeWs();

    assert.doesNotThrow(() => handleMessage(guest, { type: 'room:join', roomId: room.id }));

    assert.deepEqual(guest.sent, [{ type: 'game:ready', role: 'batter', seat: 'guest' }]);
    assert.deepEqual(host.sent, []);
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

describe('上半局第三個出局（換局）', () => {
  it('雙方依序收到 hit:result、count:update（outs 為 3）與 inning:switch', () => {
    const { host, guest, room } = startGame();
    playHit(room);
    playUntilLastStrike(room, host, guest);

    handleMessage(guest, { type: 'pitch:no_swing' });

    const expected = [
      STRIKE_RESULT,
      countUpdate({ outs: 3, batter: 1 }),
      { type: 'inning:switch', half: 'bottom', score: { pitcher: 0, batter: 1 } },
    ];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
  });

  it('half 變為 bottom，房間狀態為 pitcher_turn', () => {
    const { guest, room } = startGame();
    playUntilLastStrike(room);

    handleMessage(guest, { type: 'pitch:no_swing' });

    assert.equal(room.half, 'bottom');
    assert.equal(room.state, 'pitcher_turn');
  });

  it('room.pitcher 與 room.batter 交換，兩個連線的 _role 跟著更新', () => {
    const { host, guest, room } = startGame();
    playUntilLastStrike(room);

    handleMessage(guest, { type: 'pitch:no_swing' });

    assert.equal(room.pitcher, guest);
    assert.equal(room.batter, host);
    assert.equal(guest._role, 'pitcher');
    assert.equal(host._role, 'batter');
  });

  it('outs、strikes、balls 歸零，score 保留', () => {
    const { guest, room } = startGame();
    playHit(room);
    playUntilLastStrike(room);

    handleMessage(guest, { type: 'pitch:no_swing' });

    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 0, score: { pitcher: 0, batter: 1 } });
  });

  it('以揮空造成的第三個出局同樣會換局', () => {
    const { host, guest, room } = startGame();
    playUntilLastStrike(room, host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.6, directionX: 0 });

    assert.deepEqual(lastMessage(host), {
      type: 'inning:switch',
      half: 'bottom',
      score: { pitcher: 0, batter: 0 },
    });
    assert.deepEqual(lastMessage(guest), lastMessage(host));
    assert.equal(room.half, 'bottom');
  });

  it('換局後由原本的打者投球：原本的投手收到 pitch:incoming', () => {
    const { host, guest, room } = startGame();
    retireSide(room);
    clearSent(host, guest);

    throwPitch(room, { pitchType: 'slider', targetX: 0.3, targetY: 0.4, speed: 0.6 });

    assert.deepEqual(host.sent, [
      { type: 'pitch:incoming', pitchType: 'slider', targetX: 0.3, targetY: 0.4, speed: 0.6 },
    ]);
    assert.deepEqual(guest.sent, [{ type: 'pitch:confirmed' }]);
  });
});

describe('下半局第三個出局（比賽結束）', () => {
  it('雙方依序收到 hit:result、count:update（outs 為 3）與 game:over', () => {
    const { host, guest, room } = startGame();
    retireSide(room);
    playUntilLastStrike(room, host, guest);

    handleMessage(host, { type: 'pitch:no_swing' });

    const expected = [
      STRIKE_RESULT,
      countUpdate({ outs: 3 }),
      { type: 'game:over', winner: 'draw', score: { pitcher: 0, batter: 0 } },
    ];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
  });

  it('房間狀態為 game_over；half、角色不再改變，outs 停在 3', () => {
    const { host, guest, room } = startGame();
    retireSide(room);
    playUntilLastStrike(room);

    handleMessage(host, { type: 'pitch:no_swing' });

    assert.equal(room.state, 'game_over');
    assert.equal(room.half, 'bottom');
    assert.equal(room.pitcher, guest);
    assert.equal(room.batter, host);
    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 3, score: { pitcher: 0, batter: 0 } });
  });

  it('比賽結束後的 pitch:throw、swing:attempt、pitch:no_swing 都被忽略', () => {
    const { host, guest, room } = startGame();
    retireSide(room);
    retireSide(room);
    clearSent(host, guest);
    const before = snapshot(room);

    throwPitch(room);
    handleMessage(host, { type: 'swing:attempt', timing: 1.0, directionX: 0 });
    handleMessage(host, { type: 'pitch:no_swing' });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });
});

// 已知錯誤的現況，Phase 3 會改寫這一整組測試：
// 比分以角色（pitcher / batter）為鍵，換局時角色交換但 score 沒有跟著換，
// 所以上下半局的得分全部累加在 score.batter，score.pitcher 永遠是 0。
// 只要全場有人得分，winner 一定是 'batter'，與實際誰得分較多無關。
describe('比分與勝負判定（已知錯誤的現況，Phase 3 會改寫）', () => {
  // 走完一場比賽：上半局 guest 打 topHits 支安打，下半局 host 打 bottomHits 支安打
  function playGame(topHits, bottomHits) {
    const { host, guest, room } = startGame();
    for (let i = 0; i < topHits; i += 1) playHit(room);
    retireSide(room);
    for (let i = 0; i < bottomHits; i += 1) playHit(room);
    retireSide(room);
    return { host, guest, room };
  }

  it("上半局 1 支安打、下半局 2 支安打：winner 為 'batter'，score 為 { pitcher: 0, batter: 3 }", () => {
    const { host, guest } = playGame(1, 2);

    const expected = { type: 'game:over', winner: 'batter', score: { pitcher: 0, batter: 3 } };
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
    assert.equal(messagesOfType(host, 'game:over').length, 1);
    assert.equal(messagesOfType(guest, 'game:over').length, 1);
  });

  it("上半局 2 支安打、下半局 1 支安打：結果完全相同，仍是 winner 'batter'、{ pitcher: 0, batter: 3 }", () => {
    const { host, guest } = playGame(2, 1);

    const expected = { type: 'game:over', winner: 'batter', score: { pitcher: 0, batter: 3 } };
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
  });

  it("全場無安打：winner 為 'draw'，score 為 { pitcher: 0, batter: 0 }", () => {
    const { host, guest } = playGame(0, 0);

    const expected = { type: 'game:over', winner: 'draw', score: { pitcher: 0, batter: 0 } };
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
  });

  it('下半局的安打累加在上半局的 score.batter 上：count:update 與 inning:switch 的 score', () => {
    const { host, guest, room } = startGame();
    playHit(room);
    retireSide(room);
    assert.deepEqual(lastMessage(host), {
      type: 'inning:switch',
      half: 'bottom',
      score: { pitcher: 0, batter: 1 },
    });
    clearSent(host, guest);

    playHit(room);

    assert.deepEqual(lastMessage(host), countUpdate({ batter: 2 }));
    assert.deepEqual(lastMessage(guest), countUpdate({ batter: 2 }));
  });

  // 經由訊息流程走不到這個分支（score.pitcher 永遠是 0），直接呼叫 handleInningOver 固定判定式本身
  it("handleInningOver：下半局且 score.pitcher 較高時 winner 為 'pitcher'", () => {
    const { host, guest, room } = startGame();
    room.half = 'bottom';
    room.count.score = { pitcher: 2, batter: 1 };

    handleInningOver(room);

    const expected = { type: 'game:over', winner: 'pitcher', score: { pitcher: 2, batter: 1 } };
    assert.deepEqual(host.sent, [expected]);
    assert.deepEqual(guest.sent, [expected]);
    assert.equal(room.state, 'game_over');
  });

  it("handleInningOver：下半局且兩邊同分（非 0）時 winner 為 'draw'", () => {
    const { host, room } = startGame();
    room.half = 'bottom';
    room.count.score = { pitcher: 2, batter: 2 };

    handleInningOver(room);

    assert.deepEqual(host.sent, [
      { type: 'game:over', winner: 'draw', score: { pitcher: 2, batter: 2 } },
    ]);
  });
});

describe('handleDisconnect', () => {
  it('投手斷線時打者收到 opponent:disconnected，房間的 pitcher 變為 null', () => {
    const { host, guest, room } = startGame();

    handleDisconnect(host);

    assert.deepEqual(guest.sent, [{ type: 'opponent:disconnected' }]);
    assert.deepEqual(host.sent, []);
    assert.equal(room.pitcher, null);
    assert.equal(room.batter, guest);
  });

  it('打者斷線時投手收到 opponent:disconnected，房間的 batter 變為 null', () => {
    const { host, guest, room } = startGame();

    handleDisconnect(guest);

    assert.deepEqual(host.sent, [{ type: 'opponent:disconnected' }]);
    assert.deepEqual(guest.sent, []);
    assert.equal(room.batter, null);
    assert.equal(room.pitcher, host);
  });

  it('斷線不會改變房間狀態、局數與計數', () => {
    const { host, guest, room } = startGame();
    playHit(room);
    throwPitch(room);
    const before = snapshot(room);

    handleDisconnect(guest);

    assert.deepEqual(snapshot(room), { ...before, batter: null });
  });

  it('連線不屬於任何房間時不丟出例外、不送出訊息', () => {
    const stranger = createFakeWs();

    assert.doesNotThrow(() => handleDisconnect(stranger));
    assert.deepEqual(stranger.sent, []);
  });

  it('房間只有一人時斷線不送出訊息', () => {
    const { host, room } = createWaitingRoom();
    clearSent(host);

    assert.doesNotThrow(() => handleDisconnect(host));

    assert.deepEqual(host.sent, []);
    assert.equal(room.pitcher, null);
    assert.equal(room.batter, null);
  });

  it('雙方先後斷線：第二個斷線的人不會收到訊息、不丟出例外', () => {
    const { host, guest } = startGame();
    handleDisconnect(host);
    clearSent(host, guest);

    assert.doesNotThrow(() => handleDisconnect(guest));

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
  });

  it('因房間已滿而被拒絕的連線斷線時，房內雙方不會收到通知', () => {
    const { host, guest, room } = startGame();
    const third = createFakeWs();
    handleMessage(third, { type: 'room:join', roomId: room.id });
    clearSent(host, guest, third);

    handleDisconnect(third);

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.equal(room.pitcher, host);
    assert.equal(room.batter, guest);
  });

  // 現況的缺陷，本 track 不修（斷線處理不在範圍內），這裡只把它固定下來：
  // 上半局有人斷線後，留下的一方若讓第三個出局成立，handleInningOver 交換角色後
  // 會對 null 設定 _role 而丟出 TypeError。此時 half、計數與角色都已被改掉，
  // state 也已是 pitcher_turn（揮棒判定時就設好了），但 inning:switch 沒有送出。
  // 在真正的伺服器上，這個例外會被 server/index.js 的 try/catch 接住並印成 Invalid message。
  it('上半局投手斷線後的第三個出局：換局途中丟出 TypeError，不送出 inning:switch', () => {
    const { host, guest, room } = startGame();
    playUntilLastStrike(room, host, guest);
    handleDisconnect(host);
    clearSent(host, guest);

    assert.throws(() => handleMessage(guest, { type: 'pitch:no_swing' }), TypeError);

    assert.deepEqual(guest.sent, [STRIKE_RESULT, countUpdate({ outs: 3 })]);
    assert.equal(room.half, 'bottom');
    assert.equal(room.state, 'pitcher_turn');
    assert.equal(room.pitcher, guest);
    assert.equal(room.batter, null);
    assert.equal(guest._role, 'pitcher');
    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 0, score: { pitcher: 0, batter: 0 } });
  });
});
