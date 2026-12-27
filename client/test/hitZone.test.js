// client/test/hitZone.test.js
// 蓄力換算、打擊框大小與畫面座標換算的測試。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getPower, getSwingZone } from '../src/scene/hitZone.js';
import { BATTER_VIEW, getHitBox, screenToTarget, targetToScreen } from '../src/scene/batterView.js';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1024, height: 600 },
];

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} 實際 ${actual}，預期 ${expected}`);
}

describe('getPower', () => {
  it('0.1 秒內為輕點，0.35 秒蓄一半，0.6 秒蓄滿後不再增加', () => {
    assert.equal(getPower(0), 0);
    assert.equal(getPower(0.1), 0);
    near(getPower(0.35), 0.5, 1e-9);
    near(getPower(0.6), 1, 1e-9);
    assert.equal(getPower(5), 1);
  });

  it('結果一定在 0 到 1 之間', () => {
    assert.equal(getPower(-1), 0);
    for (let held = 0; held < 1; held += 0.01) assert.ok(getPower(held) >= 0 && getPower(held) <= 1);
  });
});

describe('getSwingZone', () => {
  it('蓄力 0、0.5、1 的門檻與規格相同', () => {
    for (const [power, hitX, hitY, foulX, foulY] of [
      [0, 0.5, 0.35, 0.75, 0.56],
      [0.5, 0.45, 0.315, 0.7, 0.525],
      [1, 0.3, 0.21, 0.55, 0.42],
    ]) {
      const zone = getSwingZone(power);
      near(zone.hitX, hitX, 1e-9);
      near(zone.hitY, hitY, 1e-9);
      near(zone.foulX, foulX, 1e-9);
      near(zone.foulY, foulY, 1e-9);
    }
  });
});

describe('batterView', () => {
  it('落點換成像素再換回來，左右與高低都不變', () => {
    for (const size of SIZES) {
      for (let x = -1.6; x <= 1.6; x += 0.4) {
        for (let y = -1.6; y <= 1.6; y += 0.4) {
          const target = screenToTarget(targetToScreen(x, y, size), size);
          near(target.targetX, x, 1e-6);
          near(target.targetY, y, 1e-6);
        }
      }
    }
  });

  it('打擊框就是安打範圍：游標在球心時，框邊對應到門檻', () => {
    for (const size of SIZES) {
      for (const power of [0, 0.5, 1]) {
        const cursor = targetToScreen(0.3, -0.8, size);
        const box = getHitBox(cursor, size, power);
        const { hitX, hitY } = getSwingZone(power);
        const right = screenToTarget({ x: cursor.x + box.width / 2, y: cursor.y }, size);
        const top = screenToTarget({ x: cursor.x, y: cursor.y - box.height / 2 }, size);
        near(right.targetX - 0.3, hitX, 0.01);
        near(top.targetY + 0.8, hitY, 0.01);
      }
    }
  });

  it('1440×900 的框約 68×55 px，蓄滿約 41×33 px', () => {
    const size = SIZES[0];
    const cursor = targetToScreen(0, 0, size);
    const light = getHitBox(cursor, size, 0);
    const full = getHitBox(cursor, size, 1);
    near(light.width, 68, 1.5);
    near(light.height, 55, 1.5);
    near(full.width, 41, 1.5);
    near(full.height, 33, 1.5);
  });

  it('畫面沒有大小或座標不是數字時不回傳落點，也不畫框', () => {
    const none = { width: 0, height: 0 };
    assert.equal(screenToTarget({ x: 1, y: 1 }, none), null);
    assert.equal(screenToTarget({ x: NaN, y: 1 }, SIZES[0]), null);
    assert.equal(getHitBox({ x: 1, y: 1 }, none, 0), null);
    assert.ok(BATTER_VIEW.fov > 0);
  });
});
