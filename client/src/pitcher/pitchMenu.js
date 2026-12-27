// client/src/pitcher/pitchMenu.js
// 球種選單的內容與按鍵對應（純函式，不碰 DOM，可直接以 node 執行）。
import { PITCHES } from '../scene/pitchPath.js';

/** 選單順序就是數字鍵 1–8。note 取代箭頭，用在方向說明不了的球種 */
export const PITCH_MENU = [
  { type: 'fastball', label: '四縫線直球', note: '直' },
  { type: 'sinker', label: '伸卡球' },
  { type: 'cutter', label: '卡特球' },
  { type: 'slider', label: '滑球' },
  { type: 'forkball', label: '指叉球' },
  { type: 'changeup', label: '變速球', note: '慢' },
  { type: 'curveball', label: '曲球' },
  { type: 'knuckleball', label: '蝴蝶球', note: '～' },
];

/**
 * 球在投手畫面上的彎曲方向與幅度（公尺），dx 往右為正、dy 往下為正；不彎的球種為 null。
 * 投手鏡頭朝 +z，世界座標 +x 在畫面左側，所以左右要反過來；加 0 是為了把 -0 變成 0。
 */
export function getBreakArrow(type) {
  const { breakX, breakY } = PITCHES[type];
  return breakX === 0 && breakY === 0 ? null : { dx: -breakX + 0, dy: -breakY + 0 };
}

/**
 * 按鍵對應的球種，不是 1–8 時為 null。以實體按鍵（code）判斷，注音等輸入法開著也能用；
 * 按住不放的重複事件與瀏覽器快速鍵（例如 Cmd+1 切換分頁）不算。
 * @param {KeyboardEvent} e
 */
export function getPitchTypeByKey(e) {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return null;
  const digit = /^(?:Digit|Numpad)([1-8])$/.exec(e.code ?? '')?.[1];
  return digit ? PITCH_MENU[digit - 1].type : null;
}
