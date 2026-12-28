import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRematch, REPLY_TIMEOUT_MS } from '../src/rematch.js';
import { getRematchView } from '../src/components/rematchView.js';
import { useGameStore } from '../src/store/useGameStore.js';

const getStore = useGameStore.getState;
let sent;
let rematch;

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
  getStore().resetMatch();
  sent = [];
  rematch = createRematch({ getStore, send: (type) => sent.push(type) });
});
afterEach(() => mock.timers.reset());

const view = () => getRematchView(getStore());

describe('再來一局', () => {
  it('按下後只送一次，顯示等待對手', () => {
    assert.deepEqual(view(), { canRematch: true, message: '' });
    rematch.request();
    rematch.request();
    assert.deepEqual(sent, ['room:rematch']);
    assert.deepEqual(view(), { canRematch: false, message: '等待對手回應...' });
  });

  it('伺服器回覆後不會逾時', () => {
    rematch.request();
    rematch.reply({ you: true, opponent: false });
    mock.timers.tick(REPLY_TIMEOUT_MS);
    assert.equal(view().message, '等待對手回應...');
  });

  it('沒有回覆（舊版伺服器）就停止等待', () => {
    rematch.request();
    mock.timers.tick(REPLY_TIMEOUT_MS);
    assert.deepEqual(view(), { canRematch: false, message: '伺服器沒有回應，請回首頁' });
    rematch.reply({ you: true, opponent: false }); // 只是很慢
    assert.equal(view().message, '等待對手回應...');
  });

  it('對手先按：可以按，並顯示對手想再來一局', () => {
    rematch.reply({ you: false, opponent: true });
    assert.deepEqual(view(), { canRematch: true, message: '對手想再來一局' });
    rematch.request();
    rematch.reset(); // 兩人都按了，收到 game:ready
    mock.timers.tick(REPLY_TIMEOUT_MS);
    assert.equal(getStore().rematchUnavailable, null);
  });

  it('自己送出的同時收到對手的通知，仍要等到自己的回覆', () => {
    rematch.request();
    rematch.reply({ you: false, opponent: true });
    mock.timers.tick(REPLY_TIMEOUT_MS);
    assert.equal(getStore().rematchUnavailable, 'no_response');
  });

  it('對手離開：不能按，也不再等', () => {
    rematch.request();
    rematch.opponentLeft();
    mock.timers.tick(REPLY_TIMEOUT_MS);
    assert.deepEqual(view(), { canRematch: false, message: '對手已離開' });
    rematch.request();
    assert.equal(sent.length, 1);
  });

  it('自己的連線中斷：不能按，重新連上也不恢復', () => {
    rematch.request();
    rematch.lost();
    getStore().setConnectionStatus('open');
    mock.timers.tick(REPLY_TIMEOUT_MS);
    assert.deepEqual(view(), { canRematch: false, message: '與伺服器的連線已中斷' });
  });

  it('新的一場清掉上一場的狀態', () => {
    rematch.reply({ you: false, opponent: true });
    rematch.opponentLeft();
    getStore().resetMatch();
    assert.deepEqual(view(), { canRematch: true, message: '' });
  });
});
