// 打者站位的用戶端部分：按鍵移動、框的範圍、揮棒姿勢、平順移動與訊息順序。
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { STANCE_MAX, clampSwingTarget, getStanceShift } from '../src/scene/hitZone.js';
import { screenToTarget, targetToScreen } from '../src/scene/batterView.js';
import { BATTER_STANCE, STANCE_MOVE_SEC, SWING_CONTACT_POSE, getStanceX, getSwingPose } from '../src/scene/swingPose.js';
import { BATTER_BOXES, PLATE } from '../src/scene/homePlate.js';
import { getArrivalPoint } from '../src/scene/strikeZone.js';
import { REPEAT_DELAY_MS, REPEAT_MS, canMoveStance, createStanceMover, getStanceDirection } from '../src/batter/stanceMove.js';
import { createResultHold } from '../src/resultHold.js';

const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);
const STANCES = [-4, -3, -2, -1, 0, 1, 2, 3, 4];

describe('框的範圍與畫面', () => {
  it('站位每格 21.25 / 4 公分，正數靠近本壘（畫面右側）', () => {
    near(getStanceShift(4), 0.2125);
    near(getStanceShift(-4), -0.2125);
  });

  it('游標換算的落點跟著站位限制', () => {
    const size = { width: 1024, height: 600 };
    const right = targetToScreen(1.7, 0, size);
    near(screenToTarget(right, size).targetX, 0.3125 / 0.3, 1e-6);
    near(screenToTarget(right, size, 4).targetX, 1.7, 1e-6);
  });

  it('各站位整個範圍內，棒身都掃得到框中心，整個人移動的最大量不超過正中間', () => {
    for (const clip of ['hit', 'strike']) {
      const { pivot, head } = SWING_CONTACT_POSE[clip];
      const maxBody = {};
      for (const stance of STANCES) {
        maxBody[stance] = 0;
        for (let x = -2; x <= 2; x += 0.25) {
          for (let y = -2; y <= 2; y += 0.25) {
            const aim = clampSwingTarget({ targetX: x, targetY: y }, stance);
            const pose = getSwingPose(clip, aim, stance);
            const hx = pivot[0] + (head[0] - pivot[0]) * Math.cos(pose.lean) - (head[1] - pivot[1]) * Math.sin(pose.lean)
              + pose.hip + pose.body + getStanceShift(stance);
            const [tx] = getArrivalPoint(aim.targetX, aim.targetY);
            assert.ok(tx - hx < 0.1 && hx - tx < 0.2, `${clip} ${stance}: ${x},${y} 棒頭 ${hx} 目標 ${tx}`);
            maxBody[stance] = Math.max(maxBody[stance], pose.body);
          }
        }
      }
      // 容許 1 毫米：邊緣落在圓角內與外時，高低的上限差一點點
      for (const stance of STANCES) assert.ok(maxBody[stance] <= maxBody[0] + 0.001, `${clip}: ${JSON.stringify(maxBody)}`);
    }
  });

  it('站位最遠最近時身體中心仍在左打擊區內、不踩本壘板', () => {
    const box = BATTER_BOXES.find((b) => b.maxX < 0);
    for (const stance of [-STANCE_MAX, STANCE_MAX]) {
      const x = BATTER_STANCE.position[0] + getStanceShift(stance);
      assert.ok(x > box.minX && x < box.maxX && x < -PLATE.width / 2, `${x}`);
    }
  });

  it('移動由時間算出位置，走完停在終點', () => {
    const move = { from: 0, to: 0.2, startedAt: 1000 };
    assert.equal(getStanceX(move, 900), 0);
    near(getStanceX(move, 1000 + STANCE_MOVE_SEC * 500), 0.1);
    assert.equal(getStanceX(move, 1000 + STANCE_MOVE_SEC * 1000), 0.2);
    assert.equal(getStanceX(move, 99999), 0.2);
  });
});

describe('按鍵', () => {
  it('A／左鍵往左、D／右鍵往右，其他鍵與組合鍵不算', () => {
    assert.equal(getStanceDirection({ code: 'KeyA' }), -1);
    assert.equal(getStanceDirection({ code: 'ArrowLeft' }), -1);
    assert.equal(getStanceDirection({ code: 'KeyD' }), 1);
    assert.equal(getStanceDirection({ code: 'ArrowRight' }), 1);
    assert.equal(getStanceDirection({ code: 'KeyW' }), 0);
    for (const modifier of ['metaKey', 'ctrlKey', 'altKey']) assert.equal(getStanceDirection({ code: 'KeyA', [modifier]: true }), 0);
  });

  it('只有投手投出前可以移動', () => {
    const state = { gamePhase: 'playing', gameState: 'pitcher_turn', resultHold: false, activePlay: null };
    assert.equal(canMoveStance(state), true);
    for (const change of [{ gameState: 'ball_in_flight' }, { resultHold: true }, { activePlay: {} }, { gamePhase: 'game_over' }]) {
      assert.equal(canMoveStance({ ...state, ...change }), false);
    }
  });
});

describe('按住移動', () => {
  let stance;
  let allowed;
  let sent;
  let mover;
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    [stance, allowed, sent] = [0, true, []];
    mover = createStanceMover({
      getStance: () => stance,
      canMove: () => allowed,
      move: (next) => { stance = next; sent.push({ at: Date.now(), stance: next }); },
      now: () => Date.now(),
    });
  });
  afterEach(() => mock.timers.reset());
  const tick = (ms) => { for (let i = 0; i < ms; i += 10) mock.timers.tick(10); };

  it('按一下移一格', () => {
    mover.press('KeyD', 1);
    tick(100);
    mover.release('KeyD');
    tick(1000);
    assert.deepEqual(sent.map((s) => s.stance), [1]);
  });

  it('按住連續移動，到底之後不再送', () => {
    mover.press('KeyD', 1);
    tick(2000);
    assert.deepEqual(sent.map((s) => s.stance), [1, 2, 3, 4]);
    assert.ok(sent[1].at - sent[0].at >= REPEAT_DELAY_MS);
  });

  it('連點比間隔快、手已放開：每一下仍各移一格，晚一點補上', () => {
    for (let i = 0; i < 4; i += 1) {
      mover.press('KeyD', 1);
      tick(20);
      mover.release('KeyD');
      tick(20);
    }
    tick(1000);
    assert.deepEqual(sent.map((s) => s.stance), [1, 2, 3, 4]);
    for (let i = 1; i < sent.length; i += 1) assert.ok(sent[i].at - sent[i - 1].at >= REPEAT_MS, `${i}`);
  });

  it('還沒補上的移動，在投手投出後丟掉', () => {
    for (let i = 0; i < 3; i += 1) {
      mover.press('KeyD', 1);
      mover.release('KeyD');
    }
    allowed = false;
    tick(500);
    allowed = true;
    tick(1000);
    assert.deepEqual(sent.map((s) => s.stance), [1]);
  });

  it('連打也不超過每秒的間隔', () => {
    for (let i = 0; i < 100; i += 1) {
      mover.press('KeyD', 1);
      mover.release('KeyD');
      mover.press('KeyA', -1);
      mover.release('KeyA');
      tick(10);
    }
    for (let i = 1; i < sent.length; i += 1) assert.ok(sent[i].at - sent[i - 1].at >= REPEAT_MS, `${i}`);
  });

  it('不能移動時不動；仍按著的話，能移動了就繼續', () => {
    allowed = false;
    mover.press('KeyA', -1);
    tick(1000);
    assert.deepEqual(sent, []);
    allowed = true;
    tick(200);
    assert.equal(sent[0].stance, -1);
  });

  it('停止後不再移動', () => {
    mover.press('KeyD', 1);
    mover.stop();
    tick(2000);
    assert.equal(sent.length, 1);
  });

  it('同時按兩邊，以後按的為準，放開後回到先按的', () => {
    mover.press('KeyD', 1);
    tick(300);
    const before = stance;
    mover.press('KeyA', -1);
    tick(100);
    assert.ok(stance < before);
    mover.release('KeyA');
    const turned = stance;
    tick(200);
    assert.ok(stance > turned);
  });
});

describe('訊息順序', () => {
  it('換局還在排隊時，新打者的移動跟著排在後面', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const handled = [];
    const hold = createResultHold({ handle: (msg) => handled.push(msg.type), onEnd: () => {} });
    hold.begin(1000);
    hold.receive({ type: 'inning:switch' });
    hold.receive({ type: 'batter:moved', stance: 2 });
    mock.timers.tick(1000);
    assert.deepEqual(handled, ['inning:switch', 'batter:moved']);
    mock.timers.reset();
  });
});
