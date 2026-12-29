// client/src/scene/FieldCamera.jsx
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { PerspectiveCamera } from '@react-three/drei';
import { FIELD_VIEW, getFieldView } from './fieldView';
import { getFrameTime } from './pitchTiming';

/**
 * 球打出去後兩端共用的球場鏡頭：跟著球轉。方向只由路徑與時間決定（getFieldView），和大字位置的計算共用。
 * @param {object} activePlay store 的 activePlay，時間基準與 HitBall 相同
 */
export default function FieldCamera({ activePlay }) {
  const ref = useRef();
  const { position, fov, near, far } = FIELD_VIEW;
  // 切換過來的第一格也由這裡設定：畫出畫面之前一定先跑過 useFrame
  useFrame((state) => {
    const sec = (getFrameTime(state) - activePlay.startedAt) / 1000 - activePlay.contactSec;
    ref.current?.lookAt(...getFieldView(activePlay.play, sec).lookAt);
  });

  return <PerspectiveCamera ref={ref} makeDefault position={position} fov={fov} near={near} far={far} />;
}
