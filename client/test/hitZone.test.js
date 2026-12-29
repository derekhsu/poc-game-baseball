// client/test/hitZone.test.js
// 蓄力換算、打擊框大小與畫面座標換算的測試。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SWING_REACH, clampSwingTarget, getPower, getSwingZone } from '../src/scene/hitZone.js';
import { STRIKE_ZONE } from '../src/scene/strikeZone.js';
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
          // 四角超出揮得到的範圍，換回來是範圍邊緣的點
          const expected = clampSwingTarget({ targetX: x, targetY: y });
          const target = screenToTarget(targetToScreen(x, y, size), size);
          near(target.targetX, expected.targetX, 1e-6);
          near(target.targetY, expected.targetY, 1e-6);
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

describe('打擊框中心的範圍：離好球帶邊緣 22.5 公分以內', () => {
  const { halfWidth, halfHeight } = STRIKE_ZONE;
  const clamp = (targetX, targetY, stance) => clampSwingTarget({ targetX, targetY }, stance);
  // 到好球帶邊緣的直線距離（公尺）
  const distance = ({ targetX, targetY }) => Math.hypot(
    Math.max(Math.abs(targetX) - 1, 0) * halfWidth,
    Math.max(Math.abs(targetY) - 1, 0) * halfHeight,
  );

  it('範圍內原樣不動', () => {
    for (const [x, y] of [[0, 0], [1, -1], [1.04, 0], [0, -1.6], [1.04, 1.5]]) {
      assert.deepEqual(clamp(x, y), { targetX: x, targetY: y });
    }
  });

  it('左右在靠那一側的最遠站位到 1.75，正上下約 1.643', () => {
    near(clamp(9, 0, 4).targetX, 1.75, 1e-9);
    near(clamp(-9, 0, -4).targetX, -1.75, 1e-9);
    near(clamp(0, 9).targetY, 1 + SWING_REACH / halfHeight, 1e-9);
    near(clamp(0, -9).targetY, -1.642857, 1e-5);
  });

  it('角落是圓角：停在離游標最近的點', () => {
    const corner = clamp(1e9, -1e9, 4);
    near(distance(corner), SWING_REACH, 1e-6);
    // 對角 45 度時兩個方向各約 15.9 公分
    const diagonal = clamp(1 + 1 / halfWidth, 1 + 1 / halfHeight, 4);
    near((diagonal.targetX - 1) * halfWidth, SWING_REACH / Math.SQRT2, 1e-9);
    near((diagonal.targetY - 1) * halfHeight, SWING_REACH / Math.SQRT2, 1e-9);
  });

  it('投手投得到的落點（±1.6）換到合適的站位都打得到', () => {
    const { hitX, hitY } = getSwingZone(0);
    for (const x of [-1.6, 0, 1.6]) {
      for (const y of [-1.6, 0, 1.6]) {
        const aim = clamp(x, y, Math.sign(x) * 4);
        assert.ok(Math.abs(aim.targetX - x) < hitX && Math.abs(aim.targetY - y) < hitY, `${x},${y}`);
      }
    }
  });

  it('不是有限數字時原樣傳回', () => {
    assert.deepEqual(clamp(NaN, 0), { targetX: NaN, targetY: 0 });
    assert.deepEqual(clamp(0, Infinity), { targetX: 0, targetY: Infinity });
  });
});

describe('畫面座標換算的落點有範圍', () => {
  it('游標在畫面角落時停在範圍邊緣', () => {
    for (const size of SIZES) {
      for (const cursor of [{ x: 0, y: 0 }, { x: size.width, y: size.height }]) {
        const target = screenToTarget(cursor, size);
        assert.deepEqual(target, clampSwingTarget(target));
        assert.ok(Math.abs(target.targetX) <= 0.3125 / 0.3 + 1e-9 && Math.abs(target.targetY) <= 1.643);
      }
    }
  });
});
