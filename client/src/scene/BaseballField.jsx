// client/src/scene/BaseballField.jsx
import * as THREE from 'three';
import { FIELD } from './battedBall';
import { STRIKE_ZONE } from './strikeZone';
import { BATTER_BOXES, BOX_LINE, DIRT, PLATE } from './homePlate';

const ZONE_POSITION = [0, STRIKE_ZONE.centerY, STRIKE_ZONE.z];
const ZONE_SIZE = [STRIKE_ZONE.halfWidth * 2, STRIKE_ZONE.halfHeight * 2, 0.02];
const ZONE_BOX = new THREE.BoxGeometry(...ZONE_SIZE);

// 投手丘的外形：中間是平台，外圍緩緩斜到地面。
// 投球動畫是在平地上做的，跨步腳最遠踩到投手前方 0.95 公尺，所以平台要蓋住整個動作，腳才不會懸空；
// 平台中心因此比投手（z = -18.4）往本壘移 0.2 公尺。平台高度就是投手腳底的高度，不可改變。
const MOUND_CENTER_Z = -18.2;
const MOUND_TOP_Y = 0.2;
const MOUND_BASE_Y = -0.12; // 略低於地面（-0.1），邊緣才不會露出縫隙
const MOUND_TOP_RADIUS = 0.9;
const MOUND_BASE_RADIUS = 2.9;
const MOUND_SLOPE_STEPS = 12;
const MOUND_PROFILE = [new THREE.Vector2(0, MOUND_TOP_Y)];
for (let i = 0; i <= MOUND_SLOPE_STEPS; i++) {
  const t = i / MOUND_SLOPE_STEPS;
  const drop = t * t * (3 - 2 * t); // 兩端平緩，沒有明顯的稜線
  MOUND_PROFILE.push(new THREE.Vector2(
    MOUND_TOP_RADIUS + (MOUND_BASE_RADIUS - MOUND_TOP_RADIUS) * t,
    MOUND_TOP_Y + (MOUND_BASE_Y - MOUND_TOP_Y) * drop,
  ));
}
// LatheGeometry 的正面取決於輪廓方向：由外往內繞，正面才朝上
const MOUND_GEOMETRY = new THREE.LatheGeometry(MOUND_PROFILE.reverse(), 48);

// 草地往外野延伸到最遠的全壘打落點（約 118 公尺）之後。
// 本壘後方維持在 20 公尺：投手鏡頭看得到那一側，再往後延伸，好球帶後面的深色背景會變成草地
const GRASS_BACK_Z = 20;
const GRASS_FRONT_Z = -130;
const GRASS_WIDTH = 400; // 寬螢幕的球場鏡頭才看不到左右兩端

const DIRT_COLOR = '#6b4226'; // 深色，白球經過時才看得清楚
// 每個打擊區四條線，畫在外緣以內
const BOX_STRIPS = BATTER_BOXES.flatMap(({ minX, maxX, minZ, maxZ }) => {
  const [x, z] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  const [width, depth, half] = [maxX - minX, maxZ - minZ, BOX_LINE / 2];
  return [
    { x, z: minZ + half, width, depth: BOX_LINE },
    { x, z: maxZ - half, width, depth: BOX_LINE },
    { x: minX + half, z, width: BOX_LINE, depth },
    { x: maxX - half, z, width: BOX_LINE, depth },
  ];
});

export default function BaseballField() {
  return (
    <group>
      {/* 地面 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.1, (GRASS_BACK_Z + GRASS_FRONT_Z) / 2]}>
        <planeGeometry args={[GRASS_WIDTH, GRASS_BACK_Z - GRASS_FRONT_Z]} />
        <meshStandardMaterial color="#3d6b47" />
      </mesh>

      {/* 內野土：兩條界外線之間的扇形，範圍就是「滾不出內野」的界線。用深色，白球經過時才看得清楚 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.09, 0]}>
        <circleGeometry args={[FIELD.infield, 32, Math.PI / 4, Math.PI / 2]} />
        <meshStandardMaterial color={DIRT_COLOR} />
      </mesh>

      {/* 投手丘 */}
      <mesh geometry={MOUND_GEOMETRY} position={[0, 0, MOUND_CENTER_Z]}>
        <meshStandardMaterial color="#7a4e2d" />
      </mesh>

      {/* 本壘周圍的土：與內野同色，打擊區的白線才不會畫在草地上 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, DIRT.y, PLATE.z]}>
        <circleGeometry args={[DIRT.radius, 64]} />
        <meshStandardMaterial color={DIRT_COLOR} />
      </mesh>

      {/* 左右打擊區的白線 */}
      {BOX_STRIPS.map(({ x, z, width, depth }) => (
        <mesh key={`${x},${z}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, DIRT.lineY, z]}>
          <planeGeometry args={[width, depth]} />
          <meshStandardMaterial color="#ffffff" />
        </mesh>
      ))}

      {/* 本壘板 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, PLATE.z]}>
        <boxGeometry args={[PLATE.width, PLATE.depth, 0.02]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>

      {/* 好球帶（半透明面） */}
      <mesh position={ZONE_POSITION}>
        <boxGeometry args={ZONE_SIZE} />
        <meshStandardMaterial color="#00ffff" transparent opacity={0.08} />
      </mesh>

      {/* 好球帶邊框 */}
      <lineSegments position={ZONE_POSITION}>
        <edgesGeometry args={[ZONE_BOX]} />
        <lineBasicMaterial color="#00ffff" />
      </lineSegments>

      {/* 光源 */}
      <ambientLight intensity={0.7} />
      <directionalLight position={[5, 12, 5]} intensity={1.2} castShadow />
    </group>
  );
}
