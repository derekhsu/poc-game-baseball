// client/src/scene/hitZone.js
// 蓄力換算與打擊框的範圍（純函式，不引用任何檔案）。只用來顯示力量與畫框，判定以伺服器為準。
// 數值是伺服器 gameEngine.js 門檻的副本；伺服器測試會匯入這個檔案比對，兩邊要一起改。

const CHARGE_START_SEC = 0.1; // 按住不到這個時間算輕點，不蓄力
const CHARGE_FULL_SEC = 0.6;

/** 按住的秒數 → 蓄力 0–1 */
export function getPower(heldSec) {
  return Math.min(Math.max((heldSec - CHARGE_START_SEC) / (CHARGE_FULL_SEC - CHARGE_START_SEC), 0), 1);
}

/**
 * 揮棒判定的範圍，為球心與框中心的容許誤差（targetX / targetY 單位）。
 * hit 就是畫面上的打擊框，蓄滿時縮為六成；foul 是框外再加約一個球的半徑，不隨蓄力改變。
 * @param {number} power 蓄力 0–1
 */
export function getSwingZone(power) {
  const scale = 1 - 0.4 * power ** 2; // 前半縮得少，越接近蓄滿縮得越快
  const hitX = 0.5 * scale;
  const hitY = 0.35 * scale;
  return { hitX, hitY, foulX: hitX + 0.25, foulY: hitY + 0.21 };
}

// 打擊框中心可以離開好球帶，但離好球帶邊緣不超過 3 個球的距離（公尺）。量直線距離，所以角落是圓角。
// gameEngine.js 有同一份，伺服器以它為準；好球帶半寬與半高與 strikeZone.js 相同（測試會比對）
export const SWING_REACH = 0.225;
const ZONE_HALF_WIDTH = 0.3;
const ZONE_HALF_HEIGHT = 0.35;

// 打者的站位：-4 到 4 的整數，0 是正中間，正數靠近本壘（右打時即畫面右側、targetX 正向）。
// 框中心的左右範圍寬 62.5 公分，中心跟著站位移動，兩端 ±21.25 公分；gameEngine.js 有同一份
export const STANCE_MAX = 4;
const STANCE_STEP = 0.2125 / STANCE_MAX;
const SWING_HALF_WIDTH = 0.3125;

/** 站位讓打者左右移動的距離（公尺，世界座標 +x 靠近本壘） */
export const getStanceShift = (stance) => stance * STANCE_STEP;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const clampUnit = (value) => clamp(value, -1, 1);

/**
 * 把打擊框中心限制在範圍內，超出時取範圍上最近的點。
 * 範圍是兩個條件的交集：離好球帶邊緣不超過 SWING_REACH，而且左右在這個站位搆得到的寬度內。
 * @param {{ targetX: number, targetY: number }} target 好球帶正規化座標
 * @param {number} [stance] 打者的站位
 * @returns {{ targetX: number, targetY: number }} 範圍內或不是有限數字時原樣傳回
 */
export function clampSwingTarget({ targetX, targetY }, stance = 0) {
  if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) return { targetX, targetY };
  // 好球帶外的部分（公尺）
  const overX = (targetX - clampUnit(targetX)) * ZONE_HALF_WIDTH;
  const overY = (targetY - clampUnit(targetY)) * ZONE_HALF_HEIGHT;
  const distance = Math.hypot(overX, overY);
  // 先限制離好球帶的距離；容許浮點誤差，已經限制過的值再限制一次才不會變
  const scale = distance > SWING_REACH + 1e-9 ? SWING_REACH / distance : 1;
  let x = scale === 1 ? targetX : clampUnit(targetX) + (overX * scale) / ZONE_HALF_WIDTH;
  let y = scale === 1 ? targetY : clampUnit(targetY) + (overY * scale) / ZONE_HALF_HEIGHT;

  const center = getStanceShift(stance);
  const minX = (center - SWING_HALF_WIDTH) / ZONE_HALF_WIDTH;
  const maxX = (center + SWING_HALF_WIDTH) / ZONE_HALF_WIDTH;
  if (x < minX - 1e-9 || x > maxX + 1e-9) {
    // 超出站位的寬度：停在那一側的邊上，高低再限制在這條邊上離好球帶不超過 SWING_REACH 的範圍
    x = clamp(x, minX, maxX);
    const maxY = 1 + Math.sqrt(SWING_REACH ** 2 - ((x - clampUnit(x)) * ZONE_HALF_WIDTH) ** 2) / ZONE_HALF_HEIGHT;
    y = clamp(targetY, -maxY, maxY);
  }
  return { targetX: x, targetY: y };
}
