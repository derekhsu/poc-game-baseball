// 聊天：身分、頻率限制、狀態限制、送出順序，以及不影響比賽、不進紀錄。
// 與觀戰的測試一樣經由 gameServer 收送訊息，但不開連接埠。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer } = require('../gameServer');
const { readConfig } = require('../config');
const { getRoom } = require('../room');
const { cleanText } = require('../nickname');
const { MAX_CHAT_LENGTH } = require('../chat');
const { lastMessage } = require('./helpers/fakeWs');

const PITCH = { pitchType: 'slider', targetX: 0.2, targetY: 0, speed: 0.5 };

let game;
let logs;
let swings;
let order; // 全部連線收到聊天訊息的先後

function join(account, name) {
  const ws = {
    readyState: 1,
    sent: [],
    closed: 0,
    breakSend: false,
    send(raw) {
      if (ws.breakSend) throw new Error('送不出去');
      const msg = JSON.parse(raw);
      if (msg.type === 'chat:message') order.push(ws);
      if (msg.type !== 'room:list' && msg.type !== 'heartbeat') ws.sent.push(msg);
    },
    close() { ws.closed += 1; ws.readyState = 2; },
    say: (type, payload = {}) => game.receive(ws, JSON.stringify({ type, ...payload })),
    chats: () => ws.sent.filter((msg) => msg.type === 'chat:message'),
    rejected: () => ws.sent.filter((msg) => msg.type === 'chat:rejected'),
    clear: () => { ws.sent.length = 0; },
  };
  game.accept(ws, account);
  ws.say('player:loaded');
  if (name) ws.say('player:set_name', { name });
  return ws;
}

// 一場開放觀戰的比賽
function startMatch({ watchers = 1, hostAccount, names = [] } = {}) {
  const host = join(hostAccount, names[0]);
  host.say('room:create');
  const { roomId } = lastMessage(host);
  host.say('room:set_spectating', { enabled: true });
  const { watchId } = lastMessage(host);
  const spectators = Array.from({ length: watchers }, (_, i) => {
    const ws = join(undefined, names[2 + i]);
    ws.say('room:spectate', { watchId });
    return ws;
  });
  const guest = join(undefined, names[1]);
  guest.say('room:join', { roomId });
  const all = [host, guest, ...spectators];
  for (const ws of all) ws.clear();
  order.length = 0;
  return { host, guest, spectators, spectator: spectators[0], all, room: getRoom(roomId), watchId };
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  logs = [];
  swings = [];
  order = [];
  game = createGameServer({ config: readConfig({}), log: (line) => logs.push(line), onSwing: (record) => swings.push(record) });
});
afterEach(() => {
  game.close();
  mock.timers.reset();
});

describe('聊天的送出與身分', () => {
  it('雙方與觀戰者都收到；只有送出的人多 you', () => {
    const { host, guest, spectator } = startMatch({ names: ['阿明', '小華', '觀眾甲'] });
    host.say('chat:send', { text: '  加油 ' });
    const message = { type: 'chat:message', from: 'host', name: '阿明', text: '加油' };
    assert.deepEqual(host.chats(), [{ ...message, you: true }]);
    assert.deepEqual(guest.chats(), [message]);
    assert.deepEqual(spectator.chats(), [message]);
  });

  it('身分與名字只取自連線，訊息裡偽造的欄位不理會', () => {
    const { host, guest, spectator } = startMatch({ names: ['阿明', '小華', '觀眾甲'] });
    spectator.say('chat:send', { text: 'hi', from: 'host', name: '阿明', verified: true, you: true, seat: 'host' });
    assert.deepEqual(host.chats(), [{ type: 'chat:message', from: 'spectator', name: '觀眾甲', text: 'hi' }]);
    guest.say('chat:send', { text: 'yo', from: 'host' });
    assert.equal(host.chats()[1].from, 'guest');
  });

  it('沒有暱稱時 name 為 null；登入者多帶 verified，不洩漏帳號編號', () => {
    const { host, guest } = startMatch({ hostAccount: { id: 'account-secret', name: '登入者' } });
    host.say('chat:send', { text: 'a' });
    guest.say('chat:send', { text: 'b' });
    assert.deepEqual(guest.chats()[0], { type: 'chat:message', from: 'host', name: '登入者', verified: true, text: 'a' });
    assert.deepEqual(guest.chats()[1], { type: 'chat:message', from: 'guest', name: null, text: 'b', you: true });
    assert.ok(!JSON.stringify(guest.sent).includes('account-secret'));
  });

  it('先送玩家再送觀戰者，觀眾發言也一樣', () => {
    const { host, guest, spectators } = startMatch({ watchers: 2 });
    spectators[0].say('chat:send', { text: 'x' });
    assert.deepEqual(order.slice(0, 2), [host, guest]);
    assert.equal(order.length, 4);
  });

  it('文字沿用暱稱的整理規則，超過 60 個字截斷', () => {
    const { host, guest } = startMatch();
    host.say('chat:send', { text: `a\u200B\n  b\u0301\u0301\u0301\u0301` });
    assert.equal(guest.chats()[0].text, cleanText(`a\u200B\n  b\u0301\u0301\u0301\u0301`, MAX_CHAT_LENGTH));
    host.say('chat:send', { text: '𠮷'.repeat(70) });
    assert.equal([...guest.chats()[1].text].length, 60);
    assert.equal(MAX_CHAT_LENGTH, 60);
  });

  it('送不出去的連線不影響其他人', () => {
    const { host, guest, spectator } = startMatch();
    guest.breakSend = true;
    host.say('chat:send', { text: 'a' });
    assert.equal(spectator.chats().length, 1);
    assert.equal(host.closed, 0);
  });
});

describe('聊天的限制', () => {
  it('沒有內容、不是字串、不在場的一律忽略，不關線、不扣額度', () => {
    const { host, guest } = startMatch();
    for (const text of ['', '   ', '\u200B', 5, null, { a: 1 }, ['a'], undefined]) host.say('chat:send', { text });
    const outsider = join();
    outsider.say('chat:send', { text: 'hi' });
    assert.equal(guest.chats().length, 0);
    assert.deepEqual([host.rejected().length, outsider.rejected().length, host.closed, outsider.closed], [0, 0, 0, 0]);
    for (let i = 0; i < 5; i += 1) host.say('chat:send', { text: String(i) });
    assert.equal(guest.chats().length, 5);
  });

  it('等待對手與載入中不接受', () => {
    const host = join();
    host.say('room:create');
    const { roomId } = lastMessage(host);
    host.say('chat:send', { text: 'a' });
    const guest = join();
    guest._isLoaded = false;
    guest.say('room:join', { roomId });
    assert.equal(getRoom(roomId).state, 'loading');
    host.say('chat:send', { text: 'b' });
    guest.say('chat:send', { text: 'c' });
    assert.equal(host.chats().length + guest.chats().length, 0);
  });

  it('球在飛與打完後可以聊；打完後不轉送觀戰者的', () => {
    const match = startMatch();
    const { host, guest, spectator, room } = match;
    room.pitcher.say('pitch:throw', PITCH);
    host.say('chat:send', { text: '飛行中' });
    assert.equal(guest.chats().length, 1);
    room.state = 'game_over';
    guest.say('chat:send', { text: '好球賽' });
    assert.equal(host.chats().length, 2);
    spectator.say('chat:send', { text: '還在嗎' });
    assert.equal(host.chats().length, 2);
  });

  it('打完後玩家的話只給兩位玩家，還連著的觀戰者收不到', () => {
    const { host, guest, spectator, room } = startMatch();
    room.state = 'game_over';
    host.say('chat:send', { text: '打得好' });
    guest.say('chat:send', { text: '再一場' });
    assert.deepEqual([host.chats().length, guest.chats().length], [2, 2]);
    assert.equal(spectator.chats().length, 0);
  });

  it('打完後觀戰者送出會得到 ended，不轉送、不扣額度；空白仍忽略', () => {
    const { host, guest, spectator, room } = startMatch();
    const state = room.state;
    room.state = 'game_over';
    spectator.say('chat:send', { text: '   ' });
    assert.equal(spectator.rejected().length, 0);
    for (let i = 0; i < 4; i += 1) spectator.say('chat:send', { text: '好球賽' });
    assert.deepEqual(spectator.rejected(), Array(4).fill({ type: 'chat:rejected', reason: 'ended' }));
    assert.deepEqual([host.chats().length, guest.chats().length, host.rejected().length, spectator.closed], [0, 0, 0, 0]);
    room.state = state;
    for (let i = 0; i < 2; i += 1) spectator.say('chat:send', { text: String(i) });
    assert.equal(host.chats().length, 2);
  });

  it('已經不在觀戰的人不回 ended', () => {
    const { host, spectator, room } = startMatch();
    room.state = 'game_over';
    host.say('room:create'); // 房主離開，房間刪除、觀戰結束
    spectator.say('chat:send', { text: '還在嗎' });
    assert.equal(spectator.rejected().length, 0);
  });

  it('玩家連發 5 則，之後每秒 1 則；超過的回覆 too_fast 而不斷線', () => {
    const { host, guest, spectator } = startMatch();
    for (let i = 0; i < 8; i += 1) host.say('chat:send', { text: `訊息${i}` });
    assert.equal(guest.chats().length, 5);
    assert.deepEqual(host.rejected(), Array(3).fill({ type: 'chat:rejected', reason: 'too_fast' }));
    assert.equal(guest.rejected().length + spectator.rejected().length, 0);
    assert.equal(host.closed, 0);
    mock.timers.tick(1000);
    host.say('chat:send', { text: 'ok' });
    host.say('chat:send', { text: 'no' });
    assert.equal(guest.chats().length, 6);
  });

  it('觀戰者連發 2 則，之後每 3 秒 1 則；重送 room:spectate 不會補滿', () => {
    const { host, spectator, watchId } = startMatch();
    for (let i = 0; i < 3; i += 1) spectator.say('chat:send', { text: String(i) });
    assert.equal(host.chats().length, 2);
    spectator.say('room:spectate', { watchId });
    spectator.say('chat:send', { text: 'again' });
    assert.equal(host.chats().length, 2);
    mock.timers.tick(2900);
    spectator.say('chat:send', { text: '太早' });
    assert.equal(host.chats().length, 2);
    mock.timers.tick(200);
    spectator.say('chat:send', { text: '可以了' });
    assert.equal(host.chats().length, 3);
  });

  it('玩家之後改當觀戰者，用觀戰者的額度', () => {
    const first = startMatch({ watchers: 0 });
    first.host.say('chat:send', { text: 'a' });
    first.host.say('room:create'); // 離開第一場
    const second = startMatch({ watchers: 0 });
    const { guest } = first;
    guest.say('room:spectate', { watchId: second.watchId });
    for (let i = 0; i < 3; i += 1) guest.say('chat:send', { text: String(i) });
    assert.equal(second.host.chats().length, 2);
  });
});

describe('聊天不影響比賽、不留紀錄', () => {
  it('不更新 progressAt，也不改房間狀態與計數', () => {
    const { host, guest, room } = startMatch();
    const before = { progressAt: room.progressAt, state: room.state, count: structuredClone(room.count) };
    mock.timers.tick(5000);
    host.say('chat:send', { text: 'a' });
    guest.say('chat:send', { text: 'b' });
    assert.deepEqual({ progressAt: room.progressAt, state: room.state, count: room.count }, before);
  });

  it('內容不進伺服器紀錄與揮棒紀錄，房間與連線上也不留', () => {
    const { host, guest, room } = startMatch();
    const secret = '不可留下的內容';
    for (let i = 0; i < 8; i += 1) host.say('chat:send', { text: secret });
    room.pitcher.say('pitch:throw', PITCH);
    room.batter.say('pitch:no_swing');
    assert.equal(swings.length, 1);
    assert.ok(!JSON.stringify([logs, swings]).includes(secret));
    const kept = Object.values({ ...room, pitcher: null, batter: null, spectators: null });
    assert.ok(!JSON.stringify(kept).includes(secret));
    assert.ok(!JSON.stringify(Object.entries(guest).filter(([key]) => key.startsWith('_'))).includes(secret));
  });
});
