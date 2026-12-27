// client/src/scene/HitBall.jsx
// 打出去的球與地面上的影子（檔名不叫 BattedBall：macOS 不分大小寫，會和 battedBall.js 混淆）。棒頭掃過本壘時飛出去：打者的畫面通常已經揮過，收到結果就飛。
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { getBattedPosition } from './battedBall';
import { FIELD_BALL_RADIUS } from './fieldView';
import { FIELD_VIEW_SEC, getFrameTime } from './pitchTiming';
import { BALL_RADIUS_M } from './pitcherView';
import { getArrivalPoint } from './strikeZone';

const GROUND_Y = -0.1;
const SHADOW_Y = -0.04; // 高於地面、界外線與守備圈

/**
 * @param {object} activePlay store 的 activePlay，startedAt 是收到結果的時間，contactSec 是之後幾秒球離棒
 * @param {object} pitch 被打中的那一球，用來找出擊球點
 * @param {boolean} isFieldView 目前是不是球場鏡頭：球要畫大，也才有影子
 * @param {() => void} onFieldView 該切換到球場鏡頭了；切換前每一格都可能再呼叫
 */
export default function HitBall({ activePlay, pitch, isFieldView, onFieldView }) {
  const ballRef = useRef();
  const shadowRef = useRef();
  const radius = isFieldView ? FIELD_BALL_RADIUS : BALL_RADIUS_M;

  useFrame((state) => {
    if (!ballRef.current) return;
    const elapsed = (getFrameTime(state) - activePlay.startedAt) / 1000;
    const [x, y, z] = getBattedPosition(activePlay.play, elapsed - activePlay.contactSec);

    // 擊球模型一律從本壘中央出發，實際的擊球點可能偏左右；差距在切換鏡頭前補完，球才不會跳一下
    const [contactX, , contactZ] = pitch ? getArrivalPoint(pitch.targetX, pitch.targetY) : [0, 0, 0];
    const progress = (elapsed - activePlay.contactSec) / (FIELD_VIEW_SEC - activePlay.contactSec);
    const offset = 1 - Math.min(Math.max(progress, 0), 1);

    // 球心不低於一個半徑，放大的球才不會有一半陷進地面
    ballRef.current.position.set(x + contactX * offset, Math.max(y, GROUND_Y + radius), z + contactZ * offset);
    shadowRef.current.position.set(x, SHADOW_Y, z);

    if (elapsed >= FIELD_VIEW_SEC && !isFieldView) onFieldView();
  });

  return (
    <>
      <mesh ref={ballRef} scale={radius}>
        <sphereGeometry args={[1, 16, 16]} />
        <meshStandardMaterial color="white" roughness={0.4} />
      </mesh>
      <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} visible={isFieldView} renderOrder={4}>
        <circleGeometry args={[FIELD_BALL_RADIUS, 24]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.5} depthWrite={false} />
      </mesh>
    </>
  );
}
