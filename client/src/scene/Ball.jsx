// client/src/scene/Ball.jsx
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { applySpin, getPitchSpin } from './ballSpin';
import { createBaseball } from './baseball';
import { getFlyingPosition } from './pitchPath';
import { BALL_RADIUS_M } from './pitcherView';
import { RELEASE_POINT, getFrameTime, getSecondsSinceRelease } from './pitchTiming';

export default function Ball({ pitch }) {
  const ball = useMemo(createBaseball, []);

  useFrame((state) => {
    const t = getSecondsSinceRelease(pitch.startedAt, getFrameTime(state));
    // 投手出手前球還在手上；過本壘後停在捕手位置，結果回來時由 Game 卸載
    const position = getFlyingPosition(pitch, t);
    ball.visible = position !== null;
    if (!position) return;
    ball.position.set(...position);
    applySpin(ball.quaternion, getPitchSpin(pitch, t));
  });

  return <primitive object={ball} position={RELEASE_POINT} scale={BALL_RADIUS_M} visible={false} />;
}
