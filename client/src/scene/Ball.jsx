// client/src/scene/Ball.jsx
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export default function Ball({ pitch, onArrival }) {
  const meshRef = useRef();
  const progress = useRef(0);
  const arrived = useRef(false);

  const start = new THREE.Vector3(0, 1.5, -18);
  const control = new THREE.Vector3(
    pitch.pitchType === 'slider' ? pitch.targetX * 2.5 : 0,
    pitch.pitchType === 'curveball' ? 2.8 : 1.9,
    -9
  );
  const end = new THREE.Vector3(
    pitch.targetX * 0.6,
    0.9 + pitch.targetY * 0.7,
    0.1
  );

  const curve = new THREE.QuadraticBezierCurve3(start, control, end);
  const duration = 1.5 - (pitch.speed || 0.5) * 0.9;

  useFrame((_, delta) => {
    if (arrived.current || !meshRef.current) return;
    progress.current = Math.min(progress.current + delta / duration, 1);
    const pos = curve.getPoint(progress.current);
    meshRef.current.position.copy(pos);
    if (progress.current >= 1 && !arrived.current) {
      arrived.current = true;
      onArrival?.();
    }
  });

  return (
    <mesh ref={meshRef} position={[0, 1.5, -18]}>
      <sphereGeometry args={[0.075, 16, 16]} />
      <meshStandardMaterial color="white" roughness={0.4} />
    </mesh>
  );
}
