// client/src/scene/fieldView.js
// 球場鏡頭的參數，以及大字要避開球的位置（純函式，不碰 DOM，可直接以 node 執行）。
import * as THREE from 'three';
import { FIELD, FIELDERS } from './battedBall.js';

// 球打出去後兩端共用的固定鏡頭：架在本壘後上方，一次看到本壘、整面牆與全壘打落點。
// 位置與角度要讓最遠的全壘打落在記分板（下緣約 72 像素）下方，以最矮的 600px 視窗為準。
export const FIELD_VIEW = {
  position: [0, 40, 24],
  lookAt: [0, 0, -36],
  fov: 54,
  // near 不能太小：地面、守備圈與界外線只差 1 公分，深度精度不足會閃爍
  near: 5,
  far: 300,
};

/** 球場鏡頭上的球畫得比實際大（半徑，公尺），否則只有一兩個像素 */
export const FIELD_BALL_RADIUS = 0.6;

/** 守備員的身高（公尺） */
export const FIELDER_HEIGHT = 1.85;

/** 世界座標在球場鏡頭畫面上的像素座標 */
export function worldToScreen(point, { width, height }) {
  const camera = new THREE.PerspectiveCamera(FIELD_VIEW.fov, width / height, FIELD_VIEW.near, FIELD_VIEW.far);
  camera.position.set(...FIELD_VIEW.position);
  camera.lookAt(...FIELD_VIEW.lookAt);
  camera.updateMatrixWorld();
  const ndc = new THREE.Vector3(...point).project(camera);
  return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
}

const BANNER_TOP = 0.32;
const BANNER_TOP_LOW = 0.71; // 投手丘與本壘之間

/**
 * 大字的上緣（占畫面高度的比例）。球停在外野時改放到內野，才不會蓋住落點與守備圈。
 * @param {{ outcome: string, play?: { by: string | null } }} result
 */
export function getBannerTop({ outcome, play }) {
  if (!play) return BANNER_TOP;
  const isByOutfielder = FIELDERS.some(({ id, dist }) => id === play.by && dist > FIELD.infield);
  return outcome === 'hit' || outcome === 'home_run' || isByOutfielder ? BANNER_TOP_LOW : BANNER_TOP;
}
