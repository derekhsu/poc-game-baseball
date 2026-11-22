// server/test/gameEngine.test.js
// gameEngine.js 的特性測試：固定現有行為，不代表行為正確。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { initialCount, resolveAtBat } = require('../gameEngine');

const STRIKE = { outcome: 'strike', label: 'STRIKE!' };
const BALL = { outcome: 'ball', label: 'BALL' };
const HIT = { outcome: 'hit', label: 'HIT!' };
const FOUL = { outcome: 'foul', label: 'FOUL' };

// 建立投球資料；未指定的欄位為好球帶中央的直球
function pitchAt(targetX = 0, targetY = 0) {
  return { type: 'fastball', targetX, targetY };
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
