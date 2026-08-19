// client/src/scene/BaseballField.jsx
import * as THREE from 'three';

const STRIKE_ZONE = { w: 1.2, h: 1.6 };

export default function BaseballField() {
  return (
    <group>
      {/* 地面 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.1, 0]}>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color="#3d6b47" />
      </mesh>

      {/* 內野土 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.09, -9]}>
        <planeGeometry args={[18, 18]} />
        <meshStandardMaterial color="#c8a96e" />
      </mesh>

      {/* 投手丘 */}
      <mesh position={[0, 0.05, -18.4]}>
        <cylinderGeometry args={[2.7, 2.7, 0.3, 32]} />
        <meshStandardMaterial color="#b8996e" />
      </mesh>

      {/* 本壘板 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0.1]}>
        <boxGeometry args={[0.43, 0.22, 0.02]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>

      {/* 好球帶（半透明面） */}
      <mesh position={[0, 0.9, 0]}>
        <boxGeometry args={[STRIKE_ZONE.w, STRIKE_ZONE.h, 0.02]} />
        <meshStandardMaterial color="#00ffff" transparent opacity={0.08} />
      </mesh>

      {/* 好球帶邊框 */}
      <lineSegments position={[0, 0.9, 0]}>
        <edgesGeometry args={[new THREE.BoxGeometry(STRIKE_ZONE.w, STRIKE_ZONE.h, 0.02)]} />
        <lineBasicMaterial color="#00ffff" />
      </lineSegments>

      {/* 光源 */}
      <ambientLight intensity={0.7} />
      <directionalLight position={[5, 12, 5]} intensity={1.2} castShadow />
    </group>
  );
}
