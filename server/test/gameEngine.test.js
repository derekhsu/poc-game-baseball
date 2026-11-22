// server/test/gameEngine.test.js
// gameEngine.js 的測試。resolveAtBat 與計數規則是 Phase 1 固定下來的現有行為；
// 比分以席位（host / guest）為鍵、determineWinner 則是 spec 3.3 定義的行為。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { initialCount, resolveAtBat, applyResult, determineWinner } = require('../gameEngine');

const STRIKE = { outcome: 'strike', label: 'STRIKE!' };
const BALL = { outcome: 'ball', label: 'BALL' };
const HIT = { outcome: 'hit', label: 'HIT!' };
const FOUL = { outcome: 'foul', label: 'FOUL' };

// 建立投球資料；未指定的欄位為好球帶中央的直球
function pitchAt(targetX = 0, targetY = 0) {
  return { type: 'fastball', targetX, targetY };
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
      const result = applyResult(countOf(), 'ball', 'guest');

      assert.deepEqual(result, { count: countOf({ balls: 1 }), event: null });
    });

    it('balls 由 2 變為 3，event 為 null', () => {
      const result = applyResult(countOf({ balls: 2, strikes: 1 }), 'ball', 'guest');

      assert.deepEqual(result, { count: countOf({ balls: 3, strikes: 1 }), event: null });
    });

    it('第四個壞球為 walk，balls 與 strikes 歸零，outs 與 score 不變', () => {
      const before = countOf({ balls: 3, strikes: 2, outs: 1, host: 4, guest: 2 });

      const result = applyResult(before, 'ball', 'guest');

      assert.deepEqual(result, {
        count: countOf({ balls: 0, strikes: 0, outs: 1, host: 4, guest: 2 }),
        event: 'walk',
      });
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
    const outcomes = ['hit', 'ball', 'strike', 'foul', 'bunt'];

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
