// client/src/components/Watch.jsx
import { useEffect } from 'react';
import { connectToWatch, restartWatching } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { loadPlayerModels } from '../scene/playerAssets';
import ConnectionStatus from './ConnectionStatus';
import ModelLoadStatus from './ModelLoadStatus';
import { getWatchText, isWatchOver } from './watchText';

/** 觀戰者在比賽畫面之外看到的頁面：進場、等待開始、重新連線與無法繼續的原因 */
export default function Watch() {
  const status = useGameStore((state) => state.watchStatus);
  const isOver = isWatchOver(status);

  useEffect(() => {
    connectToWatch(); // 已經結束時不會連線
    if (!isOver) loadPlayerModels();
  }, [isOver]);

  return (
    <div style={container}>
      <h1 style={{ fontSize: 36, marginBottom: 8 }}>⚾ 觀戰</h1>
      <p role={isOver ? 'alert' : 'status'} data-testid="watch-status" style={{ fontSize: 18 }}>{getWatchText(status)}</p>
      {isOver
        ? <button type="button" onClick={restartWatching} style={btn}>再試一次</button>
        : <><ConnectionStatus /><ModelLoadStatus /></>}
      <button type="button" onClick={() => { window.location.href = '/'; }} style={{ ...btn, background: '#444' }}>回大廳</button>
    </div>
  );
}

const container = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 14, fontFamily: 'sans-serif', background: '#1a1a2e', color: '#fff' };
const btn = { padding: '12px 28px', fontSize: 16, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', minWidth: 220 };
