// 房間即將被伺服器關閉的預告（等對手太久、比賽沒有進展），等待、載入與比賽畫面共用。
import { useEffect, useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import { getClosingText } from './queueText';

const TICK_MS = 250;

export default function ClosingNotice({ style }) {
  const closing = useGameStore((state) => state.closing);
  return closing && <Countdown closing={closing} style={style} />;
}

function Countdown({ closing, style }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // 不攔游標：瞄準與揮棒要照常
  return <p role="status" data-testid="closing-notice" style={{ ...box, ...style }}>{getClosingText(closing, now)}</p>;
}

const box = { padding: '6px 14px', borderRadius: 8, background: '#5c1f2ee6', border: '1px solid #ff6b6b', color: '#fff', fontSize: 14, fontWeight: 'bold', fontFamily: 'sans-serif', whiteSpace: 'nowrap', pointerEvents: 'none' };
