// client/src/scene/BallTrail.jsx
// 球路軌跡殘影 - 使用 Three.js Line 顯示球飛行過的歷史位置
import { useRef, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getFlyingPosition } from './pitchPath';
import { getFrameTime, getSecondsSinceRelease } from './pitchTiming';

const TRAIL_LENGTH = 20; // 軌跡的點數
const TRAIL_STEP_SEC = 1 / 60; // 相鄰兩點的時間差

export default function BallTrail({ pitch }) {
  const lineRef = useRef();

  // 建立 BufferGeometry 讓 Line 使用（可動態更新）
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    // 初始化空的位置資料（TRAIL_LENGTH 個點 × 3 floats）
    const positions = new Float32Array(TRAIL_LENGTH * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setDrawRange(0, 0); // 初始不畫
    return geo;
  }, []);

  // 以 prop 傳入的 geometry 不會由 R3F 釋放，卸載時要自己來。
  // 開發模式的 StrictMode 會多清理一次；釋放後再次繪製時 three.js 會重新上傳，軌跡照常顯示
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state) => {
    if (!lineRef.current) return;
    const t = getSecondsSinceRelease(pitch.startedAt, getFrameTime(state));

    // 直接取過去時間的球位置，不累積每一格的紀錄，長度就不受畫面更新率影響。
    // 出手前的時間點沒有球，不畫；球停住後，軌跡在約 0.33 秒內收進球裡
    const posAttr = geometry.getAttribute('position');
    let count = 0;
    for (let i = TRAIL_LENGTH - 1; i >= 0; i--) {
      const position = getFlyingPosition(pitch, t - i * TRAIL_STEP_SEC);
      if (position) posAttr.setXYZ(count++, ...position);
    }
    posAttr.needsUpdate = true;
    geometry.setDrawRange(0, count);
  });

  // 殘影材質：漸層透明（用頂點色模擬，這裡用簡單的 lineBasicMaterial）
  return (
    <line ref={lineRef} geometry={geometry} frustumCulled={false}>
      <lineBasicMaterial
        color="#88ccff"
        transparent
        opacity={0.5}
        linewidth={2}
      />
    </line>
  );
}
