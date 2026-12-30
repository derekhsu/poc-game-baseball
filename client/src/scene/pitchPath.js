// client/src/scene/pitchPath.js
// 球路純函式：由球種、落點、力道與時間算出球的位置。球、軌跡與自動判定都從這裡取值。
// 不引用 three，也不使用亂數，所以投打兩端算出來相同，並可用 node 直接測試。
// 座標為世界座標（公尺）：-x 是右投手的投球手側，+x 是手套側（打者畫面的右側）。
import { RELEASE_POINT, getSecondsSinceRelease } from './pitchTiming.js';
import { STRIKE_ZONE, getArrivalPoint } from './strikeZone.js';

/** 過本壘後減速停在捕手接球的位置：往捕手方向最多再走這段距離（公尺） */
export const PASS_THROUGH_M = 0.8;

/** 球抵達本壘後，再等這段時間（毫秒）仍未揮棒就自動判定 */
export const NO_SWING_GRACE_MS = 300;

const TIMING_UNIT_MS = 250; // timing 差 1 代表的毫秒數

/**
 * 各球種的參數。鍵的順序就是選單的 1–8；增減球種時要一併改伺服器的 PITCH_TYPES。
 * slow / fast：力道 0 與 1 的飛行時間（秒）；arc：拋物弧，途中最高比直線高 arc / 4（公尺）
 * breakX / breakY：相對「起初看似要去的地方」的總位移（公尺）；late：越大越晚才變化
 * brake：前快後慢的程度，0 為等速；wobbleX / wobbleY：飄移幅度（公尺）
 */
export const PITCHES = {
  fastball: { slow: 0.85, fast: 0.65, arc: 0.5, breakX: 0, breakY: 0, late: 2, brake: 0, wobbleX: 0, wobbleY: 0 },
  sinker: { slow: 0.9, fast: 0.7, arc: 0.5, breakX: -0.28, breakY: -0.2, late: 3, brake: 0, wobbleX: 0, wobbleY: 0 },
  cutter: { slow: 0.9, fast: 0.7, arc: 0.5, breakX: 0.22, breakY: -0.05, late: 4, brake: 0, wobbleX: 0, wobbleY: 0 },
  slider: { slow: 1.0, fast: 0.8, arc: 0.6, breakX: 0.5, breakY: -0.15, late: 3.5, brake: 0, wobbleX: 0, wobbleY: 0 },
  forkball: { slow: 1.0, fast: 0.8, arc: 0.5, breakX: 0, breakY: -0.55, late: 4.5, brake: 0, wobbleX: 0, wobbleY: 0 },
  changeup: { slow: 1.15, fast: 0.95, arc: 0.6, breakX: -0.12, breakY: -0.22, late: 3.5, brake: 0.3, wobbleX: 0, wobbleY: 0 },
  curveball: { slow: 1.25, fast: 1.05, arc: 1.6, breakX: 0.15, breakY: -0.5, late: 2.5, brake: 0, wobbleX: 0, wobbleY: 0 },
  knuckleball: { slow: 1.45, fast: 1.2, arc: 0.6, breakX: 0, breakY: 0, late: 2, brake: 0, wobbleX: 0.1, wobbleY: 0.04 },
};

const DEFAULT_SPEED = 0.5;
const END_STEP = 1e-4; // 估計末速方向時往回取的路徑進度

// 伺服器會擋掉不合法的球種與力道，這裡仍保留後備：查不到的球種當直球，丟例外會讓打者送不出回應，雙方卡住
function getParams(pitchType) {
  return typeof pitchType === 'string' && Object.hasOwn(PITCHES, pitchType) ? PITCHES[pitchType] : PITCHES.fastball;
}

function getSpeed(speed) {
  return Number.isFinite(speed) ? Math.min(Math.max(speed, 0), 1) : DEFAULT_SPEED;
}

/** 從離手到抵達落點的秒數 */
export function getFlightTime({ pitchType, speed }) {
  const { slow, fast } = getParams(pitchType);
  return slow + (fast - slow) * getSpeed(speed);
}

// 路徑進度 s（0 離手、1 抵達）→ 位置。每一項修正在兩端都是 0，所以一定抵達落點
function getPointAt(params, end, wobblePhase, s) {
  const bend = s ** params.late - s;
  const lift = params.arc * s * (1 - s);
  const wobble = (256 / 27) * s ** 3 * (1 - s); // 最大值為 1，偏向尾段
  const angle = 3 * Math.PI * s + wobblePhase;
  const [startX, startY, startZ] = RELEASE_POINT;
  return [
    startX + (end[0] - startX) * s + params.breakX * bend + params.wobbleX * wobble * Math.sin(angle),
    startY + (end[1] - startY) * s + params.breakY * bend + lift + params.wobbleY * wobble * Math.cos(angle),
    startZ + (end[2] - startZ) * s,
  ];
}

/**
 * 把離手後的秒數換成「照末速飛」的秒數：抵達本壘前相同；之後指數衰減，往捕手方向的距離為
 * D × (1 − e^(−v·t / D))，速度從末速平滑降到 0。位置與轉動共用，球停住時也不再轉。
 * @returns {number} 最多是飛行時間加上 D / v
 */
export function getCaughtTime(pitch, t) {
  const flight = getFlightTime(pitch);
  if (t <= flight) return t;
  const { brake } = getParams(pitch.pitchType);
  // z 沒有任何彎曲或飄移項，抵達時的 z 向末速可以直接算
  const speedZ = ((STRIKE_ZONE.z - RELEASE_POINT[2]) * (1 - brake)) / flight;
  const stopSec = PASS_THROUGH_M / speedZ;
  return flight + stopSec * (1 - Math.exp(-(t - flight) / stopSec));
}

/**
 * 球在離手後 t 秒的位置；超過飛行時間後沿末速方向減速，停在捕手接球的位置。
 * @param {{ pitchType: string, targetX: number, targetY: number, speed: number }} pitch
 * @param {number} t 離手後的秒數，小於 0 視為 0
 * @returns {[number, number, number]} 世界座標
 */
export function getPitchPosition(pitch, t) {
  const params = getParams(pitch.pitchType);
  const end = getArrivalPoint(pitch.targetX, pitch.targetY);
  // 蝴蝶球的飄移相位由力道與落點推得，不必多送欄位
  const wobblePhase = (getSpeed(pitch.speed) * 997 + pitch.targetX * 0.37 + pitch.targetY * 0.61) * Math.PI * 2;
  const u = Math.max(getCaughtTime(pitch, t), 0) / getFlightTime(pitch);
  if (u < 1) return getPointAt(params, end, wobblePhase, u + params.brake * u * (1 - u));
  const before = getPointAt(params, end, wobblePhase, 1 - END_STEP);
  const overshoot = ((u - 1) * (1 - params.brake)) / END_STEP;
  return end.map((value, i) => value + (value - before[i]) * overshoot);
}

/**
 * 畫面上投來的球的位置；還在投手手上（t < 0）時為 null。
 * 手上的球只在 t < 0 時顯示，兩者用同一個 t 就不會同時出現或同時消失。
 * 過本壘後不收起，由呼叫端在結果回來時換掉或移除。
 */
export function getFlyingPosition(pitch, t) {
  return t < 0 ? null : getPitchPosition(pitch, t);
}

// 球抵達本壘前還有幾毫秒，抵達後為負
function getMsUntilArrival(pitch, now) {
  return (getFlightTime(pitch) - getSecondsSinceRelease(pitch.startedAt ?? now, now)) * 1000;
}

/**
 * 揮棒時機：1 為球抵達的瞬間，小於 1 太早、大於 1 太晚，每 0.25 秒為 1。
 * @param {object} pitch store 的 incomingPitch
 * @param {number} clickedAt 點擊事件的 timeStamp（與 performance.now() 同一個時鐘）
 * @returns {number} 0–2
 */
export function getSwingTiming(pitch, clickedAt) {
  return Math.min(Math.max(1 - getMsUntilArrival(pitch, clickedAt) / TIMING_UNIT_MS, 0), 2);
}

/** 距離球抵達本壘還有幾毫秒，已抵達為 0；揮棒等到這時才送出，球才不會在半空中消失 */
export function getArrivalDelay(pitch, now) {
  return Math.max(getMsUntilArrival(pitch, now), 0);
}

/**
 * 距離自動判定「沒揮棒」還有幾毫秒，已過期為 0。
 * @param {object} pitch store 的 incomingPitch
 * @param {number} now performance.now()
 */
export function getNoSwingDelay(pitch, now) {
  return Math.max(getMsUntilArrival(pitch, now) + NO_SWING_GRACE_MS, 0);
}
