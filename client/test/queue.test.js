// 排隊與每日上限在用戶端的部分：重試、文字、結果畫面、分頁標題與狀態清除。
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createConnection } from '../src/connection.js';
import { getClosedText, getClosingText, getQueueText, getReopenText, getSecondsLeft } from '../src/components/queueText.js';
import { getErrorText, getStoppedText } from '../src/components/errorText.js';
import { getRematchView } from '../src/components/rematchView.js';
import { getWatchText, isWatchOver } from '../src/components/watchText.js';
import { JOINED_TITLE, TURN_TITLE, createTitleNotice } from '../src/titleNotice.js';
import { useGameStore } from '../src/store/useGameStore.js';
import { createWatching } from '../src/watching.js';

const INITIAL = useGameStore.getState();
const get = () => useGameStore.getState();
beforeEach(() => useGameStore.setState(INITIAL, true));

describe('今天的名額已滿時不自動重試', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }));
  afterEach(() => mock.timers.reset());

  it('被拒絕後不重試，重新掛載也不會；使用者按「再試一次」才連', () => {
    const sockets = [];
    const connection = createConnection({
      createSocket: () => {
        const socket = { readyState: 0, send: () => {}, close: () => {} };
        sockets.push(socket);
        return socket;
      },
      onStatus: () => {}, onOpen: () => {}, onLost: () => {}, onMessage: () => {},
    });
    connection.connect();
    sockets[0].onclose({ reason: 'daily_limit' });
    mock.timers.tick(3_600_000);
    connection.connect();
    assert.equal(sockets.length, 1);
    connection.retryNow();
    assert.equal(sockets.length, 2);
    // 主動關閉後（例如從上一頁快取還原）可以重新連線
    sockets[1].onclose({ reason: 'daily_limit' });
    connection.close();
    connection.connect();
    assert.equal(sockets.length, 3);
  });
});

describe('排隊與每日上限的文字', () => {
  it('順位', () => {
    assert.equal(getQueueText(0), '下一個就是你');
    assert.equal(getQueueText(3), '前面還有 3 組');
  });

  it('倒數從收到時起算，不小於 0', () => {
    const queue = { offerSec: 30, receivedAt: 1000 };
    assert.equal(getSecondsLeft(queue, 1000), 30);
    assert.equal(getSecondsLeft(queue, 2100), 29);
    assert.equal(getSecondsLeft(queue, 60_000), 0);
  });

  it('重新開放的時間是下一個 00:00 UTC，以使用者的時區顯示', () => {
    const now = new Date('2027-01-01T12:00:00Z');
    assert.equal(getReopenText(now, 'Asia/Taipei'), '今天的名額已滿，早上 8:00 重新開放');
    assert.equal(getReopenText(now, 'America/Los_Angeles'), '今天的名額已滿，下午 4:00 重新開放');
    assert.equal(getReopenText(now, 'Europe/London'), '今天的名額已滿，凌晨 12:00 重新開放');
    assert.equal(getReopenText(now, 'Asia/Kolkata'), '今天的名額已滿，早上 5:30 重新開放');
    assert.equal(getReopenText(now, 'Pacific/Auckland'), '今天的名額已滿，下午 1:00 重新開放');
  });

  it('錯誤代碼都有說明', () => {
    assert.match(getErrorText('daily_limit'), /^今天的名額已滿，.+重新開放$/);
    for (const code of ['queue_expired', 'queue_lost']) assert.notEqual(getErrorText(code), getErrorText('???'), code);
    assert.equal(isWatchOver('daily_limit'), true);
    assert.equal(getWatchText('daily_limit'), getErrorText('daily_limit'));
  });
});

describe('結果畫面', () => {
  const base = { rematch: { you: true, opponent: true }, rematchPending: false, opponentLeft: false, rematchUnavailable: null, names: { host: null, guest: null }, seat: 'host', queue: null };

  it('排隊中顯示順位，不能再按', () => {
    assert.deepEqual(getRematchView({ ...base, queue: { ahead: 2 } }), { canRematch: false, message: '前面還有 2 組，輪到會自動開始' });
    assert.equal(getRematchView({ ...base, queue: { ahead: 0 } }).message, '下一個就是你們，輪到會自動開始');
  });

  it('今天的名額已滿', () => {
    const view = getRematchView({ ...base, rematchUnavailable: 'daily_limit' });
    assert.equal(view.canRematch, false);
    assert.match(view.message, /今天的名額已滿/);
  });

  it('對手離開後不再顯示順位', () => {
    assert.equal(getRematchView({ ...base, queue: { ahead: 2 }, opponentLeft: true }).message, '對手已離開');
  });
});

describe('分頁標題', () => {
  const setup = (hidden = true) => {
    const page = { title: 'Baseball 1v1', hidden };
    return { page, notice: createTitleNotice(page) };
  };

  it('輪到時分頁在背景，改成「輪到你了！」，回到前景恢復', () => {
    const { page, notice } = setup();
    notice.received('room:queue', 'lobby', { isTurn: true });
    assert.equal(page.title, TURN_TITLE);
    page.hidden = false;
    notice.visibilityChanged();
    assert.equal(page.title, 'Baseball 1v1');
  });

  it('只是順位改變時不改；前景時不改', () => {
    const behind = setup();
    behind.notice.received('room:queue', 'lobby');
    assert.equal(behind.page.title, 'Baseball 1v1');
    const front = setup(false);
    front.notice.received('room:queue', 'lobby', { isTurn: true });
    assert.equal(front.page.title, 'Baseball 1v1');
  });

  it('原本的「對手已加入！」不變', () => {
    const { page, notice } = setup();
    notice.received('game:ready', 'waiting');
    assert.equal(page.title, JOINED_TITLE);
  });
});

describe('排隊狀態的清除', () => {
  const queued = () => get().setQueue({ ahead: 1, receivedAt: 0 });

  it('新的一場與回到大廳（resetMatch）時清掉', () => {
    queued();
    get().resetMatch();
    assert.equal(get().queue, null);
  });

  it('大廳斷線時清掉並說明', () => {
    queued();
    get().setConnectionStatus('offline');
    assert.equal(get().queue, null);
    assert.equal(get().lobbyError, 'queue_lost');
  });

  it('沒有排隊時斷線不多話', () => {
    get().setConnectionStatus('offline');
    assert.equal(get().lobbyError, null);
  });
});

describe('觀戰中被每日上限關閉', () => {
  it('停下來並說明，不再重新連線', () => {
    let closed = 0;
    const watching = createWatching({ watchId: 'abc', getStore: get, send: () => {}, closeConnection: () => { closed += 1; }, cancelResultHold: () => {} });
    watching.start();
    watching.lost('daily_limit');
    assert.equal(get().watchStatus, 'daily_limit');
    assert.equal(closed, 1);
    assert.equal(watching.needsConnection(), false);
  });
});

describe('房間即將關閉', () => {
  it('預告帶著倒數，不小於 0', () => {
    const closing = { reason: 'waiting', sec: 60, receivedAt: 1000 };
    assert.equal(getClosingText(closing, 1000), '有人在排隊，60 秒後關閉這個房間');
    assert.equal(getClosingText({ ...closing, reason: 'idle', sec: 30 }, 2500), '比賽沒有進展，29 秒後結束');
    assert.equal(getClosingText(closing, 999_000), '有人在排隊，0 秒後關閉這個房間');
  });

  it('關閉後回首頁看得到原因', () => {
    for (const reason of ['waiting', 'idle']) {
      assert.equal(getErrorText(`closed_${reason}`), getClosedText(reason));
      assert.notEqual(getClosedText(reason), getErrorText('???'));
    }
  });

  it('新的一場與回到大廳時清掉預告', () => {
    get().setClosing({ reason: 'idle', sec: 30, receivedAt: 0 });
    get().resetMatch();
    assert.equal(get().closing, null);
  });
});

describe('停止重試時的說明', () => {
  it('不再說會自動重試', () => {
    for (const code of ['server_full', 'too_many_connections']) {
      assert.match(getStoppedText(code), /再試一次/);
      assert.match(getErrorText(code), /自動重試/);
      assert.doesNotMatch(getStoppedText(code), /自動重試/);
    }
    assert.doesNotMatch(getStoppedText('something_new'), /自動重試/);
  });
});
