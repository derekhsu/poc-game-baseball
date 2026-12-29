// server/test/gameEngine.test.js
// gameEngine.js 的測試。計數規則是 Phase 1 固定下來的現有行為；揮棒判定依投球與擊球規格，
// 球打進場內之後的落點與守備在 battedBall.test.js；
// 比分以席位（host / guest）為鍵、determineWinner 則是 spec 3.3 定義的行為。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { initialCount, isValidPitch, resolveAtBat, limitSwing, SWING_REACH, applyResult, determineWinner, PITCH_TYPES } = require('../gameEngine');

const STRIKE = { outcome: 'strike', label: 'STRIKE!' };
const BALL = { outcome: 'ball', label: 'BALL' };
const HIT = { outcome: 'hit', label: 'HIT!' };
const FOUL = { outcome: 'foul', label: 'FOUL' };

// 球飛出去時會多帶 play（擊球軌跡），內容在 battedBall.test.js 檢查，這裡只比對結果
function assertInPlay(result, { outcome, label }, message) {
  assert.equal(result.outcome, outcome, message);
  assert.equal(result.label, label, message);
  assert.ok(result.play, `要有 play ${message ?? ''}`);
}

// 球心在框內就會進入擊球模型。門檻內也可能出局，所以只看球有沒有飛出去
const isInPlay = (result) => result.play !== undefined;

// 建立投球資料；未指定的欄位為好球帶中央的直球
function pitchAt(targetX = 0, targetY = 0) {
  return { type: 'fastball', targetX, targetY };
}

// 建立揮棒資料；未指定的欄位為時機完美、瞄準好球帶中央、未蓄力
function swingAt({ timing = 1, directionX = 0, directionY = 0, power = 0 } = {}) {
  return { timing, directionX, directionY, power };
}

// 建立計數；未指定的欄位為 0
function countOf({ strikes = 0, balls = 0, outs = 0, host = 0, guest = 0 } = {}) {
  return { strikes, balls, outs, score: { host, guest } };
}

// 深度凍結計數。gameEngine.js 不是 strict mode，寫入凍結物件不會丟出例外、只會靜默失敗，
// 所以凍結本身測不出「有沒有寫入」；不可變性另外以輸入快照與回傳結果比對來確認。
function frozenCountOf(fields) {
  const count = countOf(fields);
  Object.freeze(count.score);
  return Object.freeze(count);
}

describe('initialCount', () => {
  it('回傳全部歸零的計數與比分', () => {
    assert.deepEqual(initialCount(), {
      strikes: 0,
      balls: 0,
      outs: 0,
      score: { host: 0, guest: 0 },
    });
  });

  it('每次呼叫回傳新的物件', () => {
    const first = initialCount();
    const second = initialCount();

    assert.notEqual(first, second);
    assert.notEqual(first.score, second.score);
  });

  it('修改回傳值不影響下一次呼叫的結果', () => {
    const first = initialCount();
    first.strikes = 2;
    first.balls = 3;
    first.outs = 1;
    first.score.host = 5;
    first.score.guest = 7;

    assert.deepEqual(initialCount(), {
      strikes: 0,
      balls: 0,
      outs: 0,
      score: { host: 0, guest: 0 },
    });
  });
});

describe('resolveAtBat', () => {
  describe('未揮棒（swing 為 null）', () => {
    it('好球帶中央為好球', () => {
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), null), STRIKE);
    });

    it('targetX 在邊界 1 與 -1 上為好球', () => {
      assert.deepEqual(resolveAtBat(pitchAt(1, 0), null), STRIKE);
      assert.deepEqual(resolveAtBat(pitchAt(-1, 0), null), STRIKE);
    });

    it('targetY 在邊界 1 與 -1 上為好球', () => {
      assert.deepEqual(resolveAtBat(pitchAt(0, 1), null), STRIKE);
      assert.deepEqual(resolveAtBat(pitchAt(0, -1), null), STRIKE);
    });

    it('targetX 為 1.01 時為壞球', () => {
      assert.deepEqual(resolveAtBat(pitchAt(1.01, 0), null), BALL);
    });

    it('targetY 為 -1.01 時為壞球', () => {
      assert.deepEqual(resolveAtBat(pitchAt(0, -1.01), null), BALL);
    });
  });

  describe('揮棒', () => {
    it('時機完美且方向等於落點為安打', () => {
      const swing = swingAt({ timing: 1, directionX: 0.5 });

      assertInPlay(resolveAtBat(pitchAt(0.5, 0), swing), HIT);
    });

    it('時機完美但方向偏差 0.6 為擦棒界外，球不飛出去', () => {
      const swing = swingAt({ timing: 1, directionX: 0.6 });

      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swing), FOUL);
    });

    it('timing 1.4 且方向正確為飛出去的界外', () => {
      const swing = swingAt({ timing: 1.4, directionX: 0 });

      assertInPlay(resolveAtBat(pitchAt(0, 0), swing), FOUL);
    });

    it('timing 1.6（太晚）為好球', () => {
      const swing = swingAt({ timing: 1.6, directionX: 0 });

      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swing), STRIKE);
    });

    it('timing 0.4（太早）為好球', () => {
      const swing = swingAt({ timing: 0.4, directionX: 0 });

      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swing), STRIKE);
    });

    it('對好球帶外的球（targetX 1.5）以 timing 1.6 揮棒為好球', () => {
      const swing = swingAt({ timing: 1.6, directionX: 1.5 });

      assert.deepEqual(resolveAtBat(pitchAt(1.5, 0), swing), STRIKE);
    });
  });

  // 門檻值本身有浮點誤差，改用門檻兩側的值
  describe('揮棒判定門檻', () => {
    it('方向偏差 0.49 為安打，0.51 為界外', () => {
      assertInPlay(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 1, directionX: 0.49 })), HIT);
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 1, directionX: 0.51 })), FOUL);
    });

    it('方向偏差以絕對值計算，-0.49 為安打，-0.51 為界外', () => {
      assertInPlay(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 1, directionX: -0.49 })), HIT);
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 1, directionX: -0.51 })), FOUL);
    });

    it('timing 1.29 為安打，1.31 為界外', () => {
      assertInPlay(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 1.29, directionX: 0 })), HIT);
      assertInPlay(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 1.31, directionX: 0 })), FOUL);
    });

    it('timing 0.71 為安打，0.69 為界外', () => {
      assertInPlay(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 0.71, directionX: 0 })), HIT);
      assertInPlay(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 0.69, directionX: 0 })), FOUL);
    });

    it('timing 1.49 為界外，1.51 為好球', () => {
      assertInPlay(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 1.49, directionX: 0 })), FOUL);
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swingAt({ timing: 1.51, directionX: 0 })), STRIKE);
    });

    it('左右偏差 0.74 為界外，0.76 為揮空', () => {
      for (const sign of [1, -1]) {
        assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ directionX: sign * 0.74 })), FOUL);
        assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ directionX: sign * 0.76 })), STRIKE);
      }
    });

    it('高低偏差 0.34 打進場內、0.36 為擦棒界外、0.55 為擦棒界外、0.57 為揮空', () => {
      for (const sign of [1, -1]) {
        assert.ok(isInPlay(resolveAtBat(pitchAt(), swingAt({ directionY: sign * 0.34 }))));
        assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ directionY: sign * 0.36 })), FOUL);
        assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ directionY: sign * 0.55 })), FOUL);
        assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ directionY: sign * 0.57 })), STRIKE);
      }
    });

    it('高低以這一球的 targetY 為基準', () => {
      assertInPlay(resolveAtBat(pitchAt(0, -1), swingAt({ directionY: -1 })), HIT);
      assert.deepEqual(resolveAtBat(pitchAt(0, -1), swingAt({ directionY: 0 })), STRIKE);
    });

    it('時機與左右都在界外範圍、高低太遠時為揮空', () => {
      const swing = swingAt({ timing: 1.4, directionX: 0.6, directionY: 0.6 });

      assert.deepEqual(resolveAtBat(pitchAt(), swing), STRIKE);
    });

    it('時機在界外範圍：球心在框內會飛出去，在框外只是擦棒', () => {
      for (const timing of [0.6, 1.4]) {
        assertInPlay(resolveAtBat(pitchAt(), swingAt({ timing })), FOUL);
        assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ timing, directionX: 0.6 })), FOUL);
      }
    });
  });

  // 完整的落點判定在 battedBall.test.js；這裡固定揮棒誤差換算成擊球的方向，正負號寫反會測不過
  describe('打進場內的結果', () => {
    it('揮早往左外野（-x），揮晚往右外野（+x）', () => {
      assert.ok(resolveAtBat(pitchAt(), swingAt({ timing: 0.9 })).play.direction < 0);
      assert.ok(resolveAtBat(pitchAt(), swingAt({ timing: 1.1 })).play.direction > 0);
    });

    it('框瞄得比球低是高飛，瞄得比球高是滾地', () => {
      const high = resolveAtBat(pitchAt(0, 0.5), swingAt({ directionY: 0.2 }));
      const low = resolveAtBat(pitchAt(0, 0.5), swingAt({ directionY: 0.8 }));

      assert.ok(high.play.angle > 40, `仰角 ${high.play.angle}`);
      assert.ok(low.play.angle < 0, `仰角 ${low.play.angle}`);
      assert.equal(low.outcome, 'ground_out');
    });

    it('誤差以縮小後的框換算：同一個高低偏差，蓄滿時仰角更大', () => {
      const angleAt = (power) => resolveAtBat(pitchAt(0, 0.1), swingAt({ power })).play.angle;

      assert.ok(Math.abs(angleAt(0) - (21 + (32 * 0.1) / 0.35)) < 1e-9);
      assert.ok(Math.abs(angleAt(1) - (21 + (32 * 0.1) / 0.21)) < 1e-9);
    });

    it('擊球高度是這一球落點的高度', () => {
      for (const [targetY, height] of [[-1.6, 0.29], [-1, 0.5], [0, 0.85], [1, 1.2]]) {
        const { play } = resolveAtBat(pitchAt(0, targetY), swingAt({ directionY: targetY }));
        assert.ok(Math.abs(play.height - height) < 1e-9, `${targetY}：${play.height}`);
      }
    });

    it('每種結果的 outcome 與 label', () => {
      for (const [swing, outcome, label] of [
        [{}, 'hit', 'HIT!'],
        [{ power: 1 }, 'home_run', 'HOME RUN!'],
        [{ directionY: 0.3 }, 'ground_out', 'GROUND OUT'],
        [{ directionY: -0.05, timing: 0.9 }, 'fly_out', 'FLY OUT'],
        [{ timing: 1.4 }, 'foul', 'FOUL'],
      ]) {
        assertInPlay(resolveAtBat(pitchAt(), swingAt(swing)), { outcome, label }, JSON.stringify(swing));
      }
    });

    it('沒揮棒、揮空與擦棒界外都沒有 play', () => {
      for (const swing of [null, swingAt({ timing: 1.6 }), swingAt({ directionX: 0.6 })]) {
        assert.equal('play' in resolveAtBat(pitchAt(), swing), false);
      }
    });
  });

  describe('蓄力縮小判定範圍', () => {
    // [蓄力, 打擊框左右, 打擊框高低, 界外左右, 界外高低]，依規格第 5 節
    const cases = [
      [0, 0.5, 0.35, 0.75, 0.56],
      [0.5, 0.45, 0.315, 0.7, 0.525],
      [1, 0.3, 0.21, 0.55, 0.42],
    ];

    for (const [power, hitX, hitY, foulX, foulY] of cases) {
      it(`蓄力 ${power}：打進場內與擦棒界外門檻的兩側`, () => {
        const at = (fields) => resolveAtBat(pitchAt(), swingAt({ power, ...fields }));

        assert.ok(isInPlay(at({ directionX: hitX - 0.01 })));
        assert.deepEqual(at({ directionX: hitX + 0.01 }), FOUL);
        assert.deepEqual(at({ directionX: foulX - 0.01 }), FOUL);
        assert.deepEqual(at({ directionX: foulX + 0.01 }), STRIKE);
        assert.ok(isInPlay(at({ directionY: hitY - 0.01 })));
        assert.deepEqual(at({ directionY: hitY + 0.01 }), FOUL);
        assert.deepEqual(at({ directionY: foulY - 0.01 }), FOUL);
        assert.deepEqual(at({ directionY: foulY + 0.01 }), STRIKE);
      });
    }

    it('同一個左右偏差，輕點打進場內、蓄滿為擦棒界外', () => {
      assertInPlay(resolveAtBat(pitchAt(), swingAt({ directionX: 0.4, power: 0 })), HIT);
      assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ directionX: 0.4, power: 1 })), FOUL);
    });

    it('蓄力不影響時機門檻', () => {
      const fair = resolveAtBat(pitchAt(), swingAt({ timing: 1.29, power: 1 }));
      assert.ok(isInPlay(fair) && fair.outcome !== 'foul');
      assertInPlay(resolveAtBat(pitchAt(), swingAt({ timing: 1.31, power: 1 })), FOUL);
      assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ timing: 1.51, power: 1 })), STRIKE);
    });

    it('用戶端畫的打擊框與伺服器的門檻相同', async () => {
      const file = path.join(__dirname, '../../client/src/scene/hitZone.js');
      const { getSwingZone } = await import(pathToFileURL(file));

      for (const power of [0, 0.5, 1]) {
        const { hitX, hitY, foulX, foulY } = getSwingZone(power);
        const at = (fields) => {
          const { outcome, play } = resolveAtBat(pitchAt(), swingAt({ power, ...fields }));
          return play ? 'in_play' : outcome;
        };
        for (const [axis, hit, foul] of [['directionX', hitX, foulX], ['directionY', hitY, foulY]]) {
          assert.equal(at({ [axis]: hit - 1e-6 }), 'in_play', `${axis} 蓄力 ${power}`);
          assert.equal(at({ [axis]: hit + 1e-6 }), 'foul', `${axis} 蓄力 ${power}`);
          assert.equal(at({ [axis]: foul - 1e-6 }), 'foul', `${axis} 蓄力 ${power}`);
          assert.equal(at({ [axis]: foul + 1e-6 }), 'strike', `${axis} 蓄力 ${power}`);
        }
      }
    });
  });

  describe('不合法的揮棒資料一律為揮空', () => {
    for (const field of ['timing', 'directionX', 'directionY', 'power']) {
      for (const value of [undefined, null, NaN, Infinity, '0', {}]) {
        it(`${field} 為 ${String(value)}（${typeof value}）`, () => {
          // 球在好球帶外：若被當成沒揮棒，結果會是壞球
          const swing = { ...swingAt({ directionX: 1.5 }), [field]: value };

          assert.deepEqual(resolveAtBat(pitchAt(1.5, 0), swing), STRIKE);
        });
      }
    }

    it('power 為 -0.1 或 1.1', () => {
      assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ power: -0.1 })), STRIKE);
      assert.deepEqual(resolveAtBat(pitchAt(), swingAt({ power: 1.1 })), STRIKE);
    });
  });
});

describe('applyResult', () => {
  describe('壞球', () => {
    it('balls 由 0 變為 1，event 為 null', () => {
      const result = applyResult(countOf(), 'ball', 'guest');

      assert.deepEqual(result, { count: countOf({ balls: 1 }), event: null });
    });

    it('balls 由 2 變為 3，event 為 null', () => {
      const result = applyResult(countOf({ balls: 2, strikes: 1 }), 'ball', 'guest');

      assert.deepEqual(result, { count: countOf({ balls: 3, strikes: 1 }), event: null });
    });

    it('第四個壞球為 walk，打擊方加 1 分，balls 與 strikes 歸零，outs 不變', () => {
      const before = countOf({ balls: 3, strikes: 2, outs: 1, host: 4, guest: 2 });

      assert.deepEqual(applyResult(before, 'ball', 'guest'), {
        count: countOf({ balls: 0, strikes: 0, outs: 1, host: 4, guest: 3 }),
        event: 'walk',
      });
      assert.deepEqual(applyResult(before, 'ball', 'host'), {
        count: countOf({ balls: 0, strikes: 0, outs: 1, host: 5, guest: 2 }),
        event: 'walk',
      });
      assert.deepEqual(before, countOf({ balls: 3, strikes: 2, outs: 1, host: 4, guest: 2 }), '不修改傳入的 count');
    });
  });

  describe('好球', () => {
    it('strikes 由 0 變為 1，event 為 null', () => {
      const result = applyResult(countOf(), 'strike', 'guest');

      assert.deepEqual(result, { count: countOf({ strikes: 1 }), event: null });
    });

    it('第三個好球為 out，strikes 與 balls 歸零，outs 加 1', () => {
      const before = countOf({ strikes: 2, balls: 3, outs: 0, guest: 1 });

      const result = applyResult(before, 'strike', 'guest');

      assert.deepEqual(result, {
        count: countOf({ strikes: 0, balls: 0, outs: 1, guest: 1 }),
        event: 'out',
      });
    });

    it('outs 為 1 時的第三個好球為 out，outs 為 2', () => {
      const result = applyResult(countOf({ strikes: 2, outs: 1 }), 'strike', 'guest');

      assert.deepEqual(result, { count: countOf({ outs: 2 }), event: 'out' });
    });

    it('outs 為 2 時的第三個好球為 inning_over，outs 為 3', () => {
      const before = countOf({ strikes: 2, balls: 1, outs: 2, guest: 1 });

      const result = applyResult(before, 'strike', 'guest');

      assert.deepEqual(result, {
        count: countOf({ strikes: 0, balls: 0, outs: 3, guest: 1 }),
        event: 'inning_over',
      });
    });
  });

  describe('安打', () => {
    it("battingSeat 為 'guest'：只有 score.guest 加 1，球數歸零，outs 不變，event 為 hit", () => {
      const before = countOf({ strikes: 2, balls: 3, outs: 2, host: 4, guest: 1 });

      const result = applyResult(before, 'hit', 'guest');

      assert.deepEqual(result, {
        count: countOf({ strikes: 0, balls: 0, outs: 2, host: 4, guest: 2 }),
        event: 'hit',
      });
    });

    it("battingSeat 為 'host'：只有 score.host 加 1，球數歸零，outs 不變，event 為 hit", () => {
      const before = countOf({ strikes: 2, balls: 3, outs: 2, host: 4, guest: 1 });

      const result = applyResult(before, 'hit', 'host');

      assert.deepEqual(result, {
        count: countOf({ strikes: 0, balls: 0, outs: 2, host: 5, guest: 1 }),
        event: 'hit',
      });
    });

    it('score 只有 host 與 guest 兩個鍵，不會多出以角色為名的鍵', () => {
      const { count } = applyResult(countOf(), 'hit', 'host');

      assert.deepEqual(Object.keys(count.score).sort(), ['guest', 'host']);
    });
  });

  describe('全壘打', () => {
    it('打擊方加 2 分，球數歸零，outs 不變，event 為 home_run', () => {
      const before = countOf({ strikes: 2, balls: 3, outs: 2, host: 4, guest: 1 });

      assert.deepEqual(applyResult(before, 'home_run', 'guest'), {
        count: countOf({ outs: 2, host: 4, guest: 3 }),
        event: 'home_run',
      });
      assert.deepEqual(applyResult(before, 'home_run', 'host'), {
        count: countOf({ outs: 2, host: 6, guest: 1 }),
        event: 'home_run',
      });
    });
  });

  for (const [name, outcome] of [['接殺', 'fly_out'], ['滾地出局', 'ground_out']]) {
    describe(name, () => {
      for (const [outs, event] of [[0, 'out'], [1, 'out'], [2, 'inning_over']]) {
        it(`outs 為 ${outs} 時加 1，球數歸零、比分不變，event 為 ${event}`, () => {
          const before = countOf({ strikes: 1, balls: 3, outs, host: 4, guest: 1 });

          assert.deepEqual(applyResult(before, outcome, 'guest'), {
            count: countOf({ outs: outs + 1, host: 4, guest: 1 }),
            event,
          });
        });
      }
    });
  }

  describe('界外', () => {
    it('strikes 為 0 時加 1，event 為 null', () => {
      const result = applyResult(countOf({ balls: 2 }), 'foul', 'guest');

      assert.deepEqual(result, { count: countOf({ strikes: 1, balls: 2 }), event: null });
    });

    it('strikes 為 1 時加 1，event 為 null', () => {
      const result = applyResult(countOf({ strikes: 1 }), 'foul', 'guest');

      assert.deepEqual(result, { count: countOf({ strikes: 2 }), event: null });
    });

    it('strikes 為 2 時不變，event 為 null', () => {
      const before = countOf({ strikes: 2, balls: 3, outs: 2, guest: 1 });

      const result = applyResult(before, 'foul', 'guest');

      assert.deepEqual(result, {
        count: countOf({ strikes: 2, balls: 3, outs: 2, guest: 1 }),
        event: null,
      });
    });
  });

  describe('未知的 outcome', () => {
    it("'bunt' 不改變計數，event 為 null", () => {
      const before = countOf({ strikes: 1, balls: 2, outs: 1, host: 3, guest: 5 });

      const result = applyResult(before, 'bunt', 'guest');

      assert.deepEqual(result, {
        count: countOf({ strikes: 1, balls: 2, outs: 1, host: 3, guest: 5 }),
        event: null,
      });
    });
  });

  describe('不合法的 battingSeat', () => {
    // 角色名稱（換局會交換，不能當比分的鍵）、漏傳、大小寫不符，以及物件原型上本來就有的屬性名稱
    const invalidSeats = [undefined, null, 'pitcher', 'batter', '', 'HOST', 'toString', '__proto__'];
    // 驗證在函式開頭進行，與 outcome 無關：不會加分的 outcome 也一樣要丟出
    const outcomes = ['hit', 'home_run', 'fly_out', 'ground_out', 'ball', 'strike', 'foul', 'bunt'];

    for (const seat of invalidSeats) {
      for (const outcome of outcomes) {
        it(`battingSeat 為 ${JSON.stringify(seat) ?? 'undefined'}、outcome 為 ${outcome} 時丟出 RangeError，輸入不變`, () => {
          const fields = { strikes: 2, balls: 3, outs: 2, host: 4, guest: 1 };
          const before = countOf(fields);

          assert.throws(() => applyResult(before, outcome, seat), RangeError);
          assert.deepEqual(before, countOf(fields));
        });
      }
    }

    it('省略第三個參數時丟出 RangeError', () => {
      assert.throws(() => applyResult(countOf(), 'hit'), RangeError);
    });

    it('以深度凍結的 count 呼叫時同樣丟出 RangeError，輸入不變', () => {
      const frozen = frozenCountOf({ strikes: 1, guest: 1 });

      assert.throws(() => applyResult(frozen, 'hit', 'batter'), RangeError);
      assert.deepEqual(frozen, countOf({ strikes: 1, guest: 1 }));
    });
  });

  describe('不可變性', () => {
    // 每個 outcome 搭配會走到該分支「重置」路徑與「累計」路徑的計數
    const cases = [
      { outcome: 'ball', seat: 'guest', fields: { balls: 1 } },
      { outcome: 'ball', seat: 'guest', fields: { balls: 3, strikes: 2 } },
      { outcome: 'strike', seat: 'guest', fields: { strikes: 1 } },
      { outcome: 'strike', seat: 'guest', fields: { strikes: 2, balls: 1 } },
      { outcome: 'strike', seat: 'guest', fields: { strikes: 2, outs: 2 } },
      { outcome: 'hit', seat: 'guest', fields: { strikes: 1, balls: 1, guest: 1 } },
      { outcome: 'hit', seat: 'host', fields: { strikes: 1, balls: 1, guest: 1 } },
      { outcome: 'home_run', seat: 'host', fields: { strikes: 1, balls: 1, guest: 1 } },
      { outcome: 'fly_out', seat: 'guest', fields: { strikes: 1, balls: 1 } },
      { outcome: 'ground_out', seat: 'guest', fields: { balls: 1, outs: 2 } },
      { outcome: 'foul', seat: 'guest', fields: { strikes: 1 } },
      { outcome: 'foul', seat: 'guest', fields: { strikes: 2 } },
      { outcome: 'bunt', seat: 'guest', fields: { strikes: 1, balls: 1 } },
    ];

    for (const { outcome, seat, fields } of cases) {
      const label = `${outcome} / ${seat}（${JSON.stringify(fields)}）`;

      it(`以深度凍結的 count 呼叫 ${label} 不丟出例外，輸入不變`, () => {
        const frozen = frozenCountOf(fields);
        let result;

        assert.doesNotThrow(() => {
          result = applyResult(frozen, outcome, seat);
        });
        assert.deepEqual(frozen, countOf(fields));
        // 若實作直接寫入輸入，凍結會讓寫入靜默失敗，結果就會與未凍結時不同
        assert.deepEqual(result, applyResult(countOf(fields), outcome, seat));
      });

      it(`${label} 不修改未凍結的輸入`, () => {
        const before = countOf(fields);

        applyResult(before, outcome, seat);

        assert.deepEqual(before, countOf(fields));
      });

      it(`${label} 回傳的 count 與 count.score 不是輸入的同一個物件`, () => {
        const before = countOf(fields);

        const { count } = applyResult(before, outcome, seat);

        assert.notEqual(count, before);
        assert.notEqual(count.score, before.score);
      });
    }
  });
});

describe('determineWinner', () => {
  it("host 分數較高時為 'host'", () => {
    assert.equal(determineWinner({ host: 2, guest: 1 }), 'host');
  });

  it("guest 分數較高時為 'guest'", () => {
    assert.equal(determineWinner({ host: 1, guest: 2 }), 'guest');
  });

  it("同分（1 比 1）時為 'draw'", () => {
    assert.equal(determineWinner({ host: 1, guest: 1 }), 'draw');
  });

  it("雙方都沒有得分時為 'draw'", () => {
    assert.equal(determineWinner({ host: 0, guest: 0 }), 'draw');
  });

  it('不修改傳入的 score', () => {
    const score = Object.freeze({ host: 3, guest: 1 });

    determineWinner(score);

    assert.deepEqual(score, { host: 3, guest: 1 });
  });
});

describe('isValidPitch', () => {
  const valid = { pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };

  it('接受八種球種', () => {
    assert.deepEqual([...PITCH_TYPES].sort(), [
      'changeup', 'curveball', 'cutter', 'fastball', 'forkball', 'knuckleball', 'sinker', 'slider',
    ]);
    for (const pitchType of PITCH_TYPES) assert.equal(isValidPitch({ ...valid, pitchType }), true, pitchType);
  });

  it('球種不在清單內或不是字串時不合法，物件內建的名稱也不行', () => {
    for (const pitchType of ['', 'Fastball', 'toString', 'constructor', '__proto__', undefined, null, 0, ['fastball'], {}]) {
      assert.equal(isValidPitch({ ...valid, pitchType }), false, String(pitchType));
    }
  });

  it('落點的絕對值到 1.6 為止', () => {
    for (const key of ['targetX', 'targetY']) {
      for (const value of [-1.6, 1.6]) assert.equal(isValidPitch({ ...valid, [key]: value }), true, `${key} ${value}`);
      for (const value of [-1.61, 1.61, NaN, Infinity, '0', null, undefined]) {
        assert.equal(isValidPitch({ ...valid, [key]: value }), false, `${key} ${value}`);
      }
    }
  });

  it('力道為 0 到 1 的有限數字', () => {
    for (const speed of [0, 1]) assert.equal(isValidPitch({ ...valid, speed }), true, String(speed));
    for (const speed of [-0.01, 1.01, NaN, Infinity, '1', null, undefined]) {
      assert.equal(isValidPitch({ ...valid, speed }), false, String(speed));
    }
  });
});

describe('揮棒範圍：框中心離好球帶邊緣 22.5 公分以內', () => {
  const HALF_WIDTH = 0.3;
  const HALF_HEIGHT = 0.35;

  it('超出範圍的框中心拉回最近的邊緣再判定', () => {
    // 站在正中間時左右最遠 31.25 公分：對 1.5 的球仍打得到
    assert.ok(isInPlay(resolveAtBat(pitchAt(1.5, 0), swingAt({ directionX: 9 }))));
    assert.ok(isInPlay(resolveAtBat(pitchAt(0, -1.6), swingAt({ directionY: -9 }))));
    assert.deepEqual(resolveAtBat(pitchAt(0, 0), swingAt({ directionX: 9 })), { outcome: 'strike', label: 'STRIKE!' });
  });

  it('高低投得到的壞球（±1.6）仍打得到；左右最遠的要換站位', () => {
    for (const x of [-1.5, 0, 1.5]) {
      for (const y of [-1.6, 0, 1.6]) {
        assert.ok(isInPlay(resolveAtBat(pitchAt(x, y), swingAt({ directionX: x, directionY: y }))), `${x},${y}`);
      }
    }
    for (const x of [-1.6, 1.6]) {
      const swing = swingAt({ directionX: x });
      assert.ok(!isInPlay(resolveAtBat(pitchAt(x, 0), swing)));
      assert.ok(isInPlay(resolveAtBat(pitchAt(x, 0), swing, Math.sign(x))));
    }
  });

  it('限制的結果與用戶端相同，包含圓角', async () => {
    const file = path.join(__dirname, '../../client/src/scene/hitZone.js');
    const client = await import(pathToFileURL(file));

    assert.equal(SWING_REACH, client.SWING_REACH);
    for (let x = -3; x <= 3; x += 0.25) {
      for (let y = -3; y <= 3; y += 0.25) {
        const { directionX, directionY } = limitSwing(swingAt({ directionX: x, directionY: y }));
        assert.deepEqual({ targetX: directionX, targetY: directionY }, client.clampSwingTarget({ targetX: x, targetY: y }));
      }
    }
    const corner = limitSwing(swingAt({ directionX: 9, directionY: -9 }));
    const over = Math.hypot((corner.directionX - 1) * HALF_WIDTH, (-corner.directionY - 1) * HALF_HEIGHT);
    assert.ok(Math.abs(over - SWING_REACH) < 1e-9);
  });

  it('不是有限數字時不動，照舊判揮空', () => {
    for (const value of [NaN, Infinity, '9', undefined]) {
      const swing = swingAt({ directionY: 9 });
      swing.directionX = value;
      assert.equal(limitSwing(swing), swing);
    }
    assert.equal(limitSwing(null), null);
  });
});
