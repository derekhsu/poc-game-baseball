// client/src/pitcher/AimBall.jsx
// 落點的棒球虛影：半透明白球加兩道紅縫線，大小與位置等於球抵達本壘時的樣子。
// 不標示好壞球，投手自己看球心在不在好球框內。只由投手的 PitchingUI 使用，打者端不會畫。
import { targetToScreen } from '../scene/pitcherView';

export default function AimBall({ target, size }) {
  const ball = targetToScreen(target.targetX, target.targetY, size);
  if (!ball) return null;
  const { x, y, radius } = ball;

  return (
    <svg
      viewBox="-1 -1 2 2"
      style={{ position: 'absolute', left: x - radius, top: y - radius, width: radius * 2, height: radius * 2, pointerEvents: 'none' }}
      data-testid="aim-ball"
    >
      <circle r="1" fill="#fff" opacity="0.7" />
      <path d="M-0.68 -0.73 Q-0.08 0 -0.68 0.73 M0.68 -0.73 Q0.08 0 0.68 0.73" fill="none" stroke="#d22" strokeWidth="0.13" />
    </svg>
  );
}
