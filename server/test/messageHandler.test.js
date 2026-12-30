// server/test/messageHandler.test.js
// messageHandler.js 的測試。房間、投球與斷線流程是 Phase 2 固定下來的現有行為；
// 席位（seat）、以席位為鍵的比分與勝負判定則是 spec 3.2 到 3.4 定義的行為。
// 以假的連線物件直接呼叫 handleMessage / handleDisconnect，不開連接埠。
// 每個測試都建立全新的連線與房間，不依賴其他測試留下的狀態。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { configure, handleMessage, handleInningOver, handleDisconnect } = require('../messageHandler');
const { getRoom } = require('../room');
const { PITCH_TYPES, resolveAtBat } = require('../gameEngine');
const { createFakeWs, lastMessage, messagesOfType } = require('./helpers/fakeWs');

// swung 表示這一球有沒有揮棒：STRIKE_RESULT 是沒揮棒的好球，MISS_RESULT 是揮空
const STRIKE_RESULT = { type: 'hit:result', outcome: 'strike', label: 'STRIKE!', swung: false };
const MISS_RESULT = { type: 'hit:result', outcome: 'strike', label: 'STRIKE!', swung: true };
const WALK_RESULT = { type: 'hit:result', outcome: 'ball', label: 'WALK', swung: false };
const BALL_RESULT = { type: 'hit:result', outcome: 'ball', label: 'BALL', swung: false };
// 擦棒界外：球沒有飛出去，所以沒有 play
const FOUL_RESULT = { type: 'hit:result', outcome: 'foul', label: 'FOUL', swung: true };

// 時機、左右與高低都完美的揮棒
const PERFECT_SWING = { timing: 1.0, directionX: 0, directionY: 0, power: 0 };
// 球飛出去的揮棒：對好球帶中央的球，結果固定（擊球模型沒有亂數）
const FLY_OUT_SWING = { ...PERFECT_SWING, timing: 0.9, directionY: -0.05 };
const GROUND_OUT_SWING = { ...PERFECT_SWING, directionY: 0.3 };
const HOME_RUN_SWING = { ...PERFECT_SWING, power: 1 };
const FLYING_FOUL_SWING = { ...PERFECT_SWING, timing: 1.4 };

// 有揮棒的結果另外帶框中心的位置
const withSwing = (result, { directionX, directionY }) => ({ ...result, swing: { directionX, directionY } });

// 球飛出去時預期的 hit:result，play 的內容取自 resolveAtBat（數值由 battedBall.test.js 檢查）
function inPlayResult(outcome, label, swing = PERFECT_SWING, { targetX = 0, targetY = 0 } = {}) {
  const { play } = resolveAtBat({ type: 'fastball', targetX, targetY }, swing);
  return withSwing({ type: 'hit:result', outcome, label, swung: true, play }, swing);
}

const HIT_RESULT = inPlayResult('hit', 'HIT!');

// 建立 count:update 訊息；未指定的欄位為 0
function countUpdate({ strikes = 0, balls = 0, outs = 0, host = 0, guest = 0 } = {}) {
  return { type: 'count:update', strikes, balls, outs, score: { host, guest } };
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
  handleMessage(room.batter, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 });
}

// 由目前的打者連續放過好球帶中央的球，共 strikes 個好球
function playCalledStrikes(room, strikes) {
  for (let i = 0; i < strikes; i += 1) {
    throwPitch(room);
    handleMessage(room.batter, { type: 'pitch:no_swing' });
  }
}

// 由目前的打者連續放過好球帶外的球，共 balls 個壞球；4 個就是一次保送
function playBalls(room, balls) {
  for (let i = 0; i < balls; i += 1) {
    throwPitch(room, { targetY: 1.5 });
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

    assert.deepEqual(host.sent, [{ type: 'game:ready', role: 'pitcher', seat: 'host', names: { host: null, guest: null } }]);
    assert.deepEqual(guest.sent, [{ type: 'game:ready', role: 'batter', seat: 'guest', names: { host: null, guest: null } }]);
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

    assert.deepEqual(host.sent, [{ type: 'game:ready', role: 'pitcher', seat: 'seat-from-connection', names: { host: null, guest: null } }]);
    assert.deepEqual(guest.sent, [{ type: 'game:ready', role: 'batter', seat: guest._seat, names: { host: null, guest: null } }]);
    assert.equal(guest._seat, 'guest');
  });

  it('建立方在等待中斷線後，房間不能再加入：送出者收到 room_not_found', () => {
    const { host, room } = createWaitingRoom();
    handleDisconnect(host);
    clearSent(host);
    const guest = createFakeWs();

    handleMessage(guest, { type: 'room:join', roomId: room.id });

    assert.deepEqual(guest.sent, [{ type: 'room:error', error: 'room_not_found' }]);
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
      { type: 'pitch:incoming', pitchType: 'curveball', targetX: 0.25, targetY: -0.5, speed: 0.7, stance: 0 },
    ]);
    assert.deepEqual(host.sent, [{ type: 'pitch:confirmed', stance: 0 }]);
  });

  it('房間狀態變為 ball_in_flight，並記下這一球', () => {
    const { host, room } = startGame();

    handleMessage(host, {
      type: 'pitch:throw',
      pitchType: 'curveball',
      targetX: 0.25,
      targetY: -0.5,
      speed: 0.7,
    });

    assert.equal(room.state, 'ball_in_flight');
    assert.deepEqual(room.currentPitch, { type: 'curveball', targetX: 0.25, targetY: -0.5, speed: 0.7 });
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

  it('八種球種都轉送給打者', () => {
    assert.equal(PITCH_TYPES.length, 8);
    for (const pitchType of PITCH_TYPES) {
      const { host, guest, room } = startGame();

      throwPitch(room, { pitchType, targetX: -1.6, targetY: 1.6, speed: 1 });

      assert.deepEqual(guest.sent, [{ type: 'pitch:incoming', pitchType, targetX: -1.6, targetY: 1.6, speed: 1, stance: 0 }]);
      assert.deepEqual(host.sent, [{ type: 'pitch:confirmed', stance: 0 }]);
    }
  });

  it('球種、落點或力道不合法時被忽略，投手可以再投一次', () => {
    const { host, guest, room } = startGame();
    const before = snapshot(room);
    const valid = { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1 };
    const invalid = [
      { type: 'pitch:throw' },
      ...['toString', 'constructor', '__proto__', 'unknown', 3, null, ['fastball']].map((pitchType) => ({ ...valid, pitchType })),
      { ...valid, targetX: 1.61 },
      { ...valid, targetY: -1.61 },
      { ...valid, targetX: '0' },
      { ...valid, targetY: null },
      { ...valid, speed: 1.01 },
      { ...valid, speed: undefined },
    ];

    for (const msg of invalid) handleMessage(host, msg);

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);

    handleMessage(host, valid);
    assert.deepEqual(host.sent, [{ type: 'pitch:confirmed', stance: 0 }]);
  });

  it('連線不屬於任何房間時沒有任何訊息送出、不丟出例外', () => {
    const stranger = createFakeWs();

    assert.doesNotThrow(() => {
      handleMessage(stranger, { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1 });
    });
    assert.deepEqual(stranger.sent, []);
  });

  it('由打者送出時被忽略', () => {
    const { host, guest, room } = startGame();
    const before = snapshot(room);

    handleMessage(guest, { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1 });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });
});

describe('swing:attempt', () => {
  it('安打：雙方依序收到 hit:result 與 count:update，房間狀態回到 pitcher_turn', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 });

    const expected = [HIT_RESULT, countUpdate({ guest: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 0, score: { host: 0, guest: 1 } });
  });

  it('界外：方向以這一球的 targetX 為基準，偏差 0.5 時 strikes 加 1', () => {
    const { host, guest, room } = startGame();
    throwPitch(room, { targetX: 0.5 });
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 });

    const expected = [withSwing(FOUL_RESULT, PERFECT_SWING), countUpdate({ strikes: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
  });

  it('揮空（timing 1.6）：好球', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.6, directionX: 0, directionY: 0, power: 0 });

    const expected = [withSwing(MISS_RESULT, PERFECT_SWING), countUpdate({ strikes: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
  });

  it('對好球帶外的球揮空仍是好球，不是壞球', () => {
    const { host, guest, room } = startGame();
    throwPitch(room, { targetX: 1.5 });
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.6, directionX: 1, directionY: 0, power: 0 });

    assert.deepEqual(guest.sent, [withSwing(MISS_RESULT, { directionX: 1, directionY: 0 }), countUpdate({ strikes: 1 })]);
    assert.deepEqual(host.sent, [withSwing(MISS_RESULT, { directionX: 1, directionY: 0 }), countUpdate({ strikes: 1 })]);
  });

  it('高低以這一球的 targetY 為基準，並採用訊息裡的 directionY', () => {
    const { guest, room } = startGame();
    throwPitch(room, { targetY: -1 });
    clearSent(guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: -1, power: 0 });

    const result = inPlayResult('hit', 'HIT!', { ...PERFECT_SWING, directionY: -1 }, { targetY: -1 });
    assert.deepEqual(guest.sent, [result, countUpdate({ guest: 1 })]);
  });

  it('採用訊息裡的 power：同一個偏差在輕點時安打、蓄滿時界外', () => {
    const { guest, room } = startGame();
    const swing = { ...PERFECT_SWING, directionX: 0.4 };
    for (const [power, result] of [[0, inPlayResult('hit', 'HIT!', swing)], [1, withSwing(FOUL_RESULT, swing)]]) {
      throwPitch(room);
      clearSent(guest);
      handleMessage(guest, { type: 'swing:attempt', ...swing, power });
      assert.deepEqual(guest.sent[0], result);
    }
  });

  it('球飛出去時雙方都收到 play：全壘打 2 分、兩種出局、飛出去的界外', () => {
    for (const [swing, outcome, label, count] of [
      [HOME_RUN_SWING, 'home_run', 'HOME RUN!', { guest: 2 }],
      [FLY_OUT_SWING, 'fly_out', 'FLY OUT', { outs: 1 }],
      [GROUND_OUT_SWING, 'ground_out', 'GROUND OUT', { outs: 1 }],
      [FLYING_FOUL_SWING, 'foul', 'FOUL', { strikes: 1 }],
    ]) {
      const { host, guest, room } = startGame();
      throwPitch(room);
      clearSent(host, guest);

      handleMessage(guest, { type: 'swing:attempt', ...swing });

      const expected = [inPlayResult(outcome, label, swing), countUpdate(count)];
      assert.deepEqual(host.sent, expected);
      assert.deepEqual(guest.sent, expected);
      assert.deepEqual(Object.keys(host.sent[0].play).sort(), [
        'airSec', 'angle', 'by', 'direction', 'height', 'path', 'rollSec', 'rollSpeed', 'sec', 'speed', 'spin',
      ]);
      assert.equal(room.state, 'pitcher_turn');
      assert.equal(room.half, 'top');
    }
  });

  it('缺欄位時判揮空並回到 pitcher_turn，不會卡住；好球帶外也不會變成壞球', () => {
    const { host, guest, room } = startGame();
    throwPitch(room, { targetX: 1.5 });
    clearSent(host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 1.5 });

    const expected = [MISS_RESULT, countUpdate({ strikes: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
  });

  it('狀態為 pitcher_turn（還沒投球）時被忽略', () => {
    const { host, guest, room } = startGame();
    const before = snapshot(room);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });

  it('同一球的第二次揮棒被忽略', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 });
    clearSent(host, guest);
    const before = snapshot(room);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });

  it('連線不屬於任何房間時沒有任何訊息送出、不丟出例外', () => {
    const stranger = createFakeWs();

    assert.doesNotThrow(() => {
      handleMessage(stranger, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 });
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
    assert.deepEqual(room.count, { strikes: 1, balls: 0, outs: 0, score: { host: 0, guest: 0 } });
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

  it('訊息裡帶了揮棒的欄位也不會被當成揮棒', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'pitch:no_swing', timing: 1.0, directionX: 0, directionY: 0, power: 0 });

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

  it('第四個壞球：打擊方得 1 分、球數歸零，大字為 WALK，沒有額外的訊息', () => {
    const { host, guest, room } = startGame();
    playBalls(room, 3);
    throwPitch(room, { targetY: 1.5 });
    clearSent(host, guest);

    handleMessage(guest, { type: 'pitch:no_swing' });

    const expected = [WALK_RESULT, countUpdate({ guest: 1 })];
    assert.deepEqual(host.sent, expected);
    assert.deepEqual(guest.sent, expected);
    assert.equal(room.state, 'pitcher_turn');
    assert.equal(room.half, 'top');
  });

  it('保送不影響出局數，兩出局時也不會換局，之後的三振照常換局', () => {
    const { host, guest, room } = startGame();
    playCalledStrikes(room, 6);

    playBalls(room, 4);

    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 2, score: { host: 0, guest: 1 } });
    assert.equal(room.half, 'top');
    clearSent(host, guest);
    playCalledStrikes(room, 3);
    assert.deepEqual(lastMessage(host), { type: 'inning:switch', half: 'bottom', score: { host: 0, guest: 1 } });
  });

  it('換局前的壞球數不會帶到下一局', () => {
    const { room } = startGame();
    playCalledStrikes(room, 6);
    playBalls(room, 3);
    playCalledStrikes(room, 3);

    playBalls(room, 1);

    assert.deepEqual(room.count, { strikes: 0, balls: 1, outs: 0, score: { host: 0, guest: 0 } });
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
      countUpdate({ outs: 3, guest: 1 }),
      { type: 'inning:switch', half: 'bottom', score: { host: 0, guest: 1 } },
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

    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 0, score: { host: 0, guest: 1 } });
  });

  it('以揮空造成的第三個出局同樣會換局', () => {
    const { host, guest, room } = startGame();
    playUntilLastStrike(room, host, guest);

    handleMessage(guest, { type: 'swing:attempt', timing: 1.6, directionX: 0, directionY: 0, power: 0 });

    assert.deepEqual(lastMessage(host), {
      type: 'inning:switch',
      half: 'bottom',
      score: { host: 0, guest: 0 },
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
      { type: 'pitch:incoming', pitchType: 'slider', targetX: 0.3, targetY: 0.4, speed: 0.6, stance: 0 },
    ]);
    assert.deepEqual(guest.sent, [{ type: 'pitch:confirmed', stance: 0 }]);
  });
});

describe('第三個出局由接殺或滾地造成', () => {
  for (const [name, swing, outcome, label] of [
    ['接殺', FLY_OUT_SWING, 'fly_out', 'FLY OUT'],
    ['滾地出局', GROUND_OUT_SWING, 'ground_out', 'GROUND OUT'],
  ]) {
    it(`${name}：上半局換局、下半局結束比賽，順序為 hit:result、count:update、換局或結束`, () => {
      const { host, guest, room } = startGame();
      const result = inPlayResult(outcome, label, swing);
      for (const last of [
        { type: 'inning:switch', half: 'bottom', score: { host: 0, guest: 0 } },
        { type: 'game:over', winner: 'draw', score: { host: 0, guest: 0 } },
      ]) {
        playCalledStrikes(room, 7); // 兩出局一好球：不是三振，靠這一球出局
        throwPitch(room);
        clearSent(host, guest);

        handleMessage(room.batter, { type: 'swing:attempt', ...swing });

        const expected = [result, countUpdate({ outs: 3 }), last];
        assert.deepEqual(host.sent, expected);
        assert.deepEqual(guest.sent, expected);
      }
      assert.equal(room.state, 'game_over');
    });
  }
});

describe('下半局第三個出局（比賽結束）', () => {
  it('只靠保送得分也能分出勝負：下半局加在 host，領先後仍打到第三個出局才結束', () => {
    const { host, guest, room } = startGame();
    playBalls(room, 4); // guest 1 分
    retireSide(room);
    playBalls(room, 8); // host 2 分

    assert.deepEqual(room.count.score, { host: 2, guest: 1 });
    assert.equal(room.state, 'pitcher_turn');
    retireSide(room);

    const expected = { type: 'game:over', winner: 'host', score: { host: 2, guest: 1 } };
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
  });

  it('雙方依序收到 hit:result、count:update（outs 為 3）與 game:over', () => {
    const { host, guest, room } = startGame();
    retireSide(room);
    playUntilLastStrike(room, host, guest);

    handleMessage(host, { type: 'pitch:no_swing' });

    const expected = [
      STRIKE_RESULT,
      countUpdate({ outs: 3 }),
      { type: 'game:over', winner: 'draw', score: { host: 0, guest: 0 } },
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
    assert.deepEqual(room.count, { strikes: 0, balls: 0, outs: 3, score: { host: 0, guest: 0 } });
  });

  it('比賽結束後的 pitch:throw、swing:attempt、pitch:no_swing 都被忽略', () => {
    const { host, guest, room } = startGame();
    retireSide(room);
    retireSide(room);
    clearSent(host, guest);
    const before = snapshot(room);

    throwPitch(room);
    handleMessage(host, { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 });
    handleMessage(host, { type: 'pitch:no_swing' });

    assert.deepEqual(host.sent, []);
    assert.deepEqual(guest.sent, []);
    assert.deepEqual(snapshot(room), before);
  });
});

// 比分以席位（host / guest）為鍵，不以角色為鍵：上半局由 guest 打擊、下半局由 host 打擊，
// 換局只交換角色，score 原封不動（spec 3.2、FR-4）。
describe('比分歸屬', () => {
  it('count:update 的 score 只有 host 與 guest 兩個鍵', () => {
    const { host, guest, room } = startGame();

    playHit(room);

    for (const ws of [host, guest]) {
      const update = lastMessage(ws);
      assert.equal(update.type, 'count:update');
      assert.deepEqual(Object.keys(update.score).sort(), ['guest', 'host']);
    }
  });

  it('上半局的安打只增加 score.guest', () => {
    const { host, guest, room } = startGame();

    playHit(room);
    playHit(room);

    assert.deepEqual(lastMessage(host), countUpdate({ guest: 2 }));
    assert.deepEqual(lastMessage(guest), countUpdate({ guest: 2 }));
    assert.deepEqual(room.count.score, { host: 0, guest: 2 });
  });

  it('下半局的安打只增加 score.host，score.guest 維持上半局的值', () => {
    const { host, guest, room } = startGame();
    playHit(room);
    retireSide(room);
    clearSent(host, guest);

    playHit(room);

    assert.deepEqual(lastMessage(host), countUpdate({ host: 1, guest: 1 }));
    assert.deepEqual(lastMessage(guest), countUpdate({ host: 1, guest: 1 }));

    playHit(room);

    assert.deepEqual(lastMessage(host), countUpdate({ host: 2, guest: 1 }));
    assert.deepEqual(lastMessage(guest), countUpdate({ host: 2, guest: 1 }));
    assert.deepEqual(room.count.score, { host: 2, guest: 1 });
  });
});

describe('換局時的席位與打擊方', () => {
  it("room.battingSeat 由 'guest' 變為 'host'，兩個連線的 _seat 不變", () => {
    const { host, guest, room } = startGame();
    playUntilLastStrike(room);
    assert.equal(room.battingSeat, 'guest');

    handleMessage(guest, { type: 'pitch:no_swing' });

    assert.equal(room.battingSeat, 'host');
    assert.equal(host._seat, 'host');
    assert.equal(guest._seat, 'guest');
    // 角色有交換：打擊方的席位與目前打者的席位一致
    assert.equal(room.batter, host);
    assert.equal(room.batter._seat, room.battingSeat);
  });

  it('inning:switch 的 score 與換局前的值相同', () => {
    const { host, guest, room } = startGame();
    playHit(room);
    playUntilLastStrike(room, host, guest);
    const scoreBefore = structuredClone(room.count.score);

    handleMessage(guest, { type: 'pitch:no_swing' });

    const expected = { type: 'inning:switch', half: 'bottom', score: scoreBefore };
    assert.deepEqual(scoreBefore, { host: 0, guest: 1 });
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
    assert.deepEqual(room.count.score, scoreBefore);
  });

  it("比賽結束時 battingSeat 不再反轉，停在 'host'；兩個連線的 _seat 不變", () => {
    const { host, guest, room } = startGame();
    retireSide(room);
    retireSide(room);

    assert.equal(room.state, 'game_over');
    assert.equal(room.battingSeat, 'host');
    assert.equal(host._seat, 'host');
    assert.equal(guest._seat, 'guest');
  });

  // 經由訊息流程只會換局一次（guest -> host）；直接呼叫 handleInningOver 確認它是反轉而不是寫死
  it("handleInningOver：上半局結束時 battingSeat 是反轉，'host' 會變為 'guest'", () => {
    const { room } = startGame();
    room.battingSeat = 'host';

    handleInningOver(room);

    assert.equal(room.half, 'bottom');
    assert.equal(room.battingSeat, 'guest');
  });
});

// spec FR-5 的四個情境。勝負由 gameEngine 的 determineWinner 以席位判定。
describe('勝負判定', () => {
  // 走完一場比賽：上半局 guest 打 guestHits 支安打，下半局 host 打 hostHits 支安打
  function playGame(guestHits, hostHits) {
    const { host, guest, room } = startGame();
    for (let i = 0; i < guestHits; i += 1) playHit(room);
    retireSide(room);
    for (let i = 0; i < hostHits; i += 1) playHit(room);
    retireSide(room);
    return { host, guest, room };
  }

  it("guest 1 分、host 2 分：winner 為 'host'，score 為 { host: 2, guest: 1 }", () => {
    const { host, guest } = playGame(1, 2);

    const expected = { type: 'game:over', winner: 'host', score: { host: 2, guest: 1 } };
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
    assert.equal(messagesOfType(host, 'game:over').length, 1);
    assert.equal(messagesOfType(guest, 'game:over').length, 1);
  });

  it("guest 2 分、host 1 分：winner 為 'guest'，score 為 { host: 1, guest: 2 }", () => {
    const { host, guest } = playGame(2, 1);

    const expected = { type: 'game:over', winner: 'guest', score: { host: 1, guest: 2 } };
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
  });

  it("guest 1 分、host 1 分：winner 為 'draw'，score 為 { host: 1, guest: 1 }", () => {
    const { host, guest } = playGame(1, 1);

    const expected = { type: 'game:over', winner: 'draw', score: { host: 1, guest: 1 } };
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
  });

  it("全場無安打：winner 為 'draw'，score 為 { host: 0, guest: 0 }", () => {
    const { host, guest } = playGame(0, 0);

    const expected = { type: 'game:over', winner: 'draw', score: { host: 0, guest: 0 } };
    assert.deepEqual(lastMessage(host), expected);
    assert.deepEqual(lastMessage(guest), expected);
  });

  it('game:over 的 score 只有 host 與 guest 兩個鍵', () => {
    const { host } = playGame(1, 2);

    assert.deepEqual(Object.keys(lastMessage(host).score).sort(), ['guest', 'host']);
  });

  it("handleInningOver：下半局且 score.host 較高時 winner 為 'host'", () => {
    const { host, guest, room } = startGame();
    room.half = 'bottom';
    room.count.score = { host: 2, guest: 1 };

    handleInningOver(room);

    const expected = { type: 'game:over', winner: 'host', score: { host: 2, guest: 1 } };
    assert.deepEqual(host.sent, [expected]);
    assert.deepEqual(guest.sent, [expected]);
    assert.equal(room.state, 'game_over');
  });

  it("handleInningOver：下半局且 score.guest 較高時 winner 為 'guest'", () => {
    const { host, guest, room } = startGame();
    room.half = 'bottom';
    room.count.score = { host: 1, guest: 2 };

    handleInningOver(room);

    const expected = { type: 'game:over', winner: 'guest', score: { host: 1, guest: 2 } };
    assert.deepEqual(host.sent, [expected]);
    assert.deepEqual(guest.sent, [expected]);
  });

  it("handleInningOver：下半局且兩邊同分（非 0）時 winner 為 'draw'", () => {
    const { host, room } = startGame();
    room.half = 'bottom';
    room.count.score = { host: 2, guest: 2 };

    handleInningOver(room);

    assert.deepEqual(host.sent, [
      { type: 'game:over', winner: 'draw', score: { host: 2, guest: 2 } },
    ]);
  });
});

describe('handleDisconnect', () => {
  it('投手斷線時打者收到 opponent:disconnected，房間刪除，打者不再屬於任何房間', () => {
    const { host, guest, room } = startGame();

    handleDisconnect(host);

    assert.deepEqual(guest.sent, [{ type: 'opponent:disconnected' }]);
    assert.deepEqual(host.sent, []);
    assert.equal(getRoom(room.id), undefined);
    assert.equal(guest._roomId, null);
  });

  it('投球後打者斷線時投手收到 opponent:disconnected，房間刪除，投手不再屬於任何房間', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleDisconnect(guest);

    assert.deepEqual(host.sent, [{ type: 'opponent:disconnected' }]);
    assert.deepEqual(guest.sent, []);
    assert.equal(getRoom(room.id), undefined);
    assert.equal(host._roomId, null);
  });

  it('比賽途中（球飛行中）斷線同樣刪除房間，只送出 opponent:disconnected', () => {
    const { host, guest, room } = startGame();
    playHit(room);
    throwPitch(room);
    clearSent(host, guest);

    handleDisconnect(guest);

    assert.deepEqual(host.sent, [{ type: 'opponent:disconnected' }]);
    assert.deepEqual(guest.sent, []);
    assert.equal(getRoom(room.id), undefined);
  });

  it('連線不屬於任何房間時不丟出例外、不送出訊息', () => {
    const stranger = createFakeWs();

    assert.doesNotThrow(() => handleDisconnect(stranger));
    assert.deepEqual(stranger.sent, []);
  });

  it('房間只有一人時斷線不送出訊息，房間刪除', () => {
    const { host, room } = createWaitingRoom();
    clearSent(host);

    assert.doesNotThrow(() => handleDisconnect(host));

    assert.deepEqual(host.sent, []);
    assert.equal(getRoom(room.id), undefined);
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

  it('上半局投手斷線後，打者再送出的判定訊息被忽略：不丟出例外、不換局', () => {
    const { host, guest, room } = startGame();
    playUntilLastStrike(room, host, guest);
    handleDisconnect(host);
    clearSent(host, guest);

    assert.doesNotThrow(() => handleMessage(guest, { type: 'pitch:no_swing' }));

    assert.deepEqual(guest.sent, []);
    assert.equal(room.half, 'top');
  });

  it('任一方斷線後，舊代碼都得到 room_not_found，留下的人不會再收到舊房間的訊息', () => {
    for (const leaver of ['host', 'guest']) {
      const game = startGame();
      const stayer = leaver === 'host' ? game.guest : game.host;
      throwPitch(game.room);
      handleDisconnect(game[leaver]);
      clearSent(stayer);
      const third = createFakeWs();

      handleMessage(third, { type: 'room:join', roomId: game.room.id });
      handleDisconnect(third);

      assert.deepEqual(third.sent, [{ type: 'room:error', error: 'room_not_found' }], leaver);
      assert.deepEqual(stayer.sent, [], leaver);
    }
  });

  it('對手斷線後，留下的人可以用同一條連線再開一場', () => {
    const { host, guest } = startGame();
    handleDisconnect(guest);
    clearSent(host);

    handleMessage(host, { type: 'room:create' });
    const room = getRoom(lastMessage(host).roomId);
    const next = createFakeWs();
    handleMessage(next, { type: 'room:join', roomId: room.id });

    assert.deepEqual(lastMessage(host), { type: 'game:ready', role: 'pitcher', seat: 'host', names: { host: null, guest: null } });
    assert.deepEqual(next.sent, [{ type: 'game:ready', role: 'batter', seat: 'guest', names: { host: null, guest: null } }]);
  });
});

describe('換房', () => {
  it('等待中再建立一間：舊房間刪除，舊代碼不能把人拉走', () => {
    const { host, room: oldRoom } = createWaitingRoom();
    handleMessage(host, { type: 'room:create' });
    const newRoom = getRoom(lastMessage(host).roomId);
    clearSent(host);
    const stranger = createFakeWs();

    handleMessage(stranger, { type: 'room:join', roomId: oldRoom.id });

    assert.deepEqual(stranger.sent, [{ type: 'room:error', error: 'room_not_found' }]);
    assert.deepEqual(host.sent, []);
    assert.equal(newRoom.pitcher, host);
    assert.equal(host._roomId, newRoom.id);
  });

  it('比賽中建立新房間：原對手收到 opponent:disconnected，舊房間刪除', () => {
    const { host, guest, room } = startGame();
    throwPitch(room);
    clearSent(host, guest);

    handleMessage(guest, { type: 'room:create' });

    assert.deepEqual(host.sent, [{ type: 'opponent:disconnected' }]);
    assert.deepEqual(guest.sent.map((msg) => msg.type), ['room:created']);
    assert.equal(guest._seat, 'host');
    assert.equal(getRoom(room.id), undefined);
  });

  it('比賽中成功加入別的房間：原對手收到通知，新比賽不受舊對手影響', () => {
    const { host: oldHost, guest: mover, room: oldRoom } = startGame();
    const { host: newHost, room: newRoom } = createWaitingRoom();
    throwPitch(oldRoom);
    clearSent(oldHost, mover, newHost);

    handleMessage(mover, { type: 'room:join', roomId: newRoom.id });

    assert.deepEqual(oldHost.sent, [{ type: 'opponent:disconnected' }]);
    assert.deepEqual(mover.sent, [{ type: 'game:ready', role: 'batter', seat: 'guest', names: { host: null, guest: null } }]);
    assert.deepEqual(newHost.sent, [{ type: 'game:ready', role: 'pitcher', seat: 'host', names: { host: null, guest: null } }]);
    assert.equal(getRoom(oldRoom.id), undefined);
    assert.equal(getRoom(newRoom.id), newRoom);

    clearSent(mover, newHost);
    handleDisconnect(oldHost);
    assert.deepEqual(mover.sent, []);
    assert.deepEqual(newHost.sent, []);
  });

  it('加入失敗（找不到、已滿、自己的房間）時，保留原本的比賽', () => {
    const { host, guest, room } = startGame();
    const { room: fullRoom } = startGame();
    const before = snapshot(room);

    for (const [roomId, error] of [
      ['NO_SUCH_ROOM', 'room_not_found'],
      [fullRoom.id, 'room_full'],
      [room.id, 'room_full'],
    ]) {
      clearSent(host, guest);
      handleMessage(guest, { type: 'room:join', roomId });

      assert.deepEqual(guest.sent, [{ type: 'room:error', error }]);
      assert.deepEqual(host.sent, []);
      assert.equal(getRoom(room.id), room);
      assert.equal(guest._roomId, room.id);
      assert.deepEqual(snapshot(room), before);
    }
  });

  it('房主加入自己等待中的房間會失敗，之後別人仍可加入', () => {
    const { host, room } = createWaitingRoom();
    clearSent(host);

    handleMessage(host, { type: 'room:join', roomId: room.id });
    assert.deepEqual(host.sent, [{ type: 'room:error', error: 'room_full' }]);

    const guest = createFakeWs();
    handleMessage(guest, { type: 'room:join', roomId: room.id });
    assert.deepEqual(guest.sent, [{ type: 'game:ready', role: 'batter', seat: 'guest', names: { host: null, guest: null } }]);
  });
});

describe('打擊訊息的角色檢查', () => {
  for (const msg of [
    { type: 'swing:attempt', timing: 1.0, directionX: 0, directionY: 0, power: 0 },
    { type: 'pitch:no_swing' },
  ]) {
    it(`${msg.type} 由投手送出時被忽略，換局後依新的角色判斷`, () => {
      const { host, guest, room } = startGame();
      for (const pitcher of [host, guest]) {
        assert.equal(room.pitcher, pitcher);
        throwPitch(room);
        clearSent(host, guest);
        const before = snapshot(room);

        handleMessage(pitcher, msg);

        assert.deepEqual(host.sent, []);
        assert.deepEqual(guest.sent, []);
        assert.deepEqual(snapshot(room), before);

        handleMessage(room.batter, { type: 'pitch:no_swing' });
        if (pitcher === host) playCalledStrikes(room, 8); // 打完上半局
      }
    });
  }
});

describe('等待雙方載入模型', () => {
  // host 建立房間、guest 加入；isLoaded 依序為雙方是否已載入
  function joinWith(hostLoaded, guestLoaded) {
    const host = createFakeWs({ isLoaded: hostLoaded });
    const guest = createFakeWs({ isLoaded: guestLoaded });
    handleMessage(host, { type: 'room:create' });
    const room = getRoom(lastMessage(host).roomId);
    handleMessage(guest, { type: 'room:join', roomId: room.id });
    return { host, guest, room };
  }

  it('有人還沒載入時送 room:loading，投球被忽略', () => {
    const { host, guest, room } = joinWith(true, false);
    assert.equal(room.state, 'loading');
    assert.deepEqual(lastMessage(host), { type: 'room:loading', role: 'pitcher', seat: 'host', opponentLoaded: false, names: { host: null, guest: null } });
    assert.deepEqual(lastMessage(guest), { type: 'room:loading', role: 'batter', seat: 'guest', opponentLoaded: true, names: { host: null, guest: null } });
    clearSent(host, guest);
    throwPitch(room);
    assert.equal(room.state, 'loading');
    assert.deepEqual([host.sent, guest.sent], [[], []]);
  });

  it('兩人依序載入完才開始，只送一次 game:ready', () => {
    const { host, guest, room } = joinWith(false, false);
    handleMessage(guest, { type: 'player:loaded' });
    assert.equal(lastMessage(host).opponentLoaded, true);
    assert.equal(room.state, 'loading');
    handleMessage(host, { type: 'player:loaded' });
    assert.equal(room.state, 'pitcher_turn');
    handleMessage(host, { type: 'player:loaded' });
    for (const ws of [host, guest]) assert.equal(messagesOfType(ws, 'game:ready').length, 1);
  });

  it('等待對手加入時就載入完，加入後直接開始；換房不必重新回報', () => {
    const host = createFakeWs({ isLoaded: false });
    handleMessage(host, { type: 'player:loaded' });
    handleMessage(host, { type: 'room:create' });
    handleMessage(host, { type: 'room:create' });
    const guest = createFakeWs();
    handleMessage(guest, { type: 'room:join', roomId: lastMessage(host).roomId });
    assert.equal(lastMessage(guest).type, 'game:ready');
    assert.equal(messagesOfType(host, 'room:loading').length, 0);
  });

  it('比賽中重複回報不會讓比賽重新開始', () => {
    const { host, room } = startGame();
    throwPitch(room);
    clearSent(host);
    handleMessage(host, { type: 'player:loaded' });
    assert.equal(room.state, 'ball_in_flight');
    assert.deepEqual(host.sent, []);
  });

  it('等待載入時對手離開，房主回到等待', () => {
    const { host, guest, room } = joinWith(false, false);
    handleDisconnect(guest);
    assert.equal(messagesOfType(host, 'room:waiting').length, 1);
    assert.equal(messagesOfType(host, 'opponent:disconnected').length, 0);
    assert.equal(getRoom(room.id), room);
    assert.equal(room.state, 'waiting');
  });
});

describe('configure', () => {
  it('房間數達到上限時拒絕建立，自己原本的房間不佔名額', () => {
    const { countActiveRooms } = require('../room');
    const { host } = createWaitingRoom();
    configure({ maxRooms: countActiveRooms() }); // 打完的房間不佔名額
    const other = createFakeWs();
    handleMessage(other, { type: 'room:create' });
    assert.deepEqual(other.sent, [{ type: 'room:error', error: 'room_limit' }]);
    handleMessage(host, { type: 'room:create' });
    assert.equal(lastMessage(host).type, 'room:created');
    configure({});
  });

  it('每一球判定後通知一次，沒揮棒也算；同一場的 matchId 不變', () => {
    const seen = [];
    configure({ onPitchResolved: (room, swing, result) => seen.push([room.matchId, swing?.timing ?? null, result.outcome]) });
    const { room } = startGame();
    playHit(room);
    playCalledStrikes(room, 1);
    handleMessage(room.batter, { type: 'pitch:no_swing' }); // 沒有球，忽略
    configure({});
    assert.match(room.matchId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(seen, [[room.matchId, 1, 'hit'], [room.matchId, null, 'strike']]);
  });
});

it('ping 立刻得到 pong', () => {
  const ws = createFakeWs();
  handleMessage(ws, { type: 'ping' });
  assert.deepEqual(ws.sent, [{ type: 'pong' }]);
});

describe('hit:result 帶上揮棒位置', () => {
  function swingAndRead(message, pitch) {
    const { host, guest, room } = startGame();
    throwPitch(room, pitch);
    clearSent(host, guest);
    handleMessage(guest, message);
    assert.deepEqual(host.sent[0], guest.sent[0]);
    return host.sent[0];
  }

  it('雙方收到限制過的框中心', () => {
    const inside = swingAndRead({ type: 'swing:attempt', ...PERFECT_SWING, directionX: 0.4 });
    assert.deepEqual(inside.swing, { directionX: 0.4, directionY: 0 });

    const outside = swingAndRead({ type: 'swing:attempt', ...PERFECT_SWING, directionX: 9 });
    assert.deepEqual(outside.swing, { directionX: 0.3125 / 0.3, directionY: 0 });
  });

  it('沒揮棒或內容不合法時沒有這個欄位', () => {
    assert.equal('swing' in swingAndRead({ type: 'pitch:no_swing' }), false);
    for (const bad of [{ directionX: '1' }, { directionY: null }, { power: 2 }, { timing: NaN }]) {
      assert.equal('swing' in swingAndRead({ type: 'swing:attempt', ...PERFECT_SWING, ...bad }), false);
    }
  });

  it('揮棒紀錄拿到的也是限制過的值', () => {
    const resolved = [];
    configure({ onPitchResolved: (room, swing) => resolved.push(swing) });
    try {
      swingAndRead({ type: 'swing:attempt', ...PERFECT_SWING, directionX: 9 });
    } finally {
      configure({ onPitchResolved: () => {} });
    }
    assert.equal(resolved[0].directionX, 0.3125 / 0.3);
  });
});
