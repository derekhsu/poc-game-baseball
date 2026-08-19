// client/src/scene/PitcherCamera.jsx
import { PerspectiveCamera } from '@react-three/drei';

export default function PitcherCamera() {
  // 投手視角：站在投手丘，面向本壘板
  return <PerspectiveCamera makeDefault position={[0, 1.7, -17]} fov={60} />;
}
