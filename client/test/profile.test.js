// 個人頁面：要資料的流程、內容的整理與顯示的文字。
import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { REPLY_TIMEOUT_MS, createProfileLoader, readProfile } from '../src/profile.js';
import { formatDay, formatSince, getOpponentLabel, getResult, getWinRate } from '../src/components/profileText.js';

const MESSAGE = {
  type: 'account:profile', since: '2026-12', wins: 7, losses: 4, draws: 1, runsFor: 31, runsAgainst: 24,
  recent: [{ day: '2026-12-29', score: 4, opponentScore: 2, opponent: '小明' }],
};

function setup(connectionStatus = 'open') {
  const store = {
    connectionStatus,
    profile: null,
    setProfile(profile) { store.profile = profile; },
  };
  const sent = [];
  return { store, sent, loader: createProfileLoader({ getStore: () => store, send: (type) => sent.push(type) }) };
}

describe('要個人頁面', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('送出後載入中，收到就顯示', () => {
    const { loader, store, sent } = setup();
    loader.request();
    assert.deepEqual(sent, ['account:profile']);
    assert.equal(store.profile.status, 'loading');
    loader.reply(MESSAGE);
    assert.equal(store.profile.status, 'ready');
    assert.equal(store.profile.data.wins, 7);
    mock.timers.tick(REPLY_TIMEOUT_MS * 2);
    assert.equal(store.profile.status, 'ready');
  });

  it('沒有回應就停止等待，可以再要一次', () => {
    const { loader, store, sent } = setup();
    loader.request();
    mock.timers.tick(REPLY_TIMEOUT_MS);
    assert.equal(store.profile.status, 'failed');
    loader.request();
    assert.equal(store.profile.status, 'loading');
    assert.equal(sent.length, 2);
  });

  it('沒連上時不送，顯示連不上；連上後再要就有', () => {
    const { loader, store, sent } = setup('offline');
    loader.request();
    assert.deepEqual(sent, []);
    assert.equal(store.profile.status, 'offline');
    store.connectionStatus = 'open';
    loader.request();
    assert.equal(store.profile.status, 'loading');
  });

  it('每次打開都重新要，不顯示上一次的資料', () => {
    const { loader, store } = setup();
    loader.request();
    loader.reply(MESSAGE);
    loader.request();
    assert.deepEqual(store.profile, { status: 'loading', data: null });
  });
});

describe('readProfile', () => {
  it('缺少或型別不對的欄位用安全的值', () => {
    assert.deepEqual(readProfile({}), { since: null, wins: 0, losses: 0, draws: 0, runsFor: 0, runsAgainst: 0, recent: [] });
    assert.deepEqual(readProfile(MESSAGE).recent, [{ day: '2026-12-29', score: 4, opponentScore: 2, opponent: '小明', unnamed: false }]);
  });
});

describe('顯示的文字', () => {
  it('勝率是勝除以場次，沒有比賽時顯示「－」', () => {
    assert.equal(getWinRate({ wins: 7, losses: 4, draws: 1 }), '58%');
    assert.equal(getWinRate({ wins: 0, losses: 0, draws: 0 }), '－');
  });

  it('日期、加入年月、勝敗與對手', () => {
    assert.equal(formatDay('2026-12-09'), '12/9');
    assert.equal(formatSince('2026-03'), '2026 年 3 月加入');
    assert.equal(formatSince(null), '');
    assert.deepEqual([getResult(2, 1), getResult(1, 2), getResult(2, 2)], ['win', 'lose', 'draw']);
    assert.equal(getOpponentLabel({ opponent: '小明' }), '小明');
    assert.equal(getOpponentLabel({ opponent: null, unnamed: true }), '沒取暱稱的玩家');
    assert.equal(getOpponentLabel({ opponent: null }), '已刪除的玩家');
  });
});
