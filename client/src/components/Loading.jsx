// client/src/components/Loading.jsx
import { leaveRoom } from '../socket';
import { useGameStore } from '../store/useGameStore';
import ModelLoadStatus from './ModelLoadStatus';
import SpectatorCount from './SpectatorCount';

/** 雙方已到齊，等兩人的模型都載入完；伺服器送出 game:ready 後自動進入比賽 */
export default function Loading() {
  const opponentLoaded = useGameStore((state) => state.opponentLoaded);
  return (
    <div style={styles.container}>
      <h1 style={styles.title}>⚾ 準備開始</h1>
      <div style={styles.line}>你：<ModelLoadStatus /></div>
      <div data-testid="opponent-status" style={styles.line}>對手：{opponentLoaded ? '已準備好' : '載入中...'}</div>
      <p style={styles.hint}>雙方都載入完成後會自動開始</p>
      <SpectatorCount />
      <button type="button" onClick={leaveRoom} style={styles.btn}>離開房間</button>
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
