// client/src/scene/ballSpin.js
// 球的轉動（純函式，不碰 DOM）：轉軸與角度只由球路與時間決定，兩端與觀戰相同，不逐格累加、不用亂數。
// 畫面每秒只有 60 格，照真實轉速（每秒 30 多圈）會亂閃或倒轉，所以放慢顯示，只保留快慢的相對關係。
import { FIELD, getBattedPosition } from './battedBall.js';
import { FIELD_BALL_RADIUS } from './fieldView.js';
import { getCaughtTime, getFlightTime } from './pitchPath.js';

/** 每一格最多轉這麼多（弧度） */
export const MAX_STEP_RAD = Math.PI / 6;
const MAX_RAD_PER_SEC = MAX_STEP_RAD * 60; // 每秒 5 圈

const unit = (x, y, z) => [x, y, z].map((value) => value / Math.hypot(x, y, z));

/**
 * 各球種的轉軸與每秒顯示的圈數（真實轉速約乘 1/8）。投球往 +z 飛，馬格努斯力 ∝ ω × v：
 * 軸朝 -x 是後旋、+x 是上旋、+y 往手套側（+x）偏、-y 往投手側偏，z 分量是螺旋。
 * 目前只有右投；左投要把軸鏡射成 [x, -y, -z]。
 */
export const PITCH_SPINS = {
  fastball: { axis: unit(-1, 0, 0), rps: 4.6 },
  sinker: { axis: unit(-0.6, -0.8, 0), rps: 4.2 },
  cutter: { axis: unit(-0.6, 0.6, 0.5), rps: 4.8 },
  slider: { axis: unit(-0.15, 0.75, 0.65), rps: 4.8 },
  forkball: { axis: unit(-1, 0, 0), rps: 1.8 },
  changeup: { axis: unit(-0.65, -0.75, 0), rps: 3.2 },
  curveball: { axis: unit(1, 0.25, 0), rps: 5 },
  knuckleball: { axis: unit(-0.5, 0.5, 0.7), turns: 0.5 }, // 幾乎不轉：整段飛行約半圈
};

const DEFAULT_RPM = 1800; // 舊伺服器的 play 沒有 spin，當一般後旋
const FULL_RPM = 3300; // 打出去的球轉到這麼快時，顯示轉速到上限
const SAMPLE_SEC = 0.05;
const WALL_FOOT = FIELD.fence - 0.5; // 打到牆的球停在這裡（伺服器的 BAT.wallGap）

/**
 * 投球離手後 t 秒的轉動；還沒離手時角度為 0，過本壘後跟著球減速到停。
 * @returns {{ axis: number[], angle: number }} 世界座標的轉軸與角度（弧度，右手定則）
 */
export function getPitchSpin(pitch, t) {
  const { axis, rps, turns } = Object.hasOwn(PITCH_SPINS, pitch.pitchType) ? PITCH_SPINS[pitch.pitchType] : PITCH_SPINS.fastball;
  const perSec = turns ? turns / getFlightTime(pitch) : rps;
  return { axis, angle: Math.min(perSec * Math.PI * 2, MAX_RAD_PER_SEC) * Math.max(getCaughtTime(pitch, t), 0) };
}

const distanceAt = (play, t) => {
  const [x, , z] = getBattedPosition(play, t);
  return Math.hypot(x, z);
};

// 落地前依後旋轉到什麼時候。還沒落地就撞牆的球，撞上牆就不轉了（之後沿牆落下）
const flightEnds = new WeakMap();

function getFlightSpinSec(play) {
  let sec = flightEnds.get(play);
  if (sec === undefined) {
    sec = play.airSec;
    if (Math.abs(distanceAt(play, play.airSec) - WALL_FOOT) < 0.02) {
      let low = 0;
      for (let i = 0; i < 30; i += 1) {
        const mid = (low + sec) / 2;
        if (distanceAt(play, mid) < WALL_FOOT - 0.01) low = mid;
        else sec = mid;
      }
    }
    flightEnds.set(play, sec);
  }
  return sec;
}

// 每個 play 只算一次：落地後每隔 SAMPLE_SEC 的滾動角度。角度跟著水平移動距離走，太快時壓到上限
const rolls = new WeakMap();

function getRollAngles(play) {
  let angles = rolls.get(play);
  if (!angles) {
    angles = [0];
    let previous = distanceAt(play, play.airSec);
    for (let i = 1; (i - 1) * SAMPLE_SEC < play.rollSec; i += 1) {
      const distance = distanceAt(play, play.airSec + i * SAMPLE_SEC);
      const step = Math.min(Math.max(distance - previous, 0) / FIELD_BALL_RADIUS, MAX_RAD_PER_SEC * SAMPLE_SEC);
      angles.push(angles[i - 1] + step);
      previous = distance;
    }
    rolls.set(play, angles);
  }
  return angles;
}

/**
 * 打出去的球離棒 t 秒後的轉動。第一次落地前照後旋或上旋，之後往前滾：球停就停、撞牆就停。
 * @returns {{ axis: number[], angle: number, from?: { axis: number[], angle: number } }}
 *   from 是落地當時的轉動，要先套用它再套用滾動，角度才不會跳
 */
export function getBattedSpin(play, t) {
  const rad = (play.direction * Math.PI) / 180;
  const back = [Math.cos(rad), 0, Math.sin(rad)]; // 飛行方向的右側：繞它正轉是後旋
  const rpm = Number.isFinite(play.spin) ? play.spin : DEFAULT_RPM;
  const perSec = (rpm / FULL_RPM) * MAX_RAD_PER_SEC;
  const flying = Math.min(Math.max(t, 0), getFlightSpinSec(play));
  const flight = { axis: back, angle: Math.min(Math.max(perSec, -MAX_RAD_PER_SEC), MAX_RAD_PER_SEC) * flying };
  if (t <= play.airSec || play.rollSec <= 0) return flight;

  const angles = getRollAngles(play);
  const at = Math.min(t - play.airSec, play.rollSec) / SAMPLE_SEC;
  const low = Math.min(Math.floor(at), angles.length - 2);
  const angle = angles[low] + (angles[low + 1] - angles[low]) * Math.min(at - low, 1);
  return { axis: back.map((value) => 0 - value), angle, from: flight };
}

/**
 * 把轉動寫進 three.js 的四元數。
 * @param {{ setFromAxisAngle: Function, multiply: Function, clone: Function }} quaternion
 */
export function applySpin(quaternion, { axis, angle, from }) {
  const [x, y, z] = axis;
  quaternion.setFromAxisAngle({ x, y, z }, angle);
  if (from) quaternion.multiply(applySpin(quaternion.clone(), from));
  return quaternion;
}
