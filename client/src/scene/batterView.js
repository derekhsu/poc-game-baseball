// client/src/scene/batterView.js
// 打者鏡頭的參數，以及畫面座標與好球帶座標的換算（純函式，不碰 DOM，可直接以 node 執行）。
import * as THREE from 'three';
import { clampSwingTarget, getSwingZone } from './hitZone.js';
import { STRIKE_ZONE, getArrivalPoint, worldXToTargetX, worldYToTargetY } from './strikeZone.js';

// 打者視角：架在本壘正後方偏高處，面向投手丘（-z 方向），+x 維持在畫面右側。
// 拉遠並用長焦：視角越寬，投手相對好球帶就越小；拉遠後投手剛好落在好球帶上緣之上，兩者互不遮擋。
// 略偏右側，讓站在左邊的打者與偏左的來球在畫面上分開。
// lookAt 的高度讓好球帶落在上方記分板與下方操作面板之間（以最矮的 600px 視窗為準）。
export const BATTER_VIEW = {
  position: [0.75, 2.55, 10],
  lookAt: [0.1, 0.98, 0],
  fov: 22.5,
};

/**
 * 量自 pitcher.fbx：整段投球動作中，打者鏡頭畫面上最右的是跨步後的左手（世界座標）。
 * 聊天放右側時寬度收到這裡（chat.js 的 CHAT_PLACES.right，測試比對），換投球動畫時要重新量。
 */
export const PITCHER_REACH_RIGHT = [0.85, 0.92, -17.62];

const ARRIVAL_PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), -STRIKE_ZONE.z);

function createCamera(width, height) {
  const camera = new THREE.PerspectiveCamera(BATTER_VIEW.fov, width / height);
  camera.position.set(...BATTER_VIEW.position);
  camera.lookAt(...BATTER_VIEW.lookAt);
  camera.updateMatrixWorld();
  return camera;
}

/** 畫面座標的視線與球抵達平面的交點；畫面沒有大小或視線碰不到平面時為 null */
function screenToArrivalPlane(camera, { x, y }, { width, height }) {
  const pointer = new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2);
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(pointer, camera);
  return raycaster.ray.intersectPlane(ARRIVAL_PLANE, new THREE.Vector3());
}

function projectPoint(camera, point, { width, height }) {
  const ndc = new THREE.Vector3(...point).project(camera);
  return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
}

/**
 * 游標指到的落點：球抵達這個位置時，球心就在游標的正下方。
 * @param {{ x: number, y: number }} cursor 相對於遊戲畫面左上角的像素座標
 * @param {{ width: number, height: number }} size 遊戲畫面的像素大小
 * @param {number} [stance] 打者的站位
 * @returns {{ targetX: number, targetY: number } | null} 可以超出 [-1, 1]，但限制在揮得到的範圍內（見 clampSwingTarget）；
 *   算不出有限數字時為 null
 */
export function screenToTarget(cursor, size, stance = 0) {
  if (!(size.width > 0 && size.height > 0)) return null;
  const point = screenToArrivalPlane(createCamera(size.width, size.height), cursor, size);
  if (!point) return null;
  const targetX = worldXToTargetX(point.x);
  const targetY = worldYToTargetY(point.y);
  return Number.isFinite(targetX) && Number.isFinite(targetY) ? clampSwingTarget({ targetX, targetY }, stance) : null;
}

/** 世界座標在打者鏡頭畫面上的像素座標 */
export function worldToScreen(point, size) {
  return projectPoint(createCamera(size.width, size.height), point, size);
}

/** 球抵達 (targetX, targetY) 時，球心在遊戲畫面上的像素座標 */
export function targetToScreen(targetX, targetY, size) {
  return projectPoint(createCamera(size.width, size.height), getArrivalPoint(targetX, targetY), size);
}

/**
 * 打擊框在游標位置的像素大小，等於伺服器判定打進場內的範圍；算不出來時為 null。
 * @param {number} power 蓄力 0–1，越大框越小
 * @returns {{ width: number, height: number } | null}
 */
export function getHitBox(cursor, size, power) {
  if (!(size.width > 0 && size.height > 0)) return null;
  const camera = createCamera(size.width, size.height);
  const point = screenToArrivalPlane(camera, cursor, size);
  if (!point) return null;
  const { hitX, hitY } = getSwingZone(power);
  const reachX = hitX * STRIKE_ZONE.halfWidth;
  const reachY = hitY * STRIKE_ZONE.halfHeight;
  const toScreen = (x, y) => projectPoint(camera, [x, y, point.z], size);
  return {
    width: toScreen(point.x + reachX, point.y).x - toScreen(point.x - reachX, point.y).x,
    height: toScreen(point.x, point.y - reachY).y - toScreen(point.x, point.y + reachY).y,
  };
}
