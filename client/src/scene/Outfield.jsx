// client/src/scene/Outfield.jsx
// 外野：界外線、標竿、全壘打牆、守備員，以及只在球場鏡頭顯示的守備圈。
// 尺寸與守備位置都來自 battedBall.js，畫面上的圈就是伺服器判定的範圍。
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FIELD, FIELDERS, getFieldPoint } from './battedBall';
import { FIELD_VIEW } from './fieldView';
import { TEAMS } from './playerModel';

const RAD = Math.PI / 180;
const FLAT = [-Math.PI / 2, 0, 0]; // 平放在地上

const GROUND_Y = -0.1;
// 地面各層的高度；透明的幾層由 renderOrder 決定先後
const LINE_Y = -0.08;
const INFIELD_LIT_Y = 0.21; // 高過投手丘（0.2），整片內野才會一起變色
const CIRCLE_Y = -0.06;
const SOIL_Y = -0.09; // 與 BaseballField.jsx 的內野土相同

// 亮起的內野墊高後，從球場鏡頭看會比地上的土遠一點；往鏡頭正下方縮一點，邊緣才會對齊
const LIT_SHRINK = (INFIELD_LIT_Y - SOIL_Y) / (FIELD_VIEW.position[1] - SOIL_Y);

const LINE_START = 1.5; // 界外線從本壘外開始，才不會畫進好球帶下方
const LINE_WIDTH = 0.16;
const WALL_TRIM = 0.3; // 牆頂黃邊的高度
const POLE_HEIGHT = 8;
const RING_WIDTH = 0.3;

const OUT_COLOR = '#ff6b6b'; // 與出局的大字相同

// 圓柱的角度從 +z 開始往 +x 轉，中外野（-z）是 180 度
const WALL_ARC = [Math.PI - FIELD.foulAngle * RAD, 2 * FIELD.foulAngle * RAD];

// 守備員是簡單人形：由下往上的部位，七個人共用同一份幾何體
const FIELDER_PARTS = [
  { id: 'pants', y: 0.38, color: () => '#f6f3ea', geometry: <cylinderGeometry args={[0.2, 0.16, 0.96, 10]} /> },
  { id: 'jersey', y: 1.16, color: (team) => team.primary, geometry: <cylinderGeometry args={[0.27, 0.22, 0.66, 12]} /> },
  { id: 'head', y: 1.62, color: () => '#e8b48c', geometry: <sphereGeometry args={[0.15, 12, 10]} /> },
  { id: 'cap', y: 1.68, color: (team) => team.dark, geometry: <sphereGeometry args={[0.17, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2]} /> },
];

/**
 * @param {'host' | 'guest'} seat 守備方的席位，守備員與投手同隊
 * @param {boolean} isFieldView 是否為球場鏡頭；投球時不畫守備圈，以免干擾看球
 * @param {string | null} caughtBy 要亮起的守備員，整片內野為 'infield'
 */
export default function Outfield({ seat, isFieldView, caughtBy }) {
  const team = TEAMS[seat] ?? TEAMS.host;

  return (
    <group>
      {[-FIELD.foulAngle, FIELD.foulAngle].map((angle) => (
        <group key={angle} rotation={[0, -angle * RAD, 0]}>
          <mesh rotation={FLAT} position={[0, LINE_Y, -(FIELD.fence + LINE_START) / 2]}>
            <planeGeometry args={[LINE_WIDTH, FIELD.fence - LINE_START]} />
            <meshStandardMaterial color="#f4f4ee" />
          </mesh>
          <mesh position={[0, GROUND_Y + POLE_HEIGHT / 2, -FIELD.fence]}>
            <cylinderGeometry args={[0.18, 0.18, POLE_HEIGHT, 8]} />
            <meshStandardMaterial color="#ffd23c" />
          </mesh>
        </group>
      ))}

      {/* 牆只從場內看得到，所以畫內側。用深色：打者畫面上牆就在球離手處附近，淺色會讓白球看不清楚 */}
      <mesh position={[0, (GROUND_Y + FIELD.fenceHeight - WALL_TRIM) / 2, 0]}>
        <cylinderGeometry args={[FIELD.fence, FIELD.fence, FIELD.fenceHeight - WALL_TRIM - GROUND_Y, 48, 1, true, ...WALL_ARC]} />
        <meshStandardMaterial color="#16302a" side={THREE.BackSide} />
      </mesh>
      <mesh position={[0, FIELD.fenceHeight - WALL_TRIM / 2, 0]}>
        <cylinderGeometry args={[FIELD.fence, FIELD.fence, WALL_TRIM, 48, 1, true, ...WALL_ARC]} />
        <meshStandardMaterial color="#d9b02c" side={THREE.BackSide} />
      </mesh>

      {FIELDER_PARTS.map(({ id, y, color, geometry }) => (
        <FielderPart key={id} y={GROUND_Y + y} color={color(team)}>{geometry}</FielderPart>
      ))}

      <group visible={isFieldView}>
        <FielderCircles caughtBy={caughtBy} />
        {/* 沒有守備員接到、停在內野或落在內野的球：整片內野亮起 */}
        <mesh
          rotation={FLAT}
          position={[0, INFIELD_LIT_Y, FIELD_VIEW.position[2] * LIT_SHRINK]}
          scale={1 - LIT_SHRINK}
          visible={caughtBy === 'infield'}
          renderOrder={1}
        >
          <circleGeometry args={[FIELD.infield, 32, Math.PI / 4, Math.PI / 2]} />
          <meshBasicMaterial color={OUT_COLOR} transparent opacity={0.4} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

/** 七名守備員的同一個部位，合成一次繪製；換局只換顏色，不重建 */
function FielderPart({ y, color, children }) {
  const ref = useRef();

  useLayoutEffect(() => {
    const matrix = new THREE.Matrix4();
    FIELDERS.forEach(({ angle, dist }, i) => {
      const [x, z] = getFieldPoint(angle, dist);
      ref.current.setMatrixAt(i, matrix.makeTranslation(x, 0, z));
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, []);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, FIELDERS.length]} position={[0, y, 0]}>
      {children}
      <meshStandardMaterial color={color} />
    </instancedMesh>
  );
}

function FielderCircles({ caughtBy }) {
  // 底色共用單位圓再縮放；白框寬度固定，所以每種半徑各一份
  const shapes = useMemo(() => {
    const rings = new Map(FIELDERS.map(({ r }) => [r, null]));
    for (const r of rings.keys()) rings.set(r, new THREE.RingGeometry(r - RING_WIDTH, r, 48));
    return { disc: new THREE.CircleGeometry(1, 48), rings };
  }, []);

  // 以 prop 傳入的 geometry 不會由 R3F 釋放，卸載時要自己來
  useEffect(() => () => {
    shapes.disc.dispose();
    shapes.rings.forEach((ring) => ring.dispose());
  }, [shapes]);

  return FIELDERS.map(({ id, angle, dist, r }) => {
    const [x, z] = getFieldPoint(angle, dist);
    const isLit = caughtBy === id;
    return (
      <group key={id} position={[x, CIRCLE_Y, z]} rotation={FLAT}>
        <mesh geometry={shapes.disc} scale={r} renderOrder={2}>
          <meshBasicMaterial color={isLit ? OUT_COLOR : '#1b2a5a'} transparent opacity={isLit ? 0.7 : 0.5} depthWrite={false} />
        </mesh>
        <mesh geometry={shapes.rings.get(r)} renderOrder={3}>
          <meshBasicMaterial color="#ffffff" transparent opacity={0.9} depthWrite={false} />
        </mesh>
      </group>
    );
  });
}
