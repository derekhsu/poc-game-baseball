// client/src/scene/battedBall.js
// 打出去的球與球場尺寸（純函式，不引用任何檔案）。結果由伺服器判定，這裡只依 play 畫出同一條路徑。
// 球場、守備員與兩個加速度是伺服器 battedBall.js 的副本；伺服器測試會匯入這個檔案比對，兩邊要一起改。
// 單位為公尺與度：本壘在原點，中外野朝 -z，角度為負在左外野（-x）。

export const FIELD = {
  foulAngle: 45, // 界外線與中線的夾角
  fence: 75, // 全壘打牆：以本壘為圓心的圓弧
  fenceHeight: 2.5,
  infield: 30, // 球停在這個距離內就是出局
};

// dist 為離本壘的距離，r 為守備半徑
export const FIELDERS = [
  { id: '3B', angle: -34, dist: 27, r: 3.2 },
  { id: 'SS', angle: -13, dist: 29, r: 3.2 },
  { id: '2B', angle: 13, dist: 29, r: 3.2 },
  { id: '1B', angle: 34, dist: 27, r: 3.2 },
  { id: 'LF', angle: -35, dist: 56, r: 9.5 },
  { id: 'CF', angle: -14, dist: 60, r: 9.5 },
  { id: 'RF', angle: 22, dist: 56, r: 9.5 },
];

const GRAVITY = 25; // 刻意比真實大，飛行時間才不會太長
const ROLL_DECEL = 10;
const RAD = Math.PI / 180;

/**
 * 球場上的點：由方向與離本壘的距離換算成世界座標。
 * @returns {[number, number]} [x, z]
 */
export function getFieldPoint(angle, dist) {
  return [Math.sin(angle * RAD) * dist, -Math.cos(angle * RAD) * dist];
}

/**
 * 球離棒 t 秒後的位置；停下後不再移動，終點就是伺服器判定的落點。
 * @param {object} play hit:result 的 play
 * @param {number} t 離棒後的秒數
 * @returns {[number, number, number]} 世界座標
 */
export function getBattedPosition(play, t) {
  const air = Math.min(Math.max(t, 0), play.airSec);
  const roll = Math.min(Math.max(t - play.airSec, 0), play.rollSec);
  const vy = play.speed * Math.sin(play.angle * RAD);
  const vh = play.speed * Math.cos(play.angle * RAD);
  const dist = vh * air + play.rollSpeed * roll - (ROLL_DECEL * roll * roll) / 2;
  const y = play.height + vy * air - (GRAVITY * air * air) / 2;
  const [x, z] = getFieldPoint(play.direction, dist);
  return [x, Math.max(y, 0), z];
}
