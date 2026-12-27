// client/src/scene/PitcherCamera.jsx
import { useLayoutEffect, useRef } from 'react';
import { PerspectiveCamera } from '@react-three/drei';
import { PITCHER_VIEW } from './pitcherView';

// 鏡頭參數放在 pitcherView.js，與投手選落點的換算共用
export default function PitcherCamera() {
  const ref = useRef();
  const { position, lookAt, fov, near, far } = PITCHER_VIEW;

  useLayoutEffect(() => {
    ref.current?.lookAt(...lookAt);
  }, [lookAt]);

  return <PerspectiveCamera ref={ref} makeDefault position={position} fov={fov} near={near} far={far} />;
}
