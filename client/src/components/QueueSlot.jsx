// 首頁「建立房間」的位置：平常是按鈕，排隊中顯示順位，輪到時顯示倒數與「開始」。
// 高度固定，不推動下面的按鈕；「開始」與「取消排隊」位置錯開。
import { useEffect, useState } from 'react';
import { cancelQueue, requestRoom } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { getQueueText, getSecondsLeft } from './queueText';
import { useClickGuard } from './useClickGuard';

const TICK_MS = 250;
const GUARD_MS = 600; // 剛出現時先不能按：原本要按別的按鈕的人，不可因此開始或取消

export default function QueueSlot({ canCreate, onCreate }) {
  const queue = useGameStore((state) => state.queue);
  return (
    <div data-testid="create-slot" style={slot}>
      {!queue && <button type="button" onClick={onCreate} disabled={!canCreate} style={getStyle(btn, canCreate)}>建立房間（擔任投手）</button>}
      {queue && queue.offerSec === undefined && <Waiting ahead={queue.ahead} />}
      {queue?.offerSec !== undefined && <Turn queue={queue} />}
    </div>
  );
}

function Waiting({ ahead }) {
  return (
    <>
      <p role="status" data-testid="queue-status" style={line}>{getQueueText(ahead)}</p>
      <CancelButton />
    </>
  );
}

function Turn({ queue }) {
  const isReady = useClickGuard(GUARD_MS);
  const isRequesting = useGameStore((state) => state.isRequestingRoom);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const canStart = isReady && !isRequesting;
  return (
    <>
      <button type="button" onClick={() => requestRoom('room:create', { queue: true })} disabled={!canStart} style={getStyle(btn, canStart)}>開始</button>
      <div style={row}>
        {/* 倒數歸零後等伺服器收回，不自己離隊 */}
        <p role="status" data-testid="queue-status" style={turn}>輪到你了！剩 {getSecondsLeft(queue, now)} 秒</p>
        <CancelButton />
      </div>
    </>
  );
}

function CancelButton() {
  const isReady = useClickGuard(GUARD_MS);
  return <button type="button" onClick={cancelQueue} disabled={!isReady} style={getStyle(cancel, isReady)}>取消排隊</button>;
}

const getStyle = (style, enabled) => (enabled ? style : { ...style, opacity: 0.4, cursor: 'not-allowed' });
const slot = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', gap: 6, height: 74, width: 260, flexShrink: 0 };
const btn = { padding: '12px 28px', fontSize: 16, height: 44, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', minWidth: 220 };
const line = { height: 44, lineHeight: '44px', fontSize: 18, fontWeight: 'bold', color: '#ffd166', whiteSpace: 'nowrap' };
const row = { display: 'flex', alignItems: 'center', gap: 10, whiteSpace: 'nowrap' };
const turn = { fontSize: 14, fontWeight: 'bold', color: '#ffd166' };
const cancel = { padding: '3px 12px', fontSize: 13, height: 24, cursor: 'pointer', borderRadius: 6, border: '1px solid #ffffff44', background: '#ffffff22', color: '#fff' };
