// client/src/components/Loading.jsx
import { leaveRoom } from '../socket';
import ClosingNotice from './ClosingNotice';
import { useGameStore } from '../store/useGameStore';
import ModelLoadStatus from './ModelLoadStatus';
import SpectatorCount from './SpectatorCount';
import VerifiedBadge from './VerifiedBadge';
import { getOpponentName } from './playerNames';
import { getOpponentSeat } from '../store/scoreSelectors';
import { useClickGuard } from './useClickGuard';

/** 雙方已到齊，等兩人的模型都載入完；伺服器送出 game:ready 後自動進入比賽 */
export default function Loading() {
  const opponentLoaded = useGameStore((state) => state.opponentLoaded);
  const opponentName = useGameStore((state) => getOpponentName(state.names, state.seat));
  const isVerified = useGameStore((state) => {
    const opponent = getOpponentSeat(state.seat);
    return Boolean(state.names[opponent]) && state.verified[opponent];
  });
  // 「離開房間」和邀請小畫面的「加入比賽」在同一個位置
  const canLeave = useClickGuard();
  const isClosing = useGameStore((state) => Boolean(state.closing));

  return (
    <div style={styles.container}>
      <h1 style={styles.title}>⚾ 準備開始</h1>
      <div style={styles.line}>你：<ModelLoadStatus /></div>
      <div data-testid="opponent-status" style={styles.line}>
        {opponentName}{isVerified && <span style={{ marginLeft: 4, display: 'flex' }}><VerifiedBadge /></span>}：{opponentLoaded ? '已準備好' : '載入中...'}
      </div>
      {/* 固定高度：預告出現時不推動「離開房間」 */}
      <div style={styles.hintLine}>
        {isClosing ? <ClosingNotice /> : <p style={styles.hint}>雙方都載入完成後會自動開始</p>}
      </div>
      <SpectatorCount />
      <button type="button" onClick={leaveRoom} disabled={!canLeave} style={canLeave ? styles.btn : { ...styles.btn, opacity: 0.4, cursor: 'not-allowed' }}>離開房間</button>
    </div>
  );
}

const styles = {
  container: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 12, fontFamily: 'sans-serif', background: '#1a1a2e', color: '#fff' },
  title: { fontSize: 36, marginBottom: 8 },
  line: { display: 'flex', alignItems: 'center', height: 32, fontSize: 14, color: '#ccc' },
  hintLine: { display: 'flex', alignItems: 'center', height: 32 },
  hint: { color: '#aaa' },
  btn: { padding: '10px 24px', fontSize: 14, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#444', color: '#fff' },
};
