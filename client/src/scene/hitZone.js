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
