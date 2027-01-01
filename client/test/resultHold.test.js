// client/test/resultHold.test.js
// 結果停留：訊息的處理順序、計時器的取消，用模擬計時器測試。
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { RESULT_HOLD_MS, createResultHold, getHoldTimes } from '../src/resultHold.js';

const RESULT = { type: 'hit:result', outcome: 'strike', label: 'STRIKE!', swung: true };
const COUNT = { type: 'count:update', outs: 3 };
const SWITCH = { type: 'inning:switch', half: 'bottom' };
const OVER = { type: 'game:over', winner: 'host' };
const PITCH = { type: 'pitch:incoming', pitchType: 'fastball' };

// 模擬 socket.js：收到結果就開始停留，並記下每件事發生的順序
function setup(holdMs = RESULT_HOLD_MS) {
  const events = [];
  const hold = createResultHold({
    handle: (msg) => {
      events.push(msg.type);
      if (msg.type === 'hit:result') hold.begin(holdMs);
    },
    onEnd: () => events.push('end'),
  });
  const receive = (...messages) => messages.forEach(hold.receive);
  return { hold, events, receive };
}

describe('結果停留', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('聊天訊息不排隊，前面已經有訊息在等也立刻處理', () => {
    const { events, receive } = setup();
    receive(RESULT, SWITCH, { type: 'chat:message' }, { type: 'chat:rejected' });
    assert.deepEqual(events, ['hit:result', 'chat:message', 'chat:rejected']);
  });

  it('沒有停留時，所有訊息立刻處理', () => {
    const { events, receive } = setup();
    receive(PITCH, SWITCH, OVER, COUNT);
    assert.deepEqual(events, ['pitch:incoming', 'inning:switch', 'game:over', 'count:update']);
  });

  it('第三個出局：計數立刻更新，大字停留 1.5 秒、清掉之後才換局', () => {
    const { events, receive } = setup();
    receive(RESULT, COUNT, SWITCH);
    assert.deepEqual(events, ['hit:result', 'count:update']);

    mock.timers.tick(1499);
    assert.deepEqual(events, ['hit:result', 'count:update']);

    mock.timers.tick(1);
    assert.deepEqual(events, ['hit:result', 'count:update', 'end', 'inning:switch']);
  });

  it('排隊的訊息依收到的順序處理，結束後新的訊息立刻處理', () => {
    const { events, receive } = setup();
    receive(RESULT, COUNT, SWITCH, PITCH);
    mock.timers.tick(RESULT_HOLD_MS);
    receive(OVER);
    assert.deepEqual(events, ['hit:result', 'count:update', 'end', 'inning:switch', 'pitch:incoming', 'game:over']);
  });

  it('已經有訊息在排隊時，後面的訊息不會插隊', () => {
    const { events, receive } = setup();
    receive(RESULT, COUNT, PITCH, RESULT, COUNT, SWITCH);
    assert.deepEqual(events, ['hit:result', 'count:update']);

    // 隊伍裡又有一個結果：重新停留一次，後面的繼續等
    mock.timers.tick(RESULT_HOLD_MS);
    assert.deepEqual(events.slice(2), ['end', 'pitch:incoming', 'hit:result', 'count:update']);
    mock.timers.tick(RESULT_HOLD_MS);
    assert.deepEqual(events.slice(6), ['end', 'inning:switch']);
  });

  it('停留時間由呼叫端決定，之後可以改用球的飛行時間', () => {
    const { events, receive } = setup(4200);
    receive(RESULT, SWITCH);
    mock.timers.tick(4199);
    assert.deepEqual(events, ['hit:result']);
    mock.timers.tick(1);
    assert.deepEqual(events, ['hit:result', 'end', 'inning:switch']);
  });

  it('取消後不再觸發計時器，隊伍也清空', () => {
    const { hold, events, receive } = setup();
    receive(RESULT, COUNT, SWITCH);
    hold.cancel();
    mock.timers.tick(10000);
    assert.deepEqual(events, ['hit:result', 'count:update']);
  });

  it('斷線與新的一場不等停留：立刻處理，由處理的一方取消', () => {
    for (const type of ['opponent:disconnected', 'game:ready', 'room:error']) {
      const { hold, events, receive } = setup();
      receive(RESULT, COUNT, SWITCH, { type });
      assert.deepEqual(events, ['hit:result', 'count:update', type]);
      hold.cancel();
    }
  });

  it('取消後可以馬上開始新的停留，上一場的計時器不會提早結束它', () => {
    const { hold, events, receive } = setup();
    receive(RESULT);
    mock.timers.tick(1000);
    hold.cancel();
    receive(RESULT, SWITCH);
    mock.timers.tick(1499);
    assert.deepEqual(events, ['hit:result', 'hit:result']);
    mock.timers.tick(1);
    assert.deepEqual(events, ['hit:result', 'hit:result', 'end', 'inning:switch']);
  });

  it('處理隊伍途中被取消時，剩下的訊息不再處理', () => {
    const events = [];
    const hold = createResultHold({
      handle: (msg) => {
        events.push(msg.type);
        if (msg.type === 'hit:result') hold.begin(RESULT_HOLD_MS);
        if (msg.type === 'inning:switch') hold.cancel();
      },
      onEnd: () => {},
    });
    [RESULT, SWITCH, PITCH].forEach(hold.receive);
    mock.timers.tick(RESULT_HOLD_MS);
    assert.deepEqual(events, ['hit:result', 'inning:switch']);
  });
});

describe('停留時間', () => {
  const getTimes = (outcome, play) => getHoldTimes({ outcome, label: '', swung: true, play });

  it('球沒有飛出去：大字立刻出現，停留 1.5 秒', () => {
    assert.deepEqual(getTimes('strike', undefined), { holdMs: 1500, revealMs: null });
    assert.deepEqual(getTimes('foul', undefined), { holdMs: 1500, revealMs: null });
  });

  it('球飛出去：0.05 秒後開始飛，結果確定才出大字，再停 1 秒', () => {
    const { holdMs, revealMs } = getTimes('home_run', { sec: 2.4 });
    assert.ok(Math.abs(revealMs - 2450) < 1e-6);
    assert.ok(Math.abs(holdMs - 3450) < 1e-6);
  });

  it('很快落地的球：大字比切換鏡頭晚 0.1 秒才出現，之後仍停 1 秒', () => {
    const { holdMs, revealMs } = getTimes('foul', { sec: 0.04 });
    assert.ok(Math.abs(revealMs - 450) < 1e-6);
    assert.ok(Math.abs(holdMs - 1450) < 1e-6);
  });

  it('界外最多播 1.2 秒，其他結果不截短', () => {
    assert.ok(Math.abs(getTimes('foul', { sec: 2.1 }).revealMs - 1250) < 1e-6);
    assert.ok(Math.abs(getTimes('foul', { sec: 0.5 }).revealMs - 550) < 1e-6);
    assert.ok(Math.abs(getTimes('fly_out', { sec: 2.1 }).revealMs - 2150) < 1e-6);
  });
});

describe('球飛出去時的停留', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  function setupPlay() {
    const events = [];
    const hold = createResultHold({
      handle: (msg) => {
        events.push(msg.type);
        if (msg.type === 'hit:result') hold.begin(3000, msg.isPlain ? null : 2000);
      },
      onReveal: () => events.push('reveal'),
      onEnd: () => events.push('end'),
    });
    return { hold, events, receive: (...messages) => messages.forEach(hold.receive) };
  }

  it('計數也要排隊；結果確定才出大字，停留結束才更新計數與換局', () => {
    const { events, receive } = setupPlay();
    receive(RESULT, COUNT, SWITCH);
    mock.timers.tick(1999);
    assert.deepEqual(events, ['hit:result']);
    mock.timers.tick(1);
    assert.deepEqual(events, ['hit:result', 'reveal']);
    mock.timers.tick(999);
    assert.deepEqual(events, ['hit:result', 'reveal']);
    mock.timers.tick(1);
    assert.deepEqual(events, ['hit:result', 'reveal', 'end', 'count:update', 'inning:switch']);
  });

  it('計數在大字出現後才收到，一樣等到停留結束', () => {
    const { events, receive } = setupPlay();
    receive(RESULT);
    mock.timers.tick(2500);
    receive(COUNT, OVER);
    assert.deepEqual(events, ['hit:result', 'reveal']);
    mock.timers.tick(500);
    assert.deepEqual(events, ['hit:result', 'reveal', 'end', 'count:update', 'game:over']);
  });

  it('大字出現前或出現後取消，兩個計時器都不再觸發', () => {
    for (const [elapsed, expected] of [[1000, ['hit:result']], [2500, ['hit:result', 'reveal']]]) {
      const { hold, events, receive } = setupPlay();
      receive(RESULT, COUNT, SWITCH);
      mock.timers.tick(elapsed);
      hold.cancel();
      mock.timers.tick(10000);
      assert.deepEqual(events, expected);
    }
  });

  it('取消後馬上開始新的停留，不受上一場的計時器影響', () => {
    const { hold, events, receive } = setupPlay();
    receive(RESULT);
    mock.timers.tick(1900);
    hold.cancel();
    receive(RESULT, COUNT);
    mock.timers.tick(1999);
    assert.deepEqual(events, ['hit:result', 'hit:result']);
    mock.timers.tick(1001);
    assert.deepEqual(events, ['hit:result', 'hit:result', 'reveal', 'end', 'count:update']);
  });

  it('下一球是揮空時，計數恢復立刻更新', () => {
    const { events, receive } = setupPlay();
    receive(RESULT, COUNT);
    mock.timers.tick(3000);
    events.length = 0;
    receive({ ...RESULT, isPlain: true }, COUNT, SWITCH);
    assert.deepEqual(events, ['hit:result', 'count:update']);
  });

  it('慢了一拍的一端：下一球與它的結果排在後面，依序播完', () => {
    const { events, receive } = setupPlay();
    receive(RESULT, COUNT, PITCH, RESULT, COUNT);
    mock.timers.tick(3000);
    assert.deepEqual(events, ['hit:result', 'reveal', 'end', 'count:update', 'pitch:incoming', 'hit:result']);
    mock.timers.tick(3000);
    assert.deepEqual(events.slice(6), ['reveal', 'end', 'count:update']);
  });
});
