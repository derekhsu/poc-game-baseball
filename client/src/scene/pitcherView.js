// client/src/scene/pitcherView.js
// 投手鏡頭的參數，以及畫面座標與落點的換算（純函式，不碰 DOM，可直接以 node 執行）。
import * as THREE from 'three';
import { STRIKE_ZONE, getArrivalPoint, worldXToTargetX, worldYToTargetY } from './strikeZone.js';

const DISTANCE_M = 120;
const SIDE_ANGLE = (5 * Math.PI) / 180;

// 轉播式的中外野鏡頭：離本壘 120 公尺，往左外野（-x）偏 5 度，用長焦看向本壘。
// 距離遠，投手與打者的大小才接近；偏一側，投手才不會擋住好球帶。鏡頭朝 +z，所以 +x 在畫面左側。
// 選落點、投球、看球飛行都用這一個鏡頭。
export const PITCHER_VIEW = {
  position: [-Math.sin(SIDE_ANGLE) * DISTANCE_M, 9.5, -Math.cos(SIDE_ANGLE) * DISTANCE_M],
  lookAt: [0.55, 0.62, 0],
  fov: 2.35,
  // 最近的東西（投手丘前緣）約在 98 公尺外。near 太小時深度精度不足，相近的地面會閃爍
  near: 60,
  far: 200,
};

/** 落點離好球帶中心的上限（targetX / targetY），即框外最多 0.18 公尺（左右）與 0.21 公尺（高低） */
export const TARGET_LIMIT = 1.6;

export const BALL_RADIUS_M = 0.075; // 與 Ball.jsx 的球相同

const ARRIVAL_PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), -STRIKE_ZONE.z);

function createCamera(width, height) {
  const { position, lookAt, fov, near, far } = PITCHER_VIEW;
  const camera = new THREE.PerspectiveCamera(fov, width / height, near, far);
  camera.position.set(...position);
  camera.lookAt(...lookAt);
  camera.updateMatrixWorld();
  return camera;
}

/** 世界座標在遊戲畫面上的像素座標 */
export function worldToScreen(point, { width, height }) {
  const ndc = new THREE.Vector3(...point).project(createCamera(width, height));
  return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
}

/**
 * 游標指到的落點，可以超出可選範圍；算不出有限數字時為 null。
 * @param {{ x: number, y: number }} cursor 相對於遊戲畫面左上角的像素座標
 * @param {{ width: number, height: number }} size 遊戲畫面的像素大小
 * @returns {{ targetX: number, targetY: number } | null}
 */
export function screenToTarget(cursor, size) {
  if (!(size.width > 0 && size.height > 0)) return null;
  const pointer = new THREE.Vector2((cursor.x / size.width) * 2 - 1, 1 - (cursor.y / size.height) * 2);
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(pointer, createCamera(size.width, size.height));
  const point = raycaster.ray.intersectPlane(ARRIVAL_PLANE, new THREE.Vector3());
  if (!point) return null;
  const targetX = worldXToTargetX(point.x);
  const targetY = worldYToTargetY(point.y);
  return Number.isFinite(targetX) && Number.isFinite(targetY) ? { targetX, targetY } : null;
}

// 限制在可選範圍內並取到 0.01；加 0 是為了把 -0 變成 0
function toSelectable(value) {
  return Math.round(Math.min(Math.max(value, -TARGET_LIMIT), TARGET_LIMIT) * 100) / 100 + 0;
}

/**
 * 投手在游標位置會選到的落點。虛影與送出的 pitch:throw 都用這個值，看到的就是投出去的。
 * inRange 為 false 表示游標在可選範圍外，落點停在邊緣。
 * @returns {{ targetX: number, targetY: number, inRange: boolean } | null}
 */
export function pickTarget(cursor, size) {
  const raw = screenToTarget(cursor, size);
  if (!raw) return null;
  return {
    targetX: toSelectable(raw.targetX),
    targetY: toSelectable(raw.targetY),
    inRange: Math.abs(raw.targetX) <= TARGET_LIMIT && Math.abs(raw.targetY) <= TARGET_LIMIT,
  };
}

/**
 * 球抵達落點時在遊戲畫面上的球心與半徑（像素）；畫面沒有大小時為 null。
 * @returns {{ x: number, y: number, radius: number } | null}
 */
export function targetToScreen(targetX, targetY, size) {
  if (!(size.width > 0 && size.height > 0)) return null;
  const [x, y, z] = getArrivalPoint(targetX, targetY);
  const center = worldToScreen([x, y, z], size);
  return { ...center, radius: center.y - worldToScreen([x, y + BALL_RADIUS_M, z], size).y };
}

/** 量自 pitcher.fbx：整段投球動畫中，骨頭在畫面上最右的是第 1.65 秒伸出的左手指尖（世界座標） */
export const PITCHER_REACH = [-0.65, 1.39, -17.87];

/** 操作面板的版面（像素）。面板底邊固定；高度上限由測試確認不會蓋住虛影 */
export const PANEL_LAYOUT = {
  bottom: 20,
  width: 380,
  maxHeight: 160, // 選球種時最高（兩排按鈕加「重選落點」）；選落點時只有一行提示，更矮
  gap: 16, // 與投手、畫面邊緣至少隔開的距離
};

/** 面板的左緣（像素）：盡量對齊本壘，會碰到投手時往右移，但不超出畫面 */
export function getPanelLeft(size) {
  const { width, gap } = PANEL_LAYOUT;
  const centered = worldToScreen([0, 0, STRIKE_ZONE.z], size).x - width / 2;
  const besidePitcher = worldToScreen(PITCHER_REACH, size).x + gap;
  return Math.min(Math.max(centered, besidePitcher), size.width - width - gap);
}
