// client/src/scene/fieldView.js
// 球場鏡頭的參數，以及大字要避開球的位置（純函式，不碰 DOM，可直接以 node 執行）。
import * as THREE from 'three';
import { getBattedPosition } from './battedBall.js';

// 球打出去後兩端共用的鏡頭：架在本壘後方不高的位置，才看得出球飛多高。位置不動，只轉向跟著球，
// 所以一定是「路徑與時間」的函式，投打兩端與觀戰看到的相同。
export const FIELD_VIEW = {
  position: [0, 12, 24],
  lookAt: [0, 12 - 84 * Math.tan((6 * Math.PI) / 180), -60], // 不跟球時的方向：往下 6 度
  fov: 50,
  // near 不能太小：地面、守備圈與界外線只差 1 公分，深度精度不足會閃爍
  near: 5,
  far: 300,
};

/** 球場鏡頭上的球畫得比實際大（半徑，公尺），否則只有一兩個像素 */
export const FIELD_BALL_RADIUS = 0.45;

const SHADOW_MIN = 0.6; // 影子半徑（公尺），比球大：鏡頭低、地面斜看時影子很扁
const SHADOW_PER_M = 0.022; // 離鏡頭每公尺放大這麼多，50 公尺外也看得到落點

/** 地面 [x, z] 處的影子半徑 */
export function getShadowRadius([x, z]) {
  return Math.max(SHADOW_PER_M * Math.hypot(x - FIELD_VIEW.position[0], z - FIELD_VIEW.position[2]), SHADOW_MIN);
}

/** 守備員的身高（公尺） */
export const FIELDER_HEIGHT = 1.85;

const BASE_PITCH = -6; // 不跟球時往下看的角度
const RAD = Math.PI / 180;
const SMOOTH_SEC = 0.7; // 跟球時取前後這麼多秒的平均位置，轉動才不會有稜角
const SMOOTH_STEPS = 12;
const TILT = 0.6; // 球比 TILT_FROM 高時，鏡頭抬起超出量的這個比例
const TILT_FROM = -3; // 度
const PAN = 0.4; // 飛得高的球，鏡頭往球的方向轉這個比例
const PAN_EDGE = 26; // 球偏離中線超過這個角度（界外球），超出的部分一定要跟上

// 由 0 平滑地接到斜率 1 的直線，width 是轉彎的範圍
const ramp = (x, width) => (x <= 0 ? 0 : x < width ? (x * x) / (2 * width) : x - width / 2);

// 前後 SMOOTH_SEC 秒內的加權平均位置（三角形權重）；整條路徑事先就知道，不必逐格累加
function smoothBall(play, t) {
  const sum = [0, 0, 0];
  let total = 0;
  for (let i = -SMOOTH_STEPS + 1; i < SMOOTH_STEPS; i += 1) {
    const weight = SMOOTH_STEPS - Math.abs(i);
    getBattedPosition(play, t + (i * SMOOTH_SEC) / SMOOTH_STEPS).forEach((value, axis) => { sum[axis] += value * weight; });
    total += weight;
  }
  return sum.map((value) => value / total);
}

/**
 * 球離棒 t 秒時的球場鏡頭。
 * @param {object} play hit:result 的 play
 * @returns {{ position: number[], lookAt: number[], fov: number, near: number, far: number }}
 */
export function getFieldView(play, t) {
  const [cx, cy, cz] = FIELD_VIEW.position;
  const [x, y, z] = smoothBall(play, t);
  const ahead = cz - z;
  const ballYaw = Math.atan2(x - cx, ahead) / RAD;
  const ballPitch = Math.atan2(y - cy, Math.hypot(x - cx, ahead)) / RAD;

  const pitch = BASE_PITCH + TILT * ramp(ballPitch - TILT_FROM, 4);
  // 高度越高才越往球的方向轉：滾地球不轉，畫面才不會晃
  const lift = Math.min(Math.max((y - 2.5) / 8, 0), 1);
  const follow = PAN * lift * lift * (3 - 2 * lift);
  const beyond = Math.sign(ballYaw) * ramp(Math.abs(ballYaw) - PAN_EDGE, 8);
  const yaw = follow * ballYaw + (1 - follow) * beyond;

  const reach = 84;
  return {
    ...FIELD_VIEW,
    lookAt: [
      cx + reach * Math.sin(yaw * RAD),
      cy + reach * Math.tan(pitch * RAD),
      cz - reach * Math.cos(yaw * RAD),
    ],
  };
}

/** 世界座標在球場鏡頭畫面上的像素座標；view 是 getFieldView 的結果，省略為不跟球時的畫面 */
export function worldToScreen(point, { width, height }, view = FIELD_VIEW) {
  const camera = new THREE.PerspectiveCamera(view.fov, width / height, view.near, view.far);
  camera.position.set(...view.position);
  camera.lookAt(...view.lookAt);
  camera.updateMatrixWorld();
  const ndc = new THREE.Vector3(...point).project(camera);
  return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
}

// 鏡頭放低後，畫面上方是天空，球落地時都在地平線以下
const BANNER_TOP = 0.15;

/**
 * 大字的上緣（占畫面高度的比例）。球飛出去時放在天空，才不會蓋住落點與守備圈。
 * @param {{ outcome: string, play?: object }} result
 */
export function getBannerTop({ play }) {
  return play ? BANNER_TOP : 0.32;
}
