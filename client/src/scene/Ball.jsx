// client/src/scene/Ball.jsx
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { getFlyingPosition } from './pitchPath';
import { RELEASE_POINT, getFrameTime, getSecondsSinceRelease } from './pitchTiming';

export default function Ball({ pitch }) {
  const meshRef = useRef();

  useFrame((state) => {
    if (!meshRef.current) return;
    // 投手出手前球還在手上，過了捕手位置就收起來
    const position = getFlyingPosition(pitch, getSecondsSinceRelease(pitch.startedAt, getFrameTime(state)));
    meshRef.current.visible = position !== null;
    if (position) meshRef.current.position.set(...position);
  });

  return (
    <mesh ref={meshRef} position={RELEASE_POINT} visible={false}>
      <sphereGeometry args={[0.075, 16, 16]} />
      <meshStandardMaterial color="white" roughness={0.4} />
    </mesh>
  );
}
