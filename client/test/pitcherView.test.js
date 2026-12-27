// client/test/pitcherView.test.js
// 投手鏡頭：落點與像素的換算、可選範圍、面板不遮擋的測試。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PANEL_LAYOUT, PITCHER_REACH, TARGET_LIMIT, getPanelLeft, pickTarget, screenToTarget, targetToScreen, worldToScreen,
} from '../src/scene/pitcherView.js';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1024, height: 600 },
];
const CORNERS = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, y]) => [x * TARGET_LIMIT, y * TARGET_LIMIT]);
const SCOREBOARD_BOTTOM = 72; // ScoreBoard.jsx：top 16 加上高度 56，實際量自畫面

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} 實際 ${actual}，預期 ${expected}`);
}

describe('pitcherView 換算', () => {
  it('落點換成像素再換回來，左右與高低都不變', () => {
    for (const size of SIZES) {
      for (let x = -1.6; x <= 1.61; x += 0.4) {
        for (let y = -1.6; y <= 1.61; y += 0.4) {
          const target = screenToTarget(targetToScreen(x, y, size), size);
          near(target.targetX, x, 1e-6);
          near(target.targetY, y, 1e-6);
        }
      }
    }
  });

  it('畫面往右 targetX 變小，往上 targetY 變大', () => {
    for (const size of SIZES) {
      const center = targetToScreen(0, 0, size);
      assert.ok(screenToTarget({ x: center.x + 20, y: center.y }, size).targetX < 0);
      assert.ok(screenToTarget({ x: center.x, y: center.y - 20 }, size).targetY > 0);
    }
  });

  it('虛影與球心的距離不到一個像素：取到 0.01 的誤差看不出來', () => {
    for (const size of SIZES) {
      const { x, y } = targetToScreen(0.3337, -0.7774, size);
      const picked = pickTarget({ x, y }, size);
      const shown = targetToScreen(picked.targetX, picked.targetY, size);
      near(shown.x, x, 1);
      near(shown.y, y, 1);
    }
  });
});

describe('pickTarget', () => {
  it('取到 0.01', () => {
    const picked = pickTarget(targetToScreen(0.3337, -0.7774, SIZES[0]), SIZES[0]);
    assert.deepEqual(picked, { targetX: 0.33, targetY: -0.78, inRange: true });
  });

  it('超出範圍時停在邊緣', () => {
    for (const size of SIZES) {
      const topLeft = pickTarget({ x: 0, y: 0 }, size);
      assert.deepEqual(topLeft, { targetX: TARGET_LIMIT, targetY: TARGET_LIMIT, inRange: false });
      const bottomRight = pickTarget({ x: size.width, y: size.height }, size);
      assert.deepEqual(bottomRight, { targetX: -TARGET_LIMIT, targetY: -TARGET_LIMIT, inRange: false });
    }
  });

  it('不會產生 -0', () => {
    const picked = pickTarget(targetToScreen(-0.001, -0.001, SIZES[0]), SIZES[0]);
    assert.ok(Object.is(picked.targetX, 0) && Object.is(picked.targetY, 0));
  });

  it('畫面沒有大小或座標不是數字時為 null', () => {
    const none = { width: 0, height: 0 };
    assert.equal(pickTarget({ x: 1, y: 1 }, none), null);
    assert.equal(pickTarget({ x: NaN, y: 1 }, SIZES[0]), null);
    assert.equal(targetToScreen(0, 0, none), null);
  });
});

describe('版面', () => {
  it('可選範圍內的虛影不碰記分板，也不碰底部的提示與鎖定後的面板', () => {
    for (const size of SIZES) {
      const panelTop = size.height - PANEL_LAYOUT.bottom - PANEL_LAYOUT.maxHeight;
      for (const [x, y] of CORNERS) {
        const ball = targetToScreen(x, y, size);
        assert.ok(ball.y - ball.radius > SCOREBOARD_BOTTOM + 10, `${size.width} 上緣 ${ball.y - ball.radius}`);
        assert.ok(ball.y + ball.radius < panelTop - 10, `${size.width} 下緣 ${ball.y + ball.radius}，面板 ${panelTop}`);
      }
    }
  });

  it('面板在投手右邊、不超出畫面，兩側至少留 16 像素；虛影也不碰投手', () => {
    for (const size of SIZES) {
      const pitcherRight = worldToScreen(PITCHER_REACH, size).x;
      const left = getPanelLeft(size);
      assert.ok(left >= pitcherRight + 16 - 1e-6, `${size.width} 面板左緣 ${left}，投手 ${pitcherRight}`);
      assert.ok(left + PANEL_LAYOUT.width <= size.width - 16, `${size.width} 面板右緣 ${left + PANEL_LAYOUT.width}`);
      const ball = targetToScreen(TARGET_LIMIT, 0, size);
      assert.ok(ball.x - ball.radius > pitcherRight);
    }
  });

  it('放得下時面板對齊本壘，會碰到投手才往右移', () => {
    const getOffset = (size) => getPanelLeft(size) + PANEL_LAYOUT.width / 2 - worldToScreen([0, 0, 0.1], size).x;
    near(getOffset(SIZES[1]), 0, 1e-6);
    assert.ok(getOffset(SIZES[2]) > 0);
  });

  it('視窗窄到兩邊都放不下時，寧可碰到投手也不超出畫面', () => {
    const size = { width: 600, height: 600 };
    near(getPanelLeft(size) + PANEL_LAYOUT.width, size.width - 16, 1e-6);
  });
});
