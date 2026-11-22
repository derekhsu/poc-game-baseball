// server/test/gameEngine.test.js
// gameEngine.js 的特性測試：固定現有行為，不代表行為正確。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { initialCount } = require('../gameEngine');

describe('initialCount', () => {
  it('回傳全部歸零的計數與比分', () => {
    assert.deepEqual(initialCount(), {
      strikes: 0,
      balls: 0,
      outs: 0,
      score: { pitcher: 0, batter: 0 },
    });
  });
});
