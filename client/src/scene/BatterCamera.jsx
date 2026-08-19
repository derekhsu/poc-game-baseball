// client/src/scene/BatterCamera.jsx
import { PerspectiveCamera } from '@react-three/drei';

export default function BatterCamera() {
  // 打者視角：站在打擊區後方，面向投手丘
  return (
    <PerspectiveCamera
      makeDefault
      position={[0.5, 1.7, 1.8]}
      rotation={[0, Math.PI, 0]}
      fov={65}
    />
  );
}
