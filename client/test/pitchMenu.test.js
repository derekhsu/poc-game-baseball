// client/test/pitchMenu.test.js
// 球種選單：順序、按鍵與箭頭方向，以及投手操作送出的投球一定通過伺服器的檢查。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PITCH_MENU, getBreakArrow, getPitchTypeByKey } from '../src/pitcher/pitchMenu.js';
import { PITCHES } from '../src/scene/pitchPath.js';
import { TARGET_LIMIT, pickTarget } from '../src/scene/pitcherView.js';

const { PITCH_TYPES, isValidPitch } = createRequire(import.meta.url)('../../server/gameEngine.js');

describe('球種選單', () => {
  it('八種球依規格的順序排列，與球路參數、伺服器的清單一致', () => {
    const types = PITCH_MENU.map((item) => item.type);
    assert.deepEqual(types, [
      'fastball', 'sinker', 'cutter', 'slider', 'forkball', 'changeup', 'curveball', 'knuckleball',
    ]);
    assert.deepEqual([...types].sort(), Object.keys(PITCHES).sort());
    assert.deepEqual([...types].sort(), [...PITCH_TYPES].sort());
  });

  it('主鍵盤與數字鍵盤的 1–8 對應選單順序；以實體按鍵判斷，不受輸入法影響', () => {
    PITCH_MENU.forEach((item, i) => {
      assert.equal(getPitchTypeByKey({ code: `Digit${i + 1}`, key: 'ㄅ' }), item.type);
      assert.equal(getPitchTypeByKey({ code: `Numpad${i + 1}` }), item.type);
    });
  });

  it('其他按鍵、按住不放的重複事件與瀏覽器快速鍵都不算', () => {
    for (const code of ['Digit0', 'Digit9', 'Escape', 'KeyA', 'F1', '', undefined]) {
      assert.equal(getPitchTypeByKey({ code }), null, String(code));
    }
    for (const flag of ['repeat', 'metaKey', 'ctrlKey', 'altKey']) {
      assert.equal(getPitchTypeByKey({ code: 'Digit1', [flag]: true }), null, flag);
    }
  });

  it('箭頭是投手畫面的方向：左右與世界座標相反，往下為正', () => {
    const isLeft = (type) => getBreakArrow(type).dx < 0;
    assert.equal(isLeft('sinker'), false);
    assert.equal(isLeft('cutter'), true);
    assert.equal(isLeft('slider'), true);
    assert.equal(isLeft('curveball'), true);
    for (const type of ['sinker', 'forkball', 'curveball']) assert.ok(getBreakArrow(type).dy > 0, type);
    assert.equal(getBreakArrow('forkball').dx, 0);
    assert.equal(getBreakArrow('fastball'), null);
    assert.equal(getBreakArrow('knuckleball'), null);
  });
});

it('正常操作送出的投球都通過伺服器檢查：游標在任何位置、任何球種與力道', () => {
  for (const size of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 1024, height: 600 }]) {
    const edges = new Set();
    // 含畫面外：拖出視窗時游標座標會是負值或超過畫面
    for (let x = -200; x <= size.width + 200; x += 9) {
      for (let y = -200; y <= size.height + 200; y += 9) {
        const { targetX, targetY } = pickTarget({ x, y }, size);
        edges.add(Math.abs(targetX));
        assert.ok(isValidPitch({ pitchType: 'fastball', targetX, targetY, speed: 0 }), `${x},${y} → ${targetX},${targetY}`);
      }
    }
    assert.ok(edges.has(TARGET_LIMIT), '有測到上限');
  }
  for (const { type } of PITCH_MENU) {
    for (const speed of [0, 0.025, 1]) {
      assert.ok(isValidPitch({ pitchType: type, targetX: TARGET_LIMIT, targetY: -TARGET_LIMIT, speed }));
    }
  }
  assert.equal(isValidPitch({ pitchType: 'fastball', targetX: TARGET_LIMIT + 0.01, targetY: 0, speed: 0 }), false, '兩端的上限相同');
});
