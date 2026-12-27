// client/src/scene/playerModel.js
// 把 Mixamo 假人改成「玩具球員」：依骨頭分區上頂點色，並在球衣背後貼上號碼。
// 這裡的座標都是模型的綁定姿勢（T 字站姿，單位公分）：+y 向上、+z 為正面、+x 為球員的左手邊。
import * as THREE from 'three';

const BONE_PREFIX = 'mixamorig';

/** 每個席位的隊伍配色與背號；席位整場不變，所以換局後同一位玩家的外觀不變 */
export const TEAMS = {
  host: { primary: '#e5322d', dark: '#8f1712', number: '18' },
  guest: { primary: '#2488ff', dark: '#0d4a9c', number: '27' },
};

const SKIN = '#e8b48c';
const HAIR = '#6b4427';
const WHITE = '#f6f3ea';
const LEATHER = '#8a4a1f';
const SHOE = '#1d1d22';

// 部位代號 → 顏色；球衣相關的部位取隊伍色
const REGION_COLORS = [
  (team) => team.primary, // 0 球衣、長襪
  () => WHITE, // 1 球褲、鞋底
  () => SKIN, // 2 膚色
  () => HAIR, // 3 頭髮
  () => SHOE, // 4 球鞋
  () => LEATHER, // 5 投手手套
  (team) => team.dark, // 6 打擊手套
];
const [TEAM, LIGHT, BARE, HAIRY, BLACK, MITT, BATTING_GLOVE] = REGION_COLORS.keys();

// 分界（公分）；腰、袖口與褲管的鋸齒邊緣由 playerGear.js 的衣料外殼蓋住
const WAIST = 102.5;
const PANTS_BOTTOM = 38;
const SHOE_TOP = 9.5;
const SOLE_TOP = 1.6;
const SLEEVE_END = 33;

/** 由主要骨頭與三角形中心（綁定姿勢）決定部位 */
function regionOf(bone, x, y, z, role) {
  if (/Head|Neck/.test(bone) && !/Hand/.test(bone)) {
    return z < -2 && y > 156 ? HAIRY : BARE;
  }
  if (/Hand/.test(bone)) {
    if (role === 'batter') return BATTING_GLOVE;
    return bone.startsWith('Left') ? MITT : BARE;
  }
  if (/ForeArm/.test(bone)) return BARE;
  if (/Arm|Shoulder/.test(bone)) {
    return Math.abs(x) > SLEEVE_END ? BARE : TEAM;
  }
  if (/Foot|Toe/.test(bone)) {
    if (y > SHOE_TOP) return TEAM;
    return y < SOLE_TOP ? LIGHT : BLACK;
  }
  if (/UpLeg/.test(bone)) return LIGHT;
  if (/Leg/.test(bone)) return y > PANTS_BOTTOM ? LIGHT : TEAM;
  // 軀幹
  return y > WAIST ? TEAM : LIGHT;
}

/** 頂點權重最大的骨頭名稱（去掉 mixamorig 前綴） */
function dominantBone(mesh, vertex) {
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  let best = 0;
  for (let i = 1; i < skinWeight.itemSize; i += 1) {
    if (skinWeight.getComponent(vertex, i) > skinWeight.getComponent(vertex, best)) best = i;
  }
  return mesh.skeleton.bones[skinIndex.getComponent(vertex, best)].name.replace(BONE_PREFIX, '');
}

/** 只留下指定的三角形，產生新的 geometry（FBXLoader 產出的是無索引三角形） */
function pickTriangles(source, triangles) {
  const result = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes)) {
    const size = attr.itemSize * 3;
    const array = new attr.array.constructor(triangles.length * size);
    triangles.forEach((t, i) => array.set(attr.array.subarray(t * size, (t + 1) * size), i * size));
    result.setAttribute(name, new THREE.BufferAttribute(array, attr.itemSize, attr.normalized));
  }
  return result;
}

/** 替換 mesh 的 geometry 與 material（各角色各自一份），並記下每個三角形的部位 */
function dressMesh(mesh, role) {
  const { position } = mesh.geometry.attributes;
  const kept = [];
  const regions = [];
  for (let t = 0; t < position.count / 3; t += 1) {
    const v = t * 3;
    const bone = dominantBone(mesh, v);
    // 投手左手的手指藏在手套裡，拿掉以免穿出來
    if (role === 'pitcher' && /^LeftHand./.test(bone)) continue;
    const center = (get) => (get.call(position, v) + get.call(position, v + 1) + get.call(position, v + 2)) / 3;
    kept.push(t);
    regions.push(regionOf(bone, center(position.getX), center(position.getY), center(position.getZ), role));
  }
  mesh.geometry = pickTriangles(mesh.geometry, kept);
  mesh.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(kept.length * 9), 3));
  mesh.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  return { mesh, regions };
}

// 背號貼在上背部的範圍
const NUMBER_AREA = { width: 25, bottom: 122.5, top: 146.5 };

/** 取球衣背面的三角形另做一層蒙皮網格貼上號碼，號碼就會跟著身體彎曲 */
function createBackNumber(mesh) {
  const { position, normal } = mesh.geometry.attributes;
  const triangles = [];
  for (let t = 0; t < position.count / 3; t += 1) {
    const v = t * 3;
    if (normal.getZ(v) < -0.15 && /^Spine/.test(dominantBone(mesh, v))) triangles.push(t);
  }
  const geometry = pickTriangles(mesh.geometry, triangles);
  geometry.deleteAttribute('color');
  const { position: pos, uv } = geometry.attributes;
  for (let i = 0; i < pos.count; i += 1) {
    // 從背後看，畫面右側是 -x
    uv.setXY(
      i,
      0.5 - pos.getX(i) / NUMBER_AREA.width,
      (pos.getY(i) - NUMBER_AREA.bottom) / (NUMBER_AREA.top - NUMBER_AREA.bottom)
    );
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({
    map, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const number = new THREE.SkinnedMesh(geometry, material);
  number.name = 'BackNumber';
  number.frustumCulled = false;
  number.receiveShadow = true;
  mesh.parent.add(number);
  number.position.copy(mesh.position);
  number.quaternion.copy(mesh.quaternion);
  number.scale.copy(mesh.scale);
  number.updateMatrixWorld(true);
  number.bind(mesh.skeleton, mesh.bindMatrix);
  return number;
}

function drawNumber(texture, team) {
  const ctx = texture.image.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.font = '900 200px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 22;
  ctx.strokeStyle = team.dark;
  ctx.fillStyle = WHITE;
  ctx.strokeText(team.number, 128, 136, 226);
  ctx.fillText(team.number, 128, 136, 226);
  texture.needsUpdate = true;
}

/**
 * 幫角色換上球衣。會替換 model 底下網格的 geometry 與 material，不影響 FBX 原始資料與另一個角色。
 * @param {THREE.Object3D} model 以 SkeletonUtils.clone 複製出來的模型
 * @param {'pitcher' | 'batter'} role 角色
 * @returns {{ setTeam: (team: object) => void, skeleton: THREE.Skeleton }}
 */
export function dressPlayer(model, role) {
  const meshes = [];
  model.traverse((child) => {
    if (child.isSkinnedMesh) meshes.push(child);
  });
  const parts = meshes.map((mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // 動畫會把角色帶離原位，用綁定姿勢算出的範圍做剔除並不準
    mesh.frustumCulled = false;
    return dressMesh(mesh, role);
  });
  const surface = meshes.find((mesh) => mesh.name === 'Beta_Surface');
  const number = createBackNumber(surface);

  const setTeam = (team) => {
    const palette = REGION_COLORS.map((pick) => new THREE.Color(pick(team)));
    for (const { mesh, regions } of parts) {
      const { color } = mesh.geometry.attributes;
      regions.forEach((region, t) => {
        for (let i = 0; i < 3; i += 1) palette[region].toArray(color.array, (t * 3 + i) * 3);
      });
      color.needsUpdate = true;
    }
    drawNumber(number.material.map, team);
  };

  return { setTeam, skeleton: surface.skeleton };
}

/** 釋放角色自己擁有的 geometry、material 與貼圖 */
export function disposePlayer(model) {
  model.traverse((child) => {
    if (!child.isMesh) return;
    child.geometry.dispose();
    child.material.map?.dispose();
    child.material.dispose();
  });
}
