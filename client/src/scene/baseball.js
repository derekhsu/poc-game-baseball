// client/src/scene/baseball.js
// 手上、投出去與打出去共用的棒球外觀：白球加一條封閉的深紅縫線。幾何體與材質整個頁面只建一次，不可釋放。
import * as THREE from 'three';

// 縫線曲線 x = a·cos θ + b·cos 3θ、y = a·sin θ − b·sin 3θ、z = 2√(ab)·sin 2θ，a + b = 1 時恰好貼在單位球面上
const SEAM_A = 0.68;
const SEAM_B = 1 - SEAM_A;
// 縫線的粗細（球半徑為 1）。比真實的粗很多：遠處的球只有幾個像素，細線會看不見或閃爍
const SEAM_WIDTH = 0.1;
const SEAM_LIFT = 0.97; // 中心線略低於球面，只露出一部分，球整體仍是白的

/** 縫線上 u（0 到 1，繞一圈）的點，在單位球面上 */
export function getSeamPoint(u) {
  const t = u * Math.PI * 2;
  return [
    SEAM_A * Math.cos(t) + SEAM_B * Math.cos(3 * t),
    SEAM_A * Math.sin(t) - SEAM_B * Math.sin(3 * t),
    2 * Math.sqrt(SEAM_A * SEAM_B) * Math.sin(2 * t),
  ];
}

class SeamCurve extends THREE.Curve {
  getPoint(u, target = new THREE.Vector3()) {
    return target.set(...getSeamPoint(u)).multiplyScalar(SEAM_LIFT);
  }
}

const BALL_GEOMETRY = new THREE.SphereGeometry(1, 24, 18);
const SEAM_GEOMETRY = new THREE.TubeGeometry(new SeamCurve(), 128, SEAM_WIDTH, 6, true);
const BALL_MATERIAL = new THREE.MeshStandardMaterial({ color: 'white', roughness: 0.4 });
const SEAM_MATERIAL = new THREE.MeshStandardMaterial({ color: '#a11d1d', roughness: 0.6 });

/** 一顆半徑 1 的球，由呼叫端縮放 */
export function createBaseball() {
  const ball = new THREE.Mesh(BALL_GEOMETRY, BALL_MATERIAL);
  ball.add(new THREE.Mesh(SEAM_GEOMETRY, SEAM_MATERIAL));
  return ball;
}
