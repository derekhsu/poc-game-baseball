// 揮棒操作的規則：放開左鍵時算揮棒、取消還是忽略，以及蓄力一律從按下起算。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TAP_MAX_MS, canCharge, getChargePower, resolveRelease } from '../src/batter/swingInput.js';
import { getFlightTime, NO_SWING_GRACE_MS } from '../src/scene/pitchPath.js';
import { PITCH_WINDUP_SEC } from '../src/scene/pitchTiming.js';

const START = 10000;
const pitch = { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 1, startedAt: START };
const RELEASE = START + PITCH_WINDUP_SEC * 1000;
const ARRIVAL = RELEASE + getFlightTime(pitch) * 1000;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

describe('蓄力', () => {
  it('球飛行中才按下：從按下起算', () => {
    near(getChargePower(RELEASE, RELEASE + 350), 0.5);
    assert.equal(getChargePower(RELEASE, RELEASE + 90), 0);
  });

  it('球還沒來就先按住：從按下起算，投球前後一樣', () => {
    for (const at of [START - 1, START, START + 350]) assert.equal(getChargePower(START - 5000, at), 1);
    near(getChargePower(START - 350, START), 0.5);
  });

  it('按住跨過沒揮的一球：下一球放開仍是揮棒，蓄力是滿的', () => {
    const next = { ...pitch, startedAt: ARRIVAL + 5000 };
    const nextArrival = next.startedAt + ARRIVAL - START;
    const result = resolveRelease(next, RELEASE, nextArrival);
    assert.equal(result.action, 'swing');
    near(result.timing, 1);
    assert.equal(result.power, 1);
  });
});

describe('放開左鍵', () => {
  it('球抵達的瞬間放開：揮棒，時機為 1', () => {
    const result = resolveRelease(pitch, ARRIVAL - 350, ARRIVAL);
    assert.equal(result.action, 'swing');
    near(result.timing, 1);
    near(result.power, 0.5);
  });

  it('快速點一下：時機取按下的時間，不蓄力', () => {
    const result = resolveRelease(pitch, ARRIVAL, ARRIVAL + 90);
    assert.equal(result.action, 'swing');
    near(result.timing, 1);
    assert.equal(result.power, 0);
  });

  it('輕點的門檻：不到取按下，到了就取放開並開始蓄力', () => {
    const tap = resolveRelease(pitch, ARRIVAL - 100, ARRIVAL - 100 + TAP_MAX_MS - 1);
    near(tap.timing, 1 - 100 / 250);
    assert.equal(tap.power, 0);
    const held = resolveRelease(pitch, ARRIVAL - 100, ARRIVAL - 100 + TAP_MAX_MS);
    near(held.timing, 1 + (TAP_MAX_MS - 100) / 250);
    near(held.power, (TAP_MAX_MS / 1000 - 0.1) / 0.5);
  });

  it('離手前按下、離手後放開的輕點：仍是揮棒，時機取按下（太早）', () => {
    assert.deepEqual(resolveRelease(pitch, RELEASE - 50, RELEASE + 30), { action: 'swing', timing: 0, power: 0 });
  });

  it('離手前就點完：仍是取消', () => {
    assert.deepEqual(resolveRelease(pitch, RELEASE - 90, RELEASE - 1), { action: 'cancel' });
  });

  it('時限前按下、時限後才放開的輕點：仍然忽略，留給自動判定', () => {
    const deadline = ARRIVAL + NO_SWING_GRACE_MS;
    assert.deepEqual(resolveRelease(pitch, deadline - 50, deadline + 1), { action: 'ignore' });
  });

  it('準備動作時按住，離手後放開：揮棒', () => {
    assert.equal(resolveRelease(pitch, START + 100, RELEASE + 1).action, 'swing');
    assert.equal(resolveRelease(pitch, START - 3000, ARRIVAL).action, 'swing');
  });

  it('球離手前放開：取消', () => {
    assert.deepEqual(resolveRelease(pitch, START + 100, RELEASE - 1), { action: 'cancel' });
    assert.deepEqual(resolveRelease(pitch, START - 500, START - 5), { action: 'cancel' });
  });

  it('沒有可以回應的球：取消', () => {
    assert.deepEqual(resolveRelease(null, START, ARRIVAL), { action: 'cancel' });
  });

  it('沒有按下的紀錄（已取消、已用掉，或按下時還不是打者）：忽略', () => {
    assert.deepEqual(resolveRelease(pitch, null, ARRIVAL), { action: 'ignore' });
  });

  it('自動判定的時限前放開仍算晚揮，時限到了才放開就忽略，留給自動判定', () => {
    const deadline = ARRIVAL + NO_SWING_GRACE_MS;
    const late = resolveRelease(pitch, START, deadline - 10);
    assert.equal(late.action, 'swing');
    assert.equal(late.timing, 2);
    assert.deepEqual(resolveRelease(pitch, START, deadline + 1), { action: 'ignore' });
  });

  it('時間算不出有限數字：忽略，不送出不合法的值', () => {
    assert.deepEqual(resolveRelease(pitch, START, NaN), { action: 'ignore' });
  });
});

describe('試揮', () => {
  const canPractice = true;

  it('還沒投球時放開：試揮', () => {
    assert.deepEqual(resolveRelease(null, START, START + 300, canPractice), { action: 'practice' });
  });

  it('投球後、球離手前放開：仍是取消', () => {
    assert.equal(resolveRelease(pitch, START - 100, START + 300, canPractice).action, 'cancel');
  });

  it('沒有有效的按下：忽略', () => {
    assert.equal(resolveRelease(null, null, START, canPractice).action, 'ignore');
  });

  it('不能試揮時（結果停留中、球在飛）：取消', () => {
    assert.equal(resolveRelease(null, START, START + 300, false).action, 'cancel');
  });
});

describe('按住時要不要維持蓄力', () => {
  const state = { gamePhase: 'playing', gameState: 'ball_in_flight', resultHold: false, activePlay: null, incomingPitch: pitch };

  it('等投手、球在飛、沒揮而自動判定後、大字停留中：都維持', () => {
    assert.equal(canCharge({ ...state, gameState: 'pitcher_turn' }, null), true);
    assert.equal(canCharge(state, null), true);
    assert.equal(canCharge({ ...state, resultHold: true }, null), true);
    assert.equal(canCharge({ ...state, gameState: 'pitcher_turn', resultHold: true }, pitch), true);
  });

  it('已揮棒、還沒有結果：框停在揮棒的位置，不蓄力', () => {
    assert.equal(canCharge(state, pitch), false);
  });

  it('球飛出去或不在比賽中：不蓄力', () => {
    assert.equal(canCharge({ ...state, resultHold: true, activePlay: {} }, pitch), false);
    assert.equal(canCharge({ ...state, gamePhase: 'game_over' }, null), false);
  });
});
