// server/test/gameEngine.test.js
// gameEngine.js 的特性測試：固定現有行為，不代表行為正確。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { initialCount, resolveAtBat, applyResult } = require('../gameEngine');

const STRIKE = { outcome: 'strike', label: 'STRIKE!' };
const BALL = { outcome: 'ball', label: 'BALL' };
const HIT = { outcome: 'hit', label: 'HIT!' };
const FOUL = { outcome: 'foul', label: 'FOUL' };

// 建立投球資料；未指定的欄位為好球帶中央的直球
function pitchAt(targetX = 0, targetY = 0) {
  return { type: 'fastball', targetX, targetY };
}

// 建立計數；未指定的欄位為 0
function countOf({ strikes = 0, balls = 0, outs = 0, pitcher = 0, batter = 0 } = {}) {
  return { strikes, balls, outs, score: { pitcher, batter } };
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
      score: { pitcher: 0, batter: 0 },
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
    first.score.pitcher = 5;
    first.score.batter = 7;

    assert.deepEqual(initialCount(), {
      strikes: 0,
      balls: 0,
      outs: 0,
      score: { pitcher: 0, batter: 0 },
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
      const swing = { timing: 1.0, directionX: 0.5 };

      assert.deepEqual(resolveAtBat(pitchAt(0.5, 0), swing), HIT);
    });

    it('時機完美但方向偏差 0.5 為界外', () => {
      const swing = { timing: 1.0, directionX: 0.5 };

      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swing), FOUL);
    });

    it('timing 1.4 且方向正確為界外', () => {
      const swing = { timing: 1.4, directionX: 0 };

      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swing), FOUL);
    });

    it('timing 1.6（太晚）為好球', () => {
      const swing = { timing: 1.6, directionX: 0 };

      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swing), STRIKE);
    });

    it('timing 0.4（太早）為好球', () => {
      const swing = { timing: 0.4, directionX: 0 };

      assert.deepEqual(resolveAtBat(pitchAt(0, 0), swing), STRIKE);
    });

    it('對好球帶外的球（targetX 1.5）以 timing 1.6 揮棒為好球', () => {
      const swing = { timing: 1.6, directionX: 1.5 };

      assert.deepEqual(resolveAtBat(pitchAt(1.5, 0), swing), STRIKE);
    });
  });

  // 門檻值本身有浮點誤差，改用門檻兩側的值
  describe('揮棒判定門檻', () => {
    it('方向偏差 0.39 為安打，0.41 為界外', () => {
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 1.0, directionX: 0.39 }), HIT);
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 1.0, directionX: 0.41 }), FOUL);
    });

    it('方向偏差以絕對值計算，-0.39 為安打，-0.41 為界外', () => {
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 1.0, directionX: -0.39 }), HIT);
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 1.0, directionX: -0.41 }), FOUL);
    });

    it('timing 1.29 為安打，1.31 為界外', () => {
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 1.29, directionX: 0 }), HIT);
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 1.31, directionX: 0 }), FOUL);
    });

    it('timing 0.71 為安打，0.69 為界外', () => {
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 0.71, directionX: 0 }), HIT);
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 0.69, directionX: 0 }), FOUL);
    });

    it('timing 1.49 為界外，1.51 為好球', () => {
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 1.49, directionX: 0 }), FOUL);
      assert.deepEqual(resolveAtBat(pitchAt(0, 0), { timing: 1.51, directionX: 0 }), STRIKE);
    });
  });
});

describe('applyResult', () => {
  describe('壞球', () => {
    it('balls 由 0 變為 1，event 為 null', () => {
      const result = applyResult(countOf(), 'ball');

      assert.deepEqual(result, { count: countOf({ balls: 1 }), event: null });
    });

    it('balls 由 2 變為 3，event 為 null', () => {
      const result = applyResult(countOf({ balls: 2, strikes: 1 }), 'ball');

      assert.deepEqual(result, { count: countOf({ balls: 3, strikes: 1 }), event: null });
    });

    it('第四個壞球為 walk，balls 與 strikes 歸零，outs 與 score 不變', () => {
      const before = countOf({ balls: 3, strikes: 2, outs: 1, pitcher: 4, batter: 2 });

      const result = applyResult(before, 'ball');

      assert.deepEqual(result, {
        count: countOf({ balls: 0, strikes: 0, outs: 1, pitcher: 4, batter: 2 }),
        event: 'walk',
      });
    });
  });

  describe('好球', () => {
    it('strikes 由 0 變為 1，event 為 null', () => {
      const result = applyResult(countOf(), 'strike');

      assert.deepEqual(result, { count: countOf({ strikes: 1 }), event: null });
    });

    it('第三個好球為 out，strikes 與 balls 歸零，outs 加 1', () => {
      const before = countOf({ strikes: 2, balls: 3, outs: 0, batter: 1 });

      const result = applyResult(before, 'strike');

      assert.deepEqual(result, {
        count: countOf({ strikes: 0, balls: 0, outs: 1, batter: 1 }),
        event: 'out',
      });
    });

    it('outs 為 1 時的第三個好球為 out，outs 為 2', () => {
      const result = applyResult(countOf({ strikes: 2, outs: 1 }), 'strike');

      assert.deepEqual(result, { count: countOf({ outs: 2 }), event: 'out' });
    });

    it('outs 為 2 時的第三個好球為 inning_over，outs 為 3', () => {
      const before = countOf({ strikes: 2, balls: 1, outs: 2, batter: 1 });

      const result = applyResult(before, 'strike');

      assert.deepEqual(result, {
        count: countOf({ strikes: 0, balls: 0, outs: 3, batter: 1 }),
        event: 'inning_over',
      });
    });
  });

  describe('安打', () => {
    it('score.batter 加 1，score.pitcher 不變，球數歸零，outs 不變，event 為 hit', () => {
      const before = countOf({ strikes: 2, balls: 3, outs: 2, pitcher: 4, batter: 1 });

      const result = applyResult(before, 'hit');

      assert.deepEqual(result, {
        count: countOf({ strikes: 0, balls: 0, outs: 2, pitcher: 4, batter: 2 }),
        event: 'hit',
      });
    });
  });

  describe('界外', () => {
    it('strikes 為 0 時加 1，event 為 null', () => {
      const result = applyResult(countOf({ balls: 2 }), 'foul');

      assert.deepEqual(result, { count: countOf({ strikes: 1, balls: 2 }), event: null });
    });

    it('strikes 為 1 時加 1，event 為 null', () => {
      const result = applyResult(countOf({ strikes: 1 }), 'foul');

      assert.deepEqual(result, { count: countOf({ strikes: 2 }), event: null });
    });

    it('strikes 為 2 時不變，event 為 null', () => {
      const before = countOf({ strikes: 2, balls: 3, outs: 2, batter: 1 });

      const result = applyResult(before, 'foul');

      assert.deepEqual(result, {
        count: countOf({ strikes: 2, balls: 3, outs: 2, batter: 1 }),
        event: null,
      });
    });
  });

  describe('未知的 outcome', () => {
    it("'bunt' 不改變計數，event 為 null", () => {
      const before = countOf({ strikes: 1, balls: 2, outs: 1, pitcher: 3, batter: 5 });

      const result = applyResult(before, 'bunt');

      assert.deepEqual(result, {
        count: countOf({ strikes: 1, balls: 2, outs: 1, pitcher: 3, batter: 5 }),
        event: null,
      });
    });
  });

  describe('不可變性', () => {
    // 每個 outcome 搭配會走到該分支「重置」路徑與「累計」路徑的計數
    const cases = [
      { outcome: 'ball', fields: { balls: 1 } },
      { outcome: 'ball', fields: { balls: 3, strikes: 2 } },
      { outcome: 'strike', fields: { strikes: 1 } },
      { outcome: 'strike', fields: { strikes: 2, balls: 1 } },
      { outcome: 'strike', fields: { strikes: 2, outs: 2 } },
      { outcome: 'hit', fields: { strikes: 1, balls: 1, batter: 1 } },
      { outcome: 'foul', fields: { strikes: 1 } },
      { outcome: 'foul', fields: { strikes: 2 } },
      { outcome: 'bunt', fields: { strikes: 1, balls: 1 } },
    ];

    for (const { outcome, fields } of cases) {
      const label = `${outcome}（${JSON.stringify(fields)}）`;

      it(`以深度凍結的 count 呼叫 ${label} 不丟出例外，輸入不變`, () => {
        const frozen = frozenCountOf(fields);
        let result;

        assert.doesNotThrow(() => {
          result = applyResult(frozen, outcome);
        });
        assert.deepEqual(frozen, countOf(fields));
        // 若實作直接寫入輸入，凍結會讓寫入靜默失敗，結果就會與未凍結時不同
        assert.deepEqual(result, applyResult(countOf(fields), outcome));
      });

      it(`${label} 不修改未凍結的輸入`, () => {
        const before = countOf(fields);

        applyResult(before, outcome);

        assert.deepEqual(before, countOf(fields));
      });

      it(`${label} 回傳的 count 與 count.score 不是輸入的同一個物件`, () => {
        const before = countOf(fields);

        const { count } = applyResult(before, outcome);

        assert.notEqual(count, before);
        assert.notEqual(count.score, before.score);
      });
    }
  });
});
