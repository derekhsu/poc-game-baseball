// 打者站位：框中心的左右範圍跟著站位、只有投手投出前可以移動、歸零的時機與各訊息帶上的值。
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { handleMessage } = require('../messageHandler');
const { getRoom } = require('../room');
const { STANCE_MAX, limitSwing, resolveAtBat } = require('../gameEngine');
const { toSwingRecord } = require('../swingRecord');
const { createFakeWs, lastMessage, messagesOfType } = require('./helpers/fakeWs');

const STANCES = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
const swingAt = (fields) => ({ timing: 1, directionX: 0, directionY: 0, power: 0, ...fields });
const pitchAt = (targetX) => ({ type: 'fastball', targetX, targetY: 0 });
const toCm = (targetX) => targetX * 30;

describe('框中心的左右範圍跟著站位', () => {
  it('寬 62.5 公分，中心隨站位移動 ±21.25 公分', () => {
    assert.equal(STANCE_MAX, 4);
    for (const [stance, left, right] of [[0, -31.25, 31.25], [4, -10, 52.5], [-4, -52.5, 10]]) {
      assert.ok(Math.abs(toCm(limitSwing(swingAt({ directionX: -9 }), stance).directionX) - left) < 1e-9);
      assert.ok(Math.abs(toCm(limitSwing(swingAt({ directionX: 9 }), stance).directionX) - right) < 1e-9);
    }
  });

  // 能打進場內的球（公分）：[站位, 蓄力, 最左, 最右]
  it('打得到的範圍：輕點與蓄滿', () => {
    for (const [stance, power, left, right] of [
      [0, 0, -46.25, 46.25], [0, 1, -40.25, 40.25],
      [4, 0, -25, 67.5], [4, 1, -19, 61.5],
      [-4, 0, -67.5, 25], [-4, 1, -61.5, 19],
    ]) {
      for (const [edge, inward] of [[left, 1], [right, -1]]) {
        const directionX = edge < 0 ? -9 : 9;
        const inPlay = (cm) => resolveAtBat(pitchAt(cm / 30), swingAt({ directionX, power }), stance).play !== undefined;
        assert.ok(inPlay(edge + inward * 0.1), `站位 ${stance} 蓄力 ${power} 打得到 ${edge}`);
        assert.ok(!inPlay(edge - inward * 0.1), `站位 ${stance} 蓄力 ${power} 打不到 ${edge} 以外`);
      }
    }
  });

  it('每個站位的限制結果都和用戶端相同，限制兩次不再改變', async () => {
    const client = await import(pathToFileURL(path.join(__dirname, '../../client/src/scene/hitZone.js')));
    assert.equal(STANCE_MAX, client.STANCE_MAX);
    for (const stance of STANCES) {
      for (let x = -3; x <= 3; x += 0.25) {
        for (let y = -3; y <= 3; y += 0.25) {
          const once = limitSwing(swingAt({ directionX: x, directionY: y }), stance);
          assert.deepEqual(
            { targetX: once.directionX, targetY: once.directionY },
            client.clampSwingTarget({ targetX: x, targetY: y }, stance),
            `${stance}: ${x},${y}`,
          );
          assert.deepEqual(limitSwing(once, stance), once);
        }
      }
    }
  });
});

function startGame() {
  const host = createFakeWs();
  handleMessage(host, { type: 'room:create' });
  const room = getRoom(lastMessage(host).roomId);
  handleMessage(host, { type: 'room:set_spectating', enabled: true });
  const watcher = createFakeWs();
  handleMessage(watcher, { type: 'room:spectate', watchId: room.watchId });
  const guest = createFakeWs();
  handleMessage(guest, { type: 'room:join', roomId: room.id });
  for (const ws of [host, guest, watcher]) ws.sent.length = 0;
  return { host, guest, watcher, room };
}
const move = (ws, stance) => handleMessage(ws, { type: 'batter:move', stance });
const throwPitch = (room) => handleMessage(room.pitcher, { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1 });
const snapshotOf = (room) => {
  const ws = createFakeWs();
  handleMessage(ws, { type: 'room:spectate', watchId: room.watchId });
  return messagesOfType(ws, 'spectate:state')[0];
};

describe('batter:move', () => {
  it('送給投手與觀戰者，打者自己不收；站位沒變不送', () => {
    const { host, guest, watcher, room } = startGame();
    move(guest, 3);
    move(guest, 3);
    assert.equal(room.stance, 3);
    assert.deepEqual(messagesOfType(host, 'batter:moved'), [{ type: 'batter:moved', stance: 3 }]);
    assert.deepEqual(messagesOfType(watcher, 'batter:moved'), [{ type: 'batter:moved', stance: 3 }]);
    assert.deepEqual(guest.sent, []);
  });

  it('不是打者、超出範圍、不是整數或球已投出時忽略，不關閉連線', () => {
    const { host, guest, watcher, room } = startGame();
    move(host, 1);
    move(watcher, 1);
    for (const bad of [5, -5, 1.5, '1', null, undefined, NaN]) move(guest, bad);
    throwPitch(room);
    move(guest, 2);
    assert.equal(room.stance, 0);
    assert.deepEqual(messagesOfType(host, 'batter:moved'), []);
  });

  it('投球時固定下來的站位隨球路送出；觀戰快照帶目前的站位', () => {
    const { host, guest, watcher, room } = startGame();
    move(guest, -2);
    assert.equal(snapshotOf(room).stance, -2);
    throwPitch(room);
    for (const ws of [guest, watcher]) assert.equal(messagesOfType(ws, 'pitch:incoming')[0].stance, -2);
    assert.equal(messagesOfType(host, 'pitch:confirmed')[0].stance, -2);
  });

  it('判定用伺服器記的站位，不看揮棒訊息裡的值', () => {
    const { guest, host, room } = startGame();
    move(guest, 4);
    throwPitch(room);
    host.sent.length = 0;
    handleMessage(guest, { type: 'swing:attempt', ...swingAt({ directionX: -9 }), stance: -4 });
    assert.ok(Math.abs(toCm(messagesOfType(host, 'hit:result')[0].swing.directionX) + 10) < 1e-9);
  });

  it('同一個半局沿用，換局歸零', () => {
    const { host, guest, room } = startGame();
    move(guest, 2);
    for (let i = 0; i < 9; i += 1) {
      assert.equal(room.stance, 2);
      throwPitch(room);
      handleMessage(guest, { type: 'pitch:no_swing' });
    }
    assert.equal(room.half, 'bottom');
    assert.equal(room.stance, 0);
    move(host, 1); // 換局後房主是打者
    assert.equal(room.stance, 1);
  });

  it('第一球前打者離開時歸零，下一位從 0 開始', () => {
    const { guest, room } = startGame();
    move(guest, 4);
    handleMessage(guest, { type: 'room:create' });
    assert.equal(room.state, 'waiting');
    assert.equal(room.stance, 0);
  });

  it('再來一局歸零', () => {
    const { host, guest, room } = startGame();
    room.state = 'game_over';
    room.stance = 3;
    for (const ws of [host, guest]) handleMessage(ws, { type: 'room:rematch' });
    assert.equal(room.stance, 0);
  });

  it('揮棒紀錄帶站位', () => {
    const room = { matchId: 'm', half: 'top', battingSeat: 'guest', stance: -3, currentPitch: pitchAt(0) };
    assert.equal(toSwingRecord(room, null, { outcome: 'strike' }).stance, -3);
  });
});
