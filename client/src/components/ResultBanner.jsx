// client/src/components/ResultBanner.jsx
import { useGameStore } from '../store/useGameStore';

const COLOR = { strike: '#ff4444', ball: '#44aaff', hit: '#00ff88', foul: '#ffaa00', out: '#ff4444' };

export default function ResultBanner() {
  const { lastResult } = useGameStore();
  if (!lastResult) return null;

  return (
    <div style={{
      position: 'absolute',
      top: '32%',
      left: '50%',
      transform: 'translateX(-50%)',
      fontSize: 52,
      fontWeight: 900,
      fontFamily: 'sans-serif',
      color: COLOR[lastResult.outcome] || '#fff',
      textShadow: '0 0 24px currentColor, 0 2px 8px #000',
      pointerEvents: 'none',
      zIndex: 20,
      whiteSpace: 'nowrap',
      animation: 'none',
    }}>
      {lastResult.label}
    </div>
  );
}
