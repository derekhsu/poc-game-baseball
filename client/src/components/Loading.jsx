// client/src/components/Loading.jsx
import { useEffect, useState } from 'react';
import { leaveRoom } from '../socket';
import { useGameStore } from '../store/useGameStore';
import ModelLoadStatus from './ModelLoadStatus';
import SpectatorCount from './SpectatorCount';
import { getOpponentName } from './playerNames';

// 剛進來時「離開房間」不能按（毫秒）：它和邀請小畫面的「加入比賽」在同一個位置，連點兩下會離開剛進去的房間
const LEAVE_GUARD_MS = 1000;

/** 雙方已到齊，等兩人的模型都載入完；伺服器送出 game:ready 後自動進入比賽 */
export default function Loading() {
  const opponentLoaded = useGameStore((state) => state.opponentLoaded);
  const opponentName = useGameStore((state) => getOpponentName(state.names, state.seat));
  const [canLeave, setCanLeave] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setCanLeave(true), LEAVE_GUARD_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div style={styles.container}>
      <h1 style={styles.title}>⚾ 準備開始</h1>
      <div style={styles.line}>你：<ModelLoadStatus /></div>
      <div data-testid="opponent-status" style={styles.line}>{opponentName}：{opponentLoaded ? '已準備好' : '載入中...'}</div>
      <p style={styles.hint}>雙方都載入完成後會自動開始</p>
      <SpectatorCount />
      <button type="button" onClick={leaveRoom} disabled={!canLeave} style={canLeave ? styles.btn : { ...styles.btn, opacity: 0.4, cursor: 'not-allowed' }}>離開房間</button>
    </div>
  );
}

const styles = {
  container: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 12, fontFamily: 'sans-serif', background: '#1a1a2e', color: '#fff' },
  title: { fontSize: 36, marginBottom: 8 },
  line: { display: 'flex', alignItems: 'center', height: 32, fontSize: 14, color: '#ccc' },
  hint: { color: '#aaa' },
  btn: { padding: '10px 24px', fontSize: 14, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#444', color: '#fff' },
};
