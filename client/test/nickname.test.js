// 暱稱的用戶端：兩份整理函式一致、送出的時機與順序、缺少 names 時的替代文字。
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ASKED_KEY, NAME_KEY, cleanName, createNickname, readNames } from '../src/nickname.js';
import { greet } from '../src/greeting.js';
import { useGameStore } from '../src/store/useGameStore.js';
import { getOpponentName, getTeamName } from '../src/components/playerNames.js';
import { getRematchView } from '../src/components/rematchView.js';
import { getRowLines, holdRows, toRows } from '../src/components/roomRows.js';
import { createWatching } from '../src/watching.js';

const server = createRequire(import.meta.url)('../../server/nickname.js');
const INITIAL = useGameStore.getState();
const get = () => useGameStore.getState();

beforeEach(() => useGameStore.setState(INITIAL, true));

it('兩份 cleanName 的結果相同', () => {
  const samples = [
    undefined, null, 3, '', '  ', '阿明', '  阿 \u3000 明 ', 'e\u0301', `x${'\u0301'.repeat(9)}`, '一二三四五六七八九十甲乙丙丁',
    'abcdefghijk lmn', '👨\u200d👩\u200d👦', `a${'🇹🇼'.repeat(8)}`, '❤\ufe0f', 'a\u200d\u0301',
  ];
  // 各類看不見的字元，加上整個基本平面抽樣
  for (let code = 0; code <= 0xffff; code += 7) samples.push(`a${String.fromCharCode(code)}b`);
  for (const code of [0x200b, 0x202e, 0x2800, 0x3164, 0xfeff, 0xd800, 0xe000, 0xe0041]) samples.push(`甲${String.fromCodePoint(code)}乙`);
  for (const value of samples) assert.equal(cleanName(value), server.cleanName(value), JSON.stringify(value));
});

function setup({ saved = {}, status = 'open', broken = false } = {}) {
  const data = new Map(Object.entries(saved));
  const sent = [];
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  const nickname = createNickname({
    getStorage: () => {
      if (broken) throw new Error('SecurityError');
      return storage;
    },
    getStore: get,
    send: (type, payload) => sent.push([type, payload]),
  });
  get().setConnectionStatus(status);
  nickname.load();
  return { nickname, sent, data };
}

describe('送出名字', () => {
  it('連上時送出存著的名字（經過整理）；沒有名字不送', () => {
    const named = setup({ saved: { [NAME_KEY]: ' 阿\u200b明 ' } });
    assert.equal(get().nickname, '阿明');
    named.nickname.connected();
    assert.deepEqual(named.sent, [['player:set_name', { name: '阿明' }]]);
    const anonymous = setup();
    anonymous.nickname.connected();
    assert.deepEqual(anonymous.sent, []);
  });

  it('打字不送，確定才送；沒改不重送；清空要送', () => {
    const { nickname, sent, data } = setup();
    nickname.connected();
    get().setNickname('阿');
    get().setNickname('阿明 ');
    assert.deepEqual(sent, []);
    nickname.commit();
    nickname.commit();
    assert.deepEqual(sent, [['player:set_name', { name: '阿明' }]]);
    assert.equal(get().nickname, '阿明');
    assert.equal(data.get(NAME_KEY), '阿明');
    get().setNickname('  ');
    nickname.commit();
    assert.deepEqual(sent.at(-1), ['player:set_name', { name: null }]);
    assert.equal(data.has(NAME_KEY), false);
  });

  it('每次重新連線都再送一次已確定的名字，不動打到一半的字', () => {
    const { nickname, sent } = setup({ saved: { [NAME_KEY]: '阿明' } });
    nickname.connected();
    get().setNickname('打到一半 ');
    nickname.connected();
    assert.deepEqual(sent.map(([, { name }]) => name), ['阿明', '阿明']);
    assert.equal(get().nickname, '打到一半 ');
  });

  it('沒連上時確定的名字，連上後送出', () => {
    const { nickname, sent } = setup({ status: 'offline' });
    get().setNickname('阿明');
    nickname.commit();
    assert.deepEqual(sent, []);
    get().setConnectionStatus('open');
    nickname.connected();
    assert.deepEqual(sent, [['player:set_name', { name: '阿明' }]]);
  });

  it('邀請小畫面：沒有名字而且沒問過才問', () => {
    assert.equal(setup().nickname.shouldAsk(), true);
    assert.equal(setup({ saved: { [NAME_KEY]: '阿明' } }).nickname.shouldAsk(), false);
    assert.equal(setup({ saved: { [ASKED_KEY]: '1' } }).nickname.shouldAsk(), false);
    const { nickname } = setup();
    nickname.markAsked();
    assert.equal(nickname.shouldAsk(), false);
  });

  it('瀏覽器不給用儲存空間時照常運作', () => {
    const { nickname, sent } = setup({ broken: true });
    get().setNickname('阿明');
    nickname.commit();
    nickname.markAsked();
    assert.equal(nickname.shouldAsk(), true);
    assert.equal(sent.length, 1);
  });
});

it('連上時的順序：載入完成、名字，之後才自動加入或進場觀戰', () => {
  for (const isWatching of [false, true]) {
    const log = [];
    greet({
      isModelLoaded: true,
      send: (type) => log.push(type),
      nickname: { connected: () => log.push('player:set_name') },
      watching: isWatching ? { request: () => log.push('room:spectate') } : null,
      joinFromShareLink: () => log.push('room:join'),
    });
    assert.deepEqual(log, ['player:loaded', 'player:set_name', isWatching ? 'room:spectate' : 'room:join']);
  }
});

describe('收到的名字', () => {
  it('缺少或不合理的值都當作沒有名字', () => {
    const none = { host: null, guest: null };
    for (const value of [undefined, null, 'x', {}, { host: 1, guest: '' }]) assert.deepEqual(readNames(value), none);
    assert.deepEqual(readNames({ host: '阿明' }), { host: '阿明', guest: null });
  });

  it('對手與隊伍的稱呼', () => {
    const names = { host: '阿明', guest: null };
    assert.equal(getOpponentName(names, 'guest'), '阿明');
    assert.equal(getOpponentName(names, 'host'), '對手');
    assert.equal(getOpponentName(undefined, 'host'), '對手');
    assert.equal(getTeamName(names, 'host'), '紅隊 阿明');
    assert.equal(getTeamName(names, 'guest'), '藍隊');
    const same = { host: '阿明', guest: '阿明' };
    assert.notEqual(getTeamName(same, 'host'), getTeamName(same, 'guest'));
  });

  it('再來一局的說明用暱稱；沒有取名時維持原文', () => {
    const base = { rematch: { you: false, opponent: false }, rematchPending: false, opponentLeft: false, rematchUnavailable: null, seat: 'host', names: { host: null, guest: '小華' } };
    const message = (more) => getRematchView({ ...base, ...more }).message;
    assert.equal(message({ opponentLeft: true }), '小華已離開');
    assert.equal(message({ rematchPending: true }), '等待小華回應...');
    assert.equal(message({ rematch: { you: false, opponent: true } }), '小華想再來一局');
    const plain = { host: null, guest: null };
    assert.equal(message({ names: plain, opponentLeft: true }), '對手已離開');
    assert.equal(message({ names: plain, rematchPending: true }), '等待對手回應...');
    assert.equal(message({ names: plain, rematch: { you: false, opponent: true } }), '對手想再來一局');
  });

  it('names 屬於單場比賽', () => {
    get().setNames({ host: '阿明', guest: null });
    get().resetMatch();
    assert.deepEqual(get().names, { host: null, guest: null });
  });

  it('觀戰的快照：比賽中與打完後都有名字，等待中清掉', () => {
    const watching = createWatching({ watchId: 'w', getStore: get, send: () => {}, closeConnection: () => {}, cancelResultHold: () => {} });
    const snapshot = { type: 'spectate:state', half: 'top', count: { strikes: 0, balls: 0, outs: 0 }, score: { host: 1, guest: 0 }, winner: null };
    const names = { host: '阿明', guest: '小華' };
    watching.start();
    watching.handle({ ...snapshot, state: 'pitcher_turn', names });
    assert.deepEqual(get().names, names);
    watching.handle({ ...snapshot, state: 'waiting', names: { host: '阿明', guest: null } });
    assert.deepEqual(get().names, { host: null, guest: null });
    watching.handle({ ...snapshot, state: 'game_over', winner: 'host', names });
    assert.equal(get().gamePhase, 'game_over');
    assert.deepEqual(get().names, names);
    watching.handle({ ...snapshot, state: 'pitcher_turn' }); // 舊版伺服器
    assert.deepEqual(get().names, { host: null, guest: null });
  });
});

describe('公開房間的各列', () => {
  const waited = '等待對手，剛開始等';
  it('沒有取名時只有原本的一行', () => {
    assert.deepEqual(getRowLines({ listId: 'a', name: null }, waited), { title: null, detail: waited });
    assert.deepEqual(getRowLines({ listId: 'a' }, waited), { title: null, detail: waited }); // 舊版伺服器
    assert.deepEqual(getRowLines({ watchId: 'w', names: { host: null, guest: null } }, '比賽中，0 人觀看'), { title: null, detail: '比賽中，0 人觀看' });
  });

  it('有名字時加一行：房主；比賽中兩個名字分開，才能各自截斷', () => {
    assert.deepEqual(getRowLines({ listId: 'a', name: '阿明' }, waited), { title: [{ name: '阿明', verified: false }], detail: waited });
    assert.deepEqual(getRowLines({ watchId: 'w', names: { host: '阿明', guest: null } }, '比賽中，0 人觀看'), { title: [{ name: '阿明', verified: false }, { name: '藍隊', verified: false }], detail: '比賽中，0 人觀看' });
  });

  it('維持順序時，已經不在的列仍留著名字', () => {
    const held = toRows({ waiting: [{ listId: 'a', name: '阿明', waitedSec: 0 }], playing: [] });
    assert.equal(holdRows(held, [])[0].name, '阿明');
  });
});
