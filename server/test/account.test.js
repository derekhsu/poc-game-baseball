// 登入者在伺服器上的身分：第一則心跳、改名、勾勾（verified）。伺服器只認得帳號編號與暱稱。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer } = require('../gameServer');
const { readConfig } = require('../config');
const { getRoom } = require('../room');
const { messagesOfType } = require('./helpers/fakeWs');

const ACCOUNT = { id: 'account-secret-1', name: '阿德' };
const OTHER = { id: 'account-secret-2', name: '小明' };

// 心跳間隔拉長，測試快轉時間時連線才不會因為沒有回覆而中斷
function setup(options = {}) {
  const logs = [];
  const swings = [];
  const renames = [];
  const game = createGameServer({
    config: readConfig({ HEARTBEAT_MS: '3600000' }),
    log: (line) => logs.push(line),
    onSwing: (record) => swings.push(record),
    onRename: (id, name) => renames.push([id, name]),
    ...options,
  });
  // account 不傳代表這個網址不能登入，null 是訪客
  const join = (...account) => {
    const ws = {
      readyState: 1,
      sent: [],
      closed: null,
      send(raw) { ws.sent.push(JSON.parse(raw)); },
      close(...args) { ws.closed = args; ws.readyState = 2; },
      say: (type, payload = {}) => game.receive(ws, JSON.stringify({ type, ...payload })),
      last: (type) => messagesOfType(ws, type).at(-1),
    };
    game.accept(ws, ...account);
    ws.say('player:loaded');
    return ws;
  };
  return { game, join, logs, swings, renames };
}

/** 建立房間、公開並開放觀戰；回傳代碼 */
function openRoom(host) {
  host.say('room:create');
  const { roomId } = host.last('room:created');
  host.say('room:set_public', { enabled: true });
  host.say('room:set_spectating', { enabled: true });
  return roomId;
}

describe('登入的身分', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('第一則心跳帶 account：登入者是名字、訪客是 null、不能登入時沒有這個欄位', () => {
    const { game, join } = setup();
    assert.deepEqual(join(ACCOUNT).sent[0], { type: 'heartbeat', account: { name: '阿德' } });
    assert.deepEqual(join({ id: 'x', name: null }).sent[0], { type: 'heartbeat', account: { name: null } });
    assert.deepEqual(join(null).sent[0], { type: 'heartbeat', account: null });
    assert.deepEqual(join().sent[0], { type: 'heartbeat' });
    game.close();
  });

  it('named 與 tag 原樣轉送；帳號的其他欄位（含編號）不送', () => {
    const { game, join } = setup();
    const ws = join({ id: 'account-secret-9', name: null, named: true, tag: 'opaque-tag', sub: 'sub-secret' });
    assert.deepEqual(ws.sent[0], { type: 'heartbeat', account: { name: null, named: true, tag: 'opaque-tag' } });
    game.close();
  });

  it('之後的心跳與訪客相同', () => {
    const { game, join } = setup({ config: readConfig({ HEARTBEAT_MS: '1000' }) });
    const ws = join(ACCOUNT);
    mock.timers.tick(1000);
    assert.deepEqual(messagesOfType(ws, 'heartbeat')[1], { type: 'heartbeat' });
    game.close();
  });

  it('帳號的暱稱是這條連線的名字，同樣經過整理', () => {
    const { game, join } = setup();
    const host = join({ id: 'x', name: ' 阿\u200b德 ' });
    assert.deepEqual(host.sent[0].account, { name: '阿德' });
    const roomId = openRoom(host);
    join(null).say('room:join', { roomId });
    assert.deepEqual(host.last('game:ready').names, { host: '阿德', guest: null });
    game.close();
  });

  it('登入者改名有變動時才通知寫入，訪客不通知', () => {
    const { game, join, renames } = setup();
    const user = join(ACCOUNT);
    user.say('player:set_name', { name: '阿德' });
    user.say('player:set_name', { name: ' 阿德 ' });
    user.say('player:set_name', { name: '新名字' });
    user.say('player:set_name', { name: '' });
    join(null).say('player:set_name', { name: '訪客' });
    join().say('player:set_name', { name: '訪客' });
    assert.deepEqual(renames, [[ACCOUNT.id, '新名字'], [ACCOUNT.id, null]]);
    game.close();
  });

  it('在房間裡不能改名，也就不寫入', () => {
    const { game, join, renames } = setup();
    const user = join(ACCOUNT);
    openRoom(user);
    user.say('player:set_name', { name: '新名字' });
    assert.deepEqual(renames, []);
    game.close();
  });

  it('改名寫入丟出例外時，名字照樣生效，連線不中斷', () => {
    const { game, join, logs } = setup({ onRename: () => { throw new Error('資料庫壞了'); } });
    const user = join(ACCOUNT);
    user.say('player:set_name', { name: '新名字' });
    assert.equal(user.closed, null);
    assert.deepEqual(logs, ['帳號暱稱寫入失敗：資料庫壞了']);
    const roomId = openRoom(user);
    join(null).say('room:join', { roomId });
    assert.equal(user.last('game:ready').names.host, '新名字');
    game.close();
  });

  it('有人登入時，帶 names 的訊息與公開列表加上 verified', () => {
    const { game, join } = setup();
    const host = join(ACCOUNT);
    const roomId = openRoom(host);
    const visitor = join(null);
    mock.timers.tick(5000);
    assert.equal(visitor.last('room:list').waiting[0].verified, true);

    const spectator = join(null);
    spectator.say('room:spectate', { watchId: getRoom(roomId).watchId });
    const guest = join(null, { isLoaded: false });
    guest.say('room:join', { roomId });
    const verified = { host: true, guest: false };
    for (const player of [host, guest]) assert.deepEqual(player.last('game:ready').verified, verified);
    assert.deepEqual(spectator.last('spectate:state').verified, verified);
    mock.timers.tick(5000);
    assert.deepEqual(visitor.last('room:list').playing[0].verified, verified);
    game.close();
  });

  it('等待載入中的訊息也有 verified', () => {
    const { game, join } = setup();
    const host = join(ACCOUNT);
    const roomId = openRoom(host);
    const guest = join(OTHER);
    guest._isLoaded = false;
    guest.say('room:join', { roomId });
    for (const player of [host, guest]) assert.deepEqual(player.last('room:loading').verified, { host: true, guest: true });
    game.close();
  });

  it('沒有人登入時，訊息裡沒有 verified', () => {
    const { game, join } = setup();
    const host = join(null);
    const roomId = openRoom(host);
    const visitor = join(null);
    mock.timers.tick(5000);
    assert.ok(!('verified' in visitor.last('room:list').waiting[0]));
    join(null).say('room:join', { roomId });
    assert.ok(!('verified' in host.last('game:ready')));
    mock.timers.tick(5000);
    assert.ok(!('verified' in visitor.last('room:list').playing[0]));
    game.close();
  });

  it('列表中比賽的雙方換成登入與否不同的人時，會重新推送', () => {
    const { game, join } = setup();
    const host = join(null);
    const roomId = openRoom(host);
    const visitor = join(null);
    const first = join({ id: 'x', name: null });
    first.say('room:join', { roomId });
    mock.timers.tick(5000);
    assert.deepEqual(visitor.last('room:list').playing[0].verified, { host: false, guest: true });
    game.leave(first);
    join(null).say('room:join', { roomId });
    mock.timers.tick(5000);
    assert.ok(!('verified' in visitor.last('room:list').playing[0]));
    game.close();
  });

  it('帳號編號不送給任何用戶端，也不寫進揮棒紀錄與錯誤紀錄', () => {
    const { game, join, swings, logs } = setup();
    const host = join(ACCOUNT);
    const roomId = openRoom(host);
    const visitor = join(null);
    const guest = join(OTHER);
    guest.say('room:join', { roomId });
    host.say('pitch:throw', { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
    guest.say('pitch:no_swing');
    mock.timers.tick(5000);
    const all = JSON.stringify([host.sent, guest.sent, visitor.sent, swings, logs]);
    assert.ok(!all.includes('account-secret'));
    assert.equal(swings.length, 1);
    game.close();
  });
});
