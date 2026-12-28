// 暱稱：整理規則、何時可以改、哪些訊息帶名字，以及不寫進任何紀錄。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { cleanName, MAX_NAME_LENGTH } = require('../nickname');
const { createGameServer } = require('../gameServer');
const { DEFAULTS, readConfig } = require('../config');
const { getRoom } = require('../room');
const { lastMessage, messagesOfType } = require('./helpers/fakeWs');

const FULL = '一二三四五六七八九十甲乙'; // 12 個全形字
const PITCH = { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };
const NO_NAMES = { host: null, guest: null };

describe('cleanName', () => {
  it('不是字串、空字串與只有空白都是 null', () => {
    for (const value of [undefined, null, 1, {}, ['阿明'], '', '   ', '\u3000 \u00a0']) {
      assert.equal(cleanName(value), null, JSON.stringify(value));
    }
  });

  it('以 NFC 正規化', () => {
    assert.equal(cleanName('e\u0301'), '\u00e9');
  });

  it('移除看不見與改變書寫方向的字元', () => {
    const invisible = ['\u0000', '\n', '\t', '\u200b', '\u200d', '\u202e', '\u2066', '\ufeff', '\u3164', '\u115f', '\ufe0f', '\u2028', '\u2029', '\u2800', '\ue000', '\ud800', '\udc00', '\u{e0041}'];
    for (const char of invisible) {
      assert.equal(cleanName(`阿${char}明`), '阿明', `U+${char.codePointAt(0).toString(16)}`);
      assert.equal(cleanName(char), null);
    }
  });

  it('連續的組合符號最多保留 2 個', () => {
    assert.equal(cleanName(`x${'\u0301'.repeat(20)}y`), 'x\u0301\u0301y');
  });

  it('連續空白縮為一個，去掉頭尾', () => {
    assert.equal(cleanName('  阿 \u3000\u00a0 明  '), '阿 明');
  });

  it('超過 12 個碼位截斷，再去掉尾端空白', () => {
    assert.equal(MAX_NAME_LENGTH, 12);
    assert.equal(cleanName(FULL), FULL);
    assert.equal(cleanName(`${FULL}丙丁`), FULL);
    assert.equal(cleanName('abcdefghijk lmn'), 'abcdefghijk');
    assert.equal(cleanName('😀'.repeat(20)), '😀'.repeat(12)); // 以碼位計，不會切出半個字
  });

  it('由多個字元組成的表情符號會拆開，但不出錯', () => {
    assert.equal(cleanName('👨\u200d👩\u200d👦'), '👨👩👦');
    assert.equal(cleanName('❤\ufe0f'), '❤');
    const flags = cleanName(`a${'🇹🇼'.repeat(8)}`); // 第 12 個碼位切在國旗中間
    assert.equal([...flags].length, 12);
    assert.ok(flags.isWellFormed());
  });
});

// 心跳間隔拉長，測試快轉時間時連線才不會因為沒有回覆而中斷
function setup() {
  const logs = [];
  const swings = [];
  const game = createGameServer({
    config: readConfig({ HEARTBEAT_MS: '3600000' }),
    log: (line) => logs.push(line),
    onSwing: (record) => swings.push(record),
  });
  const join = (name, { isLoaded = true } = {}) => {
    const ws = {
      readyState: 1,
      sent: [],
      closed: null,
      send(raw) { ws.sent.push(JSON.parse(raw)); },
      close(...args) { ws.closed = args; ws.readyState = 2; },
      say: (type, payload = {}) => game.receive(ws, JSON.stringify({ type, ...payload })),
      last: (type) => messagesOfType(ws, type).at(-1),
    };
    game.accept(ws);
    if (name !== undefined) ws.say('player:set_name', { name });
    if (isLoaded) ws.say('player:loaded');
    return ws;
  };
  const openRoom = (name, { spectate = false, isPublic = false } = {}) => {
    const host = join(name);
    host.say('room:create');
    const { roomId } = lastMessage(host);
    if (spectate) host.say('room:set_spectating', { enabled: true });
    const { watchId } = lastMessage(host);
    if (isPublic) host.say('room:set_public', { enabled: true });
    return { host, roomId, room: getRoom(roomId), watchId };
  };
  return { game, join, openRoom, logs, swings };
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

const push = () => mock.timers.tick(DEFAULTS.ROOM_LIST_PUSH_MS);

describe('雙方的名字', () => {
  it('game:ready 帶兩人的名字，以席位為鍵，經過整理', () => {
    const { host, roomId } = env.openRoom('  阿\u200b明 ');
    const guest = env.join(`${FULL}丙`);
    guest.say('room:join', { roomId });
    for (const ws of [host, guest]) assert.deepEqual(ws.last('game:ready').names, { host: '阿明', guest: FULL });
  });

  it('還沒載入完時，room:loading 也帶名字', () => {
    const { host, roomId } = env.openRoom('阿明');
    const guest = env.join('小華', { isLoaded: false });
    guest.say('room:join', { roomId });
    for (const ws of [host, guest]) assert.deepEqual(ws.last('room:loading').names, { host: '阿明', guest: '小華' });
  });

  it('沒有取名或名字不合法是 null，連線不關閉', () => {
    const { host, roomId } = env.openRoom();
    const guest = env.join({ evil: true });
    guest.say('room:join', { roomId });
    assert.deepEqual(host.last('game:ready').names, NO_NAMES);
    assert.equal(guest.closed, null);
  });

  it('在房間裡不能改名，整場到再來一局都不變', () => {
    const { host, roomId, room } = env.openRoom('阿明');
    host.say('player:set_name', { name: '改名' }); // 等待中
    const guest = env.join('小華');
    guest.say('room:join', { roomId });
    guest.say('player:set_name', { name: '改名' });
    room.state = 'game_over';
    host.say('player:set_name', { name: '改名' });
    host.say('room:rematch');
    guest.say('room:rematch');
    assert.deepEqual(guest.last('game:ready').names, { host: '阿明', guest: '小華' });
  });

  it('換局後席位與名字不對調', () => {
    const { host, roomId, watchId } = env.openRoom('阿明', { spectate: true });
    const guest = env.join('小華');
    guest.say('room:join', { roomId });
    for (let i = 0; i < 9; i += 1) {
      host.say('pitch:throw', PITCH);
      guest.say('pitch:no_swing');
    }
    assert.equal(guest.last('inning:switch').half, 'bottom');
    const watcher = env.join();
    watcher.say('room:spectate', { watchId });
    assert.deepEqual(watcher.last('spectate:state').names, { host: '阿明', guest: '小華' });
  });

  it('對手離開、回到首頁後可以改名', () => {
    const first = env.openRoom('阿明');
    const guest = env.join('小華');
    guest.say('room:join', { roomId: first.roomId });
    env.game.leave(first.host);
    guest.say('player:set_name', { name: '新名字' });
    const second = env.openRoom('房主二');
    guest.say('room:join', { roomId: second.roomId });
    assert.equal(second.host.last('game:ready').names.guest, '新名字');
  });

  it('重新連線是新的連線，沒有再送名字就沒有名字', () => {
    const before = env.openRoom('阿明');
    env.game.leave(before.host);
    const { host, roomId } = env.openRoom();
    env.join().say('room:join', { roomId });
    assert.deepEqual(host.last('game:ready').names, NO_NAMES);
  });

  it('第一球前對手離開，下一位加入時顯示新的名字', () => {
    const { host, roomId, watchId } = env.openRoom('阿明', { spectate: true });
    const watcher = env.join();
    watcher.say('room:spectate', { watchId });
    const first = env.join('小華');
    first.say('room:join', { roomId });
    env.game.leave(first);
    assert.deepEqual(watcher.last('spectate:state').names, { host: '阿明', guest: null });
    env.join().say('room:join', { roomId });
    assert.deepEqual(host.last('game:ready').names, { host: '阿明', guest: null });
    assert.deepEqual(watcher.last('spectate:state').names, { host: '阿明', guest: null });
  });

  it('正在觀戰時不能改名', () => {
    const { watchId } = env.openRoom('阿明', { spectate: true });
    const watcher = env.join();
    watcher.say('room:spectate', { watchId });
    watcher.say('player:set_name', { name: '偷改' });
    assert.equal(watcher._name ?? null, null);
  });
});

describe('公開房間列表', () => {
  it('等待中顯示房主的名字，比賽中顯示雙方', () => {
    const visitor = env.join();
    const waiting = env.openRoom('阿明', { isPublic: true });
    const playing = env.openRoom(undefined, { isPublic: true, spectate: true });
    env.join('小華').say('room:join', { roomId: playing.roomId });
    push();
    const list = visitor.last('room:list');
    assert.deepEqual(list.waiting.map((r) => r.name), ['阿明']);
    assert.deepEqual(list.playing.map((r) => r.names), [{ host: null, guest: '小華' }]);
    assert.ok(!JSON.stringify(list).includes(waiting.roomId));
  });

  it('私人房間的名字不出現在列表', () => {
    const visitor = env.join();
    const secret = env.openRoom('私人房主', { spectate: true });
    env.join('私人對手').say('room:join', { roomId: secret.roomId });
    push();
    assert.ok(!JSON.stringify(visitor.sent).includes('私人'));
  });

  it('同一間在推送前換了對手，名字不同也要推送', () => {
    const visitor = env.join();
    const { roomId } = env.openRoom('阿明', { isPublic: true, spectate: true });
    const first = env.join('甲');
    first.say('room:join', { roomId });
    push();
    assert.equal(visitor.last('room:list').playing[0].names.guest, '甲');
    env.game.leave(first);
    env.join('乙').say('room:join', { roomId });
    push();
    assert.equal(visitor.last('room:list').playing[0].names.guest, '乙');
  });
});

it('揮棒紀錄、錯誤紀錄與送出的訊息不含名字以外的身分欄位，紀錄也不含名字', () => {
  const { host, roomId } = env.openRoom('祕密甲');
  const guest = env.join('祕密乙');
  guest.say('room:join', { roomId });
  host.say('pitch:throw', PITCH);
  guest.say('swing:attempt', { timing: 1, directionX: 0, directionY: 0, power: 0 });
  assert.equal(env.swings.length, 1);
  assert.ok(!JSON.stringify([env.swings, env.logs]).includes('祕密'));
  assert.ok(!JSON.stringify([host.sent, guest.sent]).includes('verified'));
  assert.equal(guest._verified, false);
});
