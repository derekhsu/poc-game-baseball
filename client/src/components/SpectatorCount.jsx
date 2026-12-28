// client/src/components/SpectatorCount.jsx
import { useGameStore } from '../store/useGameStore';

/** 告知玩家這場開放觀戰與目前人數；沒有開放時不顯示。只是文字，不可擋到投打操作 */
export default function SpectatorCount({ style }) {
  const spectating = useGameStore((state) => state.spectating);
  if (!spectating?.enabled) return null;
  return <div data-testid="spectator-count" style={{ ...text, ...style }}>開放觀戰，{spectating.watching} 人觀看</div>;
}

const text = { fontSize: 14, color: '#ccc', fontFamily: 'sans-serif', whiteSpace: 'nowrap', pointerEvents: 'none', userSelect: 'none' };
