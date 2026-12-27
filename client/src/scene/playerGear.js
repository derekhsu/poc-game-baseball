// client/src/scene/playerGear.js
// 球具與蓋住關節的衣料：球帽、頭盔、手套、球棒、握在手上的球、袖子、腰身與褲管，全部用 three.js 幾何體組成並掛在骨頭上。
// 尺寸與位置以模型的綁定姿勢（T 字站姿，單位公分）標示：+y 向上、+z 為正面、+x 為球員的左手邊，
// 雙手向兩側平伸、掌心朝下。掛上骨頭時再換算成骨頭的座標。
import * as THREE from 'three';

const WHITE = '#f6f3ea';
const Y_AXIS = new THREE.Vector3(0, 1, 0);

function part(geometry, material, { position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  return mesh;
}

/** 兩點之間的膠囊，用來做手套的手指 */
function finger(from, to, radius, material) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const mesh = part(new THREE.CapsuleGeometry(radius, a.distanceTo(b), 4, 12), material);
  mesh.position.lerpVectors(a, b, 0.5);
  mesh.quaternion.setFromUnitVectors(Y_AXIS, b.sub(a).normalize());
  return mesh;
}

/** 以綁定姿勢的座標把物件掛到骨頭上 */
function attachToBone(skeleton, boneName, object) {
  const index = skeleton.bones.findIndex((bone) => bone.name === `mixamorig${boneName}`);
  object.updateMatrix();
  object.applyMatrix4(skeleton.boneInverses[index]);
  skeleton.bones[index].add(object);
}

/**
 * 假人的腰、肩、膝是裸露的球形關節，用寬鬆的衣料外殼蓋住；外殼的邊緣同時是袖口、腰帶與褲管的分界。
 */
function wearClothes(skeleton, jersey, hem) {
  const cloth = new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.8, side: THREE.DoubleSide });
  const belt = new THREE.MeshStandardMaterial({ color: '#1d1d22', roughness: 0.6 });
  const buckle = new THREE.MeshStandardMaterial({ color: '#d9b24a', roughness: 0.4 });
  const tube = (top, bottom, height) => new THREE.CylinderGeometry(top, bottom, height, 28, 1, true);
  const ball = () => new THREE.SphereGeometry(1, 28, 18);

  // 腰身，以及墊在胸口裡、補住軀幹網格接縫的內襯
  attachToBone(skeleton, 'Spine', part(ball(), jersey, { position: [0, 113, 0.3], scale: [14.2, 15, 12.2] }));
  attachToBone(skeleton, 'Spine1', part(ball(), jersey, { position: [0, 131, 0], scale: [12.8, 12, 10] }));
  // 腰帶
  const waist = new THREE.Group();
  waist.add(
    part(new THREE.CylinderGeometry(1, 1, 5, 36), belt, { position: [0, 102.5, -0.8], scale: [17.6, 1, 15.4] }),
    part(new THREE.BoxGeometry(5, 4, 1), buckle, { position: [0, 102.5, 14.5] })
  );
  attachToBone(skeleton, 'Hips', waist);

  for (const [name, side] of [['Left', 1], ['Right', -1]]) {
    // 袖子：圓柱的 +y 轉向身體外側
    const sleeve = new THREE.Group();
    const outward = [0, 0, (-side * Math.PI) / 2];
    sleeve.add(
      part(ball(), jersey, { position: [side * 17, 143.6, -5.8], scale: [7.4, 7.2, 7.4] }),
      part(tube(7.6, 7.1, 18), jersey, { position: [side * 26, 143.6, -5.8], rotation: outward }),
      part(tube(7.9, 7.8, 2.4), hem, { position: [side * 35, 143.6, -5.8], rotation: outward })
    );
    attachToBone(skeleton, `${name}Arm`, sleeve);
    // 膝蓋與褲管
    const knee = new THREE.Group();
    knee.add(
      part(ball(), cloth, { position: [side * 8.2, 53, 0.5], scale: [7.9, 8.6, 8.2] }),
      part(tube(7.9, 9, 17), cloth, { position: [side * 8.4, 44.5, -1.2] })
    );
    attachToBone(skeleton, `${name}Leg`, knee);
  }
}

const domeGeometry = (cover) => new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI * cover);
// 朝 +z 的半圓片，當帽簷
const brimGeometry = () => new THREE.CylinderGeometry(1, 1, 1, 32, 1, false, -Math.PI / 2, Math.PI);

function createEyes() {
  const group = new THREE.Group();
  const black = new THREE.MeshStandardMaterial({ color: '#17171b', roughness: 0.3 });
  for (const x of [-3.4, 3.4]) {
    group.add(part(new THREE.SphereGeometry(1, 16, 12), black, { position: [x, 165.5, 11.4], scale: [1.2, 1.7, 0.9] }));
  }
  return group;
}

function createCap(main, trim) {
  const group = new THREE.Group();
  group.add(
    part(domeGeometry(0.5), main, { position: [0, 170, -0.3], scale: [10, 12.8, 13.8] }),
    part(brimGeometry(), trim, { position: [0, 170.6, 8], rotation: [0.12, 0, 0], scale: [8.8, 1, 14] }),
    part(new THREE.SphereGeometry(1.2, 12, 8), trim, { position: [0, 182.8, -0.3] })
  );
  return group;
}

function createHelmet(main, trim) {
  const group = new THREE.Group();
  group.add(
    part(domeGeometry(0.55), main, { position: [0, 169.5, -0.5], scale: [11.2, 14.2, 15] }),
    part(brimGeometry(), trim, { position: [0, 170, 9], rotation: [0.1, 0, 0], scale: [9.4, 1.2, 11.5] })
  );
  // 兩側護耳
  for (const side of [-1, 1]) {
    group.add(part(new THREE.SphereGeometry(1, 20, 14), main, { position: [side * 9.3, 164, -1.5], scale: [2.2, 8, 6.5] }));
  }
  return group;
}

/** 投手手套：戴在左手，掌心（-y）是球袋 */
function createGlove() {
  const leather = new THREE.MeshStandardMaterial({ color: '#8a4a1f', roughness: 0.7 });
  const pocket = new THREE.MeshStandardMaterial({ color: '#5a2c10', roughness: 0.8 });
  const group = new THREE.Group();
  group.add(
    part(new THREE.SphereGeometry(1, 24, 16), leather, { position: [82, 142.5, -5], scale: [11.5, 4.5, 10.5] }),
    part(new THREE.SphereGeometry(1, 24, 16), pocket, { position: [85, 139.8, -3.5], scale: [8, 2.6, 7.5] }),
    finger([86, 142.5, -12], [98, 139.5, -15], 2.7, leather),
    finger([88, 142.8, -8], [102, 139.5, -9], 2.8, leather),
    finger([88, 142.8, -3.5], [103, 139.5, -3], 2.8, leather),
    finger([87, 142.5, 0.8], [101, 139.5, 3], 2.7, leather),
    finger([77, 141.5, 3], [90, 138, 12], 3, leather),
    // 食指與拇指之間的網
    part(new THREE.BoxGeometry(11, 1.2, 9), pocket, { position: [93, 139.3, 6.5], rotation: [0, -0.3, 0] })
  );
  return group;
}

// 握棒：左手在下、右手在上。數值以 idle / hit / strike 三段動畫的雙手位置擬合而來，
// 球棒固定在左手上時，右拳在揮棒全程都落在棒子上（待機時偏差約 1.4 公分）。
const GRIP_POSITION = [76.8, 140.7, -5.5];
const GRIP_DIRECTION = new THREE.Vector3(0.061, -0.088, 1).normalize();

// 球棒側面輪廓 [半徑, 離握點的距離]，由棒尾到棒頭
const BAT_PROFILE = [
  [0, -8], [2.7, -8], [2.9, -7], [1.7, -5.8], [1.5, 0], [1.6, 16], [2.2, 32], [3.2, 48], [3.7, 62], [3.7, 72], [3, 75.5], [0, 76.5],
];

function createBat() {
  const wood = new THREE.MeshStandardMaterial({ color: '#e0a95c', roughness: 0.45 });
  const tape = new THREE.MeshStandardMaterial({ color: '#26262b', roughness: 0.9 });
  const group = new THREE.Group();
  group.add(
    part(new THREE.LatheGeometry(BAT_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 24), wood),
    part(new THREE.CylinderGeometry(1.8, 1.75, 21, 16), tape, { position: [0, 5, 0] })
  );
  group.position.set(...GRIP_POSITION);
  group.quaternion.setFromUnitVectors(Y_AXIS, GRIP_DIRECTION);
  return group;
}

/** 投手握在右手的球；大小與 Ball.jsx 相同（半徑 7.5 公分） */
function createHeldBall() {
  const white = new THREE.MeshStandardMaterial({ color: 'white', roughness: 0.4 });
  const red = new THREE.MeshStandardMaterial({ color: '#d0322b', roughness: 0.6 });
  const ball = part(new THREE.SphereGeometry(7.5, 16, 16), white, { position: [-86, 134.5, -3.5] });
  // 紅色縫線：讓白球在白色球褲前也看得出來
  for (const side of [-1, 1]) {
    ball.add(part(new THREE.TorusGeometry(5.6, 0.45, 6, 28), red, { position: [side * 5, 0, 0], rotation: [0, Math.PI / 2, 0] }));
  }
  return ball;
}

/**
 * 依角色裝上球具。
 * @param {THREE.Skeleton} skeleton 角色的骨架
 * @param {'pitcher' | 'batter'} role 角色
 * @returns {{ setTeam: (team: object) => void, heldBall: THREE.Mesh | null }} heldBall 只有投手有
 */
export function equipPlayer(skeleton, role) {
  const isPitcher = role === 'pitcher';
  const main = new THREE.MeshStandardMaterial({ roughness: isPitcher ? 0.8 : 0.25 });
  const trim = new THREE.MeshStandardMaterial({ roughness: isPitcher ? 0.8 : 0.25 });
  const jersey = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  const hem = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  let heldBall = null;

  wearClothes(skeleton, jersey, hem);

  attachToBone(skeleton, 'Head', createEyes());
  if (isPitcher) {
    heldBall = createHeldBall();
    attachToBone(skeleton, 'Head', createCap(main, trim));
    attachToBone(skeleton, 'LeftHand', createGlove());
    attachToBone(skeleton, 'RightHand', heldBall);
  } else {
    attachToBone(skeleton, 'Head', createHelmet(main, trim));
    attachToBone(skeleton, 'LeftHand', createBat());
  }

  const setTeam = (team) => {
    main.color.set(team.primary);
    trim.color.set(team.dark);
    jersey.color.set(team.primary);
    hem.color.set(team.dark);
  };
  return { setTeam, heldBall };
}
