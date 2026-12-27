// client/src/scene/BatterCamera.jsx
import { useLayoutEffect, useRef } from 'react';
import { PerspectiveCamera } from '@react-three/drei';
import { BATTER_VIEW } from './batterView';

// 鏡頭參數放在 batterView.js，與打者瞄準的換算共用
export default function BatterCamera() {
  const ref = useRef();

  useLayoutEffect(() => {
    ref.current?.lookAt(...BATTER_VIEW.lookAt);
  }, []);

  return <PerspectiveCamera ref={ref} makeDefault position={BATTER_VIEW.position} fov={BATTER_VIEW.fov} />;
}
