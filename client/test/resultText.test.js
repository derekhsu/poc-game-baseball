// client/test/resultText.test.js
// 判定後的大字與揮棒動畫（擊球規格第 5 節的表）。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getBatterSwing, getResultText, getSwingAim } from '../src/components/resultText.js';

const play = (by = null) => ({ by });

// [說明, hit:result 的內容, 大字, 顏色, 揮棒動畫]
const CASES = [
  ['沒揮棒的好球', { outcome: 'strike', label: 'STRIKE!', swung: false }, '好球 STRIKE!', '#ff4444', null],
  ['揮空', { outcome: 'strike', label: 'STRIKE!', swung: true }, '揮空 STRIKE!', '#ff4444', 'strike'],
  ['壞球', { outcome: 'ball', label: 'BALL', swung: false }, '壞球 BALL', '#44aaff', null],
  ['保送', { outcome: 'ball', label: 'WALK', swung: false }, '保送 WALK', '#44aaff', null],
  ['飛出去的界外', { outcome: 'foul', label: 'FOUL', swung: true, play: play() }, '界外 FOUL', '#ffaa00', 'hit'],
  ['擦棒', { outcome: 'foul', label: 'FOUL', swung: true }, '擦棒界外 FOUL', '#ffaa00', 'strike'],
  ['安打', { outcome: 'hit', label: 'HIT!', swung: true, play: play() }, '安打 HIT!', '#00ff88', 'hit'],
  ['全壘打', { outcome: 'home_run', label: 'HOME RUN!', swung: true, play: play() }, '全壘打 HOME RUN!', '#ffd700', 'hit'],
  ['守備員接殺', { outcome: 'fly_out', label: 'FLY OUT', swung: true, play: play('LF') }, '接殺出局 FLY OUT', '#ff6b6b', 'hit'],
  ['內野高飛', { outcome: 'fly_out', label: 'FLY OUT', swung: true, play: play('infield') }, '內野高飛出局 FLY OUT', '#ff6b6b', 'hit'],
  ['守備員處理滾地球', { outcome: 'ground_out', label: 'GROUND OUT', swung: true, play: play('SS') }, '滾地出局 GROUND OUT', '#ff6b6b', 'hit'],
  ['滾不出內野', { outcome: 'ground_out', label: 'GROUND OUT', swung: true, play: play('infield') }, '滾不出內野，出局 GROUND OUT', '#ff6b6b', 'hit'],
];

describe('判定後的大字', () => {
  for (const [name, result, text, color] of CASES) {
    it(`${name}：${text}`, () => {
      const banner = getResultText(result);
      assert.equal(banner.text, text);
      assert.equal(banner.color, color);
    });
  }

  it('只有全壘打的字加大並閃動', () => {
    for (const [, result] of CASES) {
      assert.equal(getResultText(result).big, result.outcome === 'home_run');
    }
  });

  it('不認得的結果顯示伺服器的 label', () => {
    assert.deepEqual(getResultText({ outcome: 'bunt', label: 'BUNT', swung: true }), { text: 'BUNT', color: '#fff', big: false });
  });
});

describe('揮棒動畫', () => {
  for (const [name, result, , , swing] of CASES) {
    it(`${name}：${swing ?? '不播'}`, () => assert.equal(getBatterSwing(result), swing));
  }
});

describe('結果裡的揮棒位置', () => {
  it('換成打擊框中心', () => {
    assert.deepEqual(getSwingAim({ swing: { directionX: 0.4, directionY: -1.2 } }), { targetX: 0.4, targetY: -1.2 });
  });

  it('舊版伺服器沒有這個欄位，或內容不是有限數字：用原本的姿勢', () => {
    for (const swing of [undefined, null, {}, { directionX: '1', directionY: 0 }, { directionX: 0, directionY: null }]) {
      assert.equal(getSwingAim({ swung: true, swing }), null);
    }
  });
});
