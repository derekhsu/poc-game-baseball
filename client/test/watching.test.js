// 觀戰端的流程：進場、快照、斷線後回來與各種結束，用真正的 store 與模擬計時器測試。
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { useGameStore } from '../src/store/useGameStore.js';
import { REPLY_TIMEOUT_MS, RESYNC_HIDDEN_MS, createWatching, getNextRole, getPitcherSeat, readWatchId } from '../src/watching.js';
import { getWatchText, isWatchOver } from '../src/components/watchText.js';

const INITIAL = useGameStore.getState();
const get = () => useGameStore.getState();
const SNAPSHOT = { type: 'spectate:state', state: 'pitcher_turn', half: 'top', count: { strikes: 1, balls: 2, outs: 1 }, score: { host: 0, guest: 3 }, winner: null };

function setup() {
  const calls = [];
  const watching = createWatching({
    watchId: 'abc',
    getStore: get,
    send: (type, payload) => calls.push([type, payload]),
    closeConnection: () => calls.push('close'),
    cancelResultHold: () => { calls.push('cancelHold'); get().clearResult(); },
    clearChat: () => calls.push('clearChat'),
  });
  const count = (name) => calls.filter((call) => call === name || call[0] === name).length;
  watching.start();
  calls.length = 0;
  return { watching, calls, count };
}

describe('觀戰流程', () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
    useGameStore.setState(INITIAL, true);
  });
  afterEach(() => mock.timers.reset());

  it('連上後送出觀戰代碼；依快照顯示等待、載入中與比賽', () => {
    const { watching, calls } = setup();
    assert.equal(get().isSpectator, true);
    assert.deepEqual([get().gamePhase, get().watchStatus], ['watching', 'entering']);
    watching.request();
    assert.deepEqual(calls, [['room:spectate', { watchId: 'abc' }]]);

    for (const state of ['waiting', 'loading']) {
      watching.handle({ ...SNAPSHOT, state });
      assert.deepEqual([get().gamePhase, get().watchStatus], ['watching', state]);
    }
    watching.handle({ ...SNAPSHOT, half: 'bottom' });
    assert.equal(get().gamePhase, 'playing');
    assert.equal(get().inningHalf, 'bottom');
    assert.deepEqual(get().count, SNAPSHOT.count);
    assert.deepEqual(get().score, SNAPSHOT.score);
    assert.deepEqual([get().role, get().seat, get().roomId], [null, null, null]);
    mock.timers.tick(REPLY_TIMEOUT_MS * 2);
    assert.equal(calls.includes('close'), false); // 已經回應，不會逾時
  });

  it('球飛行中進場：不顯示這一球，清掉之前留下的球與大字', () => {
    const { watching, count } = setup();
    get().setIncomingPitch({ pitchType: 'fastball', startedAt: 0 });
    get().showResult({ outcome: 'strike' });
    watching.handle({ ...SNAPSHOT, state: 'ball_in_flight' });
    assert.equal(get().gamePhase, 'playing');
    assert.deepEqual([get().incomingPitch, get().lastResult, get().resultHold], [null, null, false]);
    assert.equal(get().gameState, 'pitcher_turn');
    assert.equal(count('cancelHold'), 1);
  });

  it('結束後進場：直接顯示結果並關閉連線', () => {
    const { watching, count } = setup();
    watching.handle({ ...SNAPSHOT, state: 'game_over', winner: 'guest' });
    assert.deepEqual([get().gamePhase, get().winner], ['game_over', 'guest']);
    assert.equal(count('close'), 1);
  });

  it('每一種無法繼續的情況都關閉連線、清掉停留並說明原因', () => {
    const endings = [
      [{ type: 'spectate:error', error: 'spectate_not_found' }, 'spectate_not_found'],
      [{ type: 'spectate:error', error: 'spectate_full' }, 'spectate_full'],
      [{ type: 'spectate:ended', reason: 'closed' }, 'closed'],
      [{ type: 'spectate:ended', reason: 'player_left' }, 'player_left'],
    ];
    for (const [msg, status] of endings) {
      useGameStore.setState(INITIAL, true);
      const { watching, count } = setup();
      watching.handle(SNAPSHOT);
      watching.handle(msg);
      assert.deepEqual([get().gamePhase, get().watchStatus], ['watching', status]);
      assert.equal(count('close'), 1);
      assert.equal(count('cancelHold'), 2); // 快照一次、結束一次
      assert.equal(isWatchOver(status), true);
    }
  });

  it('打完後玩家離開：關閉連線，但最後一球的大字與結果照常播完', () => {
    const { watching, calls } = setup();
    watching.handle(SNAPSHOT);
    get().showResult({ outcome: 'strike' });
    calls.length = 0;
    watching.handle({ type: 'spectate:ended', reason: 'finished' });
    assert.deepEqual(calls, ['close']);
    assert.equal(get().gamePhase, 'playing');
    assert.equal(get().resultHold, true);

    watching.visibilityChanged(true, 0);
    watching.visibilityChanged(false, RESYNC_HIDDEN_MS * 10);
    assert.deepEqual(calls, ['close']); // 房間已經不在，不可再要快照，否則結果會被蓋掉
  });

  it('伺服器沒有回應時停止等待；再試一次可以重來', () => {
    const { watching, count } = setup();
    watching.request();
    mock.timers.tick(REPLY_TIMEOUT_MS - 1);
    assert.equal(get().watchStatus, 'entering');
    mock.timers.tick(1);
    assert.equal(get().watchStatus, 'no_response');
    assert.equal(count('close'), 1);
    watching.start();
    assert.equal(get().watchStatus, 'entering');
  });

  it('連線中斷：顯示重新連線，連上後再送一次；已經結束的畫面不變', () => {
    const { watching, count } = setup();
    watching.request();
    watching.handle(SNAPSHOT);
    watching.lost();
    assert.deepEqual([get().gamePhase, get().watchStatus], ['watching', 'reconnecting']);
    watching.request();
    assert.equal(count('room:spectate'), 2);
    watching.lost();
    mock.timers.tick(REPLY_TIMEOUT_MS); // 又斷線：交給自動重連，不算沒有回應
    assert.equal(get().watchStatus, 'reconnecting');

    watching.handle({ ...SNAPSHOT, state: 'game_over', winner: 'host' });
    watching.lost();
    assert.equal(get().gamePhase, 'game_over');
  });

  it('分頁離開畫面夠久才重新要快照，短暫切換不影響正在飛的球', () => {
    const { watching, count } = setup();
    watching.handle(SNAPSHOT);
    get().setConnectionStatus('open');
    watching.visibilityChanged(true, 1000);
    watching.visibilityChanged(false, 1000 + RESYNC_HIDDEN_MS - 1);
    assert.equal(count('room:spectate'), 0);
    watching.visibilityChanged(true, 0);
    watching.visibilityChanged(false, RESYNC_HIDDEN_MS);
    assert.equal(count('room:spectate'), 1);

    get().setConnectionStatus('offline'); // 還沒連上：連上時本來就會送
    watching.visibilityChanged(true, 0);
    watching.visibilityChanged(false, RESYNC_HIDDEN_MS);
    assert.equal(count('room:spectate'), 1);
  });
});

it('觀戰代碼由 ?watch= 讀取，區分大小寫', () => {
  assert.equal(readWatchId('?watch=aB_-9'), 'aB_-9');
  assert.equal(readWatchId('?watch=%20aB%20'), 'aB');
  for (const search of ['', '?room=ABC123', '?watch=', '?watch=%20']) assert.equal(readWatchId(search), null);
});

it('由局數推得投手的席位；換局時觀戰者仍然沒有角色', () => {
  assert.equal(getPitcherSeat('top'), 'host');
  assert.equal(getPitcherSeat('bottom'), 'guest');
  assert.equal(getNextRole('pitcher'), 'batter');
  assert.equal(getNextRole('batter'), 'pitcher');
  assert.equal(getNextRole(null), null);
});

it('每種狀態都有說明；只有進行中的狀態不算結束', () => {
  for (const status of ['entering', 'reconnecting', 'waiting', 'loading', 'playing']) {
    assert.equal(isWatchOver(status), false);
    assert.ok(getWatchText(status));
  }
  assert.equal(isWatchOver('unknown_code'), true); // 伺服器新增的代碼也要能離開
  assert.ok(getWatchText('unknown_code'));

  it('快照仍在比賽中時保留對話；回到等待、重新連線與結束時清掉', () => {
    const { watching, count } = setup();
    watching.handle(SNAPSHOT);
    watching.handle(SNAPSHOT); // 分頁回到前景的重新同步
    assert.equal(count('clearChat'), 0);
    watching.handle({ ...SNAPSHOT, state: 'waiting' }); // 對手換人
    assert.equal(count('clearChat'), 1);
    watching.handle(SNAPSHOT);
    watching.lost('');
    assert.equal(count('clearChat'), 2);
    watching.handle({ type: 'spectate:ended', reason: 'player_left' });
    assert.equal(count('clearChat'), 3);
  });
});
