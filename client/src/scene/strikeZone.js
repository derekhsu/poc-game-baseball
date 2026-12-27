// client/src/scene/strikeZone.js
// 好球帶的尺寸與球的落點。好球框、球路與打者瞄準都從這裡取值，改尺寸只改這一處。
// targetX / targetY 的 -1 與 1 對應框的邊緣；單位為公尺，世界座標。

export const STRIKE_ZONE = {
  halfWidth: 0.3,
  halfHeight: 0.35, // 離地 0.5 到 1.2 公尺，約膝蓋到胸口
  centerY: 0.85,
  z: 0.1, // 球抵達的平面，與本壘板同一深度
};

/**
 * 球抵達好球帶平面的位置。
 * @param {number} targetX 正規化座標，+1 為打者畫面的右緣
 * @param {number} targetY 正規化座標，+1 為上緣
 * @returns {[number, number, number]} 世界座標
 */
export function getArrivalPoint(targetX, targetY) {
  return [
    targetX * STRIKE_ZONE.halfWidth,
    STRIKE_ZONE.centerY + targetY * STRIKE_ZONE.halfHeight,
    STRIKE_ZONE.z,
  ];
}

/** 由世界 x 反推 targetX（getArrivalPoint 的反函式） */
export function worldXToTargetX(x) {
  return x / STRIKE_ZONE.halfWidth;
}

/** 由世界 y 反推 targetY（getArrivalPoint 的反函式） */
export function worldYToTargetY(y) {
  return (y - STRIKE_ZONE.centerY) / STRIKE_ZONE.halfHeight;
}
