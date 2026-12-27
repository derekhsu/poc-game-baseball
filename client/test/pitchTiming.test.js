// 揮棒動畫的時刻：球何時離棒，以及起播點、淡入與切鏡頭的先後。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_VIEW_SEC, SWING_CONTACT_SEC, SWING_FADE_SEC, getContactDelay } from '../src/scene/pitchTiming.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

describe('收到結果到球離棒的時間', () => {
  it('還沒開始揮（投手畫面）：等棒頭掃過本壘', () => {
    assert.equal(getContactDelay(null, 5000), SWING_CONTACT_SEC);
  });

  it('早就揮過了：球立刻飛出', () => {
    assert.equal(getContactDelay(4000, 5000), 0);
    assert.equal(getContactDelay(5000 - SWING_CONTACT_SEC * 1000, 5000), 0);
  });

  it('剛揮出去、棒頭還沒到：只等剩下的時間', () => {
    near(getContactDelay(4980, 5000), SWING_CONTACT_SEC - 0.02);
    near(getContactDelay(5000, 5000), SWING_CONTACT_SEC);
  });
});

it('淡入不超過擊中，擊中早於切換鏡頭', () => {
  assert.ok(SWING_FADE_SEC <= SWING_CONTACT_SEC);
  assert.ok(SWING_CONTACT_SEC < FIELD_VIEW_SEC);
});
