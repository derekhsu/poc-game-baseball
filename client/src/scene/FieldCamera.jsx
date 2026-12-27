// client/src/scene/FieldCamera.jsx
import { useLayoutEffect, useRef } from 'react';
import { PerspectiveCamera } from '@react-three/drei';
import { FIELD_VIEW } from './fieldView';

// 球打出去後兩端共用的球場鏡頭；參數放在 fieldView.js，與大字位置的計算共用
export default function FieldCamera() {
  const ref = useRef();
  const { position, lookAt, fov, near, far } = FIELD_VIEW;

  useLayoutEffect(() => {
    ref.current?.lookAt(...lookAt);
  }, [lookAt]);

  return <PerspectiveCamera ref={ref} makeDefault position={position} fov={fov} near={near} far={far} />;
}
