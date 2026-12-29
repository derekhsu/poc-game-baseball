// client/src/scene/battedBall.js
// 打出去的球與球場尺寸（純函式，不引用任何檔案）。結果與路徑由伺服器算好，這裡只照 play.path 內插。
// 球場與守備員是伺服器 battedBall.js 的副本；伺服器測試會匯入這個檔案比對，兩邊要一起改。
// 單位為公尺與度：本壘在原點，中外野朝 -z，角度為負在左外野（-x）。

export const FIELD = {
  foulAngle: 45, // 界外線與中線的夾角
  fence: 75, // 全壘打牆：以本壘為圓心的圓弧
  fenceHeight: 2.5,
  infield: 30, // 球停在這個距離內就是出局
};

// dist 為離本壘的距離，r 為守備半徑
export const FIELDERS = [
  { id: '3B', angle: -34, dist: 27, r: 3.5 },
  { id: 'SS', angle: -13, dist: 29, r: 3.5 },
  { id: '2B', angle: 13, dist: 29, r: 3.5 },
  { id: '1B', angle: 34, dist: 27, r: 3.5 },
  { id: 'LF', angle: -35, dist: 56, r: 8.5 },
  { id: 'CF', angle: -14, dist: 60, r: 8.5 },
  { id: 'RF', angle: 22, dist: 56, r: 8.5 },
];

const SAMPLE_MS = 50; // path 的取樣間隔（毫秒），與伺服器相同
// 以下兩個只用來畫沒有 path 的舊伺服器送來的球（部署時新網頁配舊伺服器）
const LEGACY_GRAVITY = 25;
const LEGACY_ROLL_DECEL = 10;
const RAD = Math.PI / 180;

/**
 * 球場上的點：由方向與離本壘的距離換算成世界座標。
 * @returns {[number, number]} [x, z]
 */
export function getFieldPoint(angle, dist) {
  return [Math.sin(angle * RAD) * dist, -Math.cos(angle * RAD) * dist];
}

// 每個 play 只整理一次：取樣點加上節點，依時間排好的 [秒, 距離, 高度]
const paths = new WeakMap();

function getPoints(play) {
  let points = paths.get(play);
  if (!points) {
    const { d, y, knots } = play.path;
    points = [
      // 與節點用同一種換算（毫秒 ÷ 1000），同一時刻的兩點才會排在一起，終點一定在最後
      ...d.map((dist, i) => [(i * SAMPLE_MS) / 1000, dist / 100, y[i] / 100]),
      ...knots.map(([ms, dist, height]) => [ms / 1000, dist / 100, height / 100]),
    ].sort((a, b) => a[0] - b[0]);
    paths.set(play, points);
  }
  return points;
}

// t 秒時的距離與高度；超出路徑的時間停在兩端
function samplePath(play, t) {
  const points = getPoints(play);
  let low = 0;
  let high = points.length - 1;
  if (t >= points[high][0]) return [points[high][1], points[high][2]];
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (points[mid][0] <= t) low = mid;
    else high = mid;
  }
  const [a, b] = [points[low], points[high]];
  const ratio = Math.min(Math.max((t - a[0]) / (b[0] - a[0] || 1), 0), 1);
  return [a[1] + (b[1] - a[1]) * ratio, a[2] + (b[2] - a[2]) * ratio];
}

// 舊伺服器沒有 path：依當時的公式（拋物線加滾動）算
function legacyPath(play, t) {
  const air = Math.min(Math.max(t, 0), play.airSec);
  const roll = Math.min(Math.max(t - play.airSec, 0), play.rollSec);
  const vy = play.speed * Math.sin(play.angle * RAD);
  const vh = play.speed * Math.cos(play.angle * RAD);
  const dist = vh * air + play.rollSpeed * roll - (LEGACY_ROLL_DECEL * roll * roll) / 2;
  return [dist, Math.max(play.height + vy * air - (LEGACY_GRAVITY * air * air) / 2, 0)];
}

/**
 * 球離棒 t 秒後的位置；停下後不再移動，終點就是伺服器判定的落點。
 * @param {object} play hit:result 的 play
 * @param {number} t 離棒後的秒數
 * @returns {[number, number, number]} 世界座標
 */
export function getBattedPosition(play, t) {
  const [dist, y] = (play.path ? samplePath : legacyPath)(play, Math.max(t, 0));
  const [x, z] = getFieldPoint(play.direction, dist);
  return [x, y, z];
}
