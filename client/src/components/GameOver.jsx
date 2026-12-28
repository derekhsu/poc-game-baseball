// client/src/components/GameOver.jsx
import { requestRematch } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { TEAM_NAMES, getMatchResult, getMyScore, getOpponentScore } from '../store/scoreSelectors';
import { getRematchView } from './rematchView';

// 勝負文案；鍵為 getMatchResult 的回傳值
const RESULT_TEXT = { win: '你贏了！🎉', lose: '你輸了 😢', draw: '平局 🤝' };

export default function GameOver() {
  const state = useGameStore();
  const { score, seat, winner, isSpectator } = state;
  if (isSpectator) return <SpectatorResult score={score} winner={winner} />;

  const myScore = getMyScore(score, seat);
  const oppScore = getOpponentScore(score, seat);
  // 勝負以伺服器送來的 winner 為準，不在用戶端比較分數
  const result = RESULT_TEXT[getMatchResult(winner, seat)];
  const { canRematch, message } = getRematchView(state);

  return (
    <div style={container}>
      <h1 style={{ fontSize: 48, marginBottom: 12 }}>{result}</h1>
      <p style={{ fontSize: 24, color: '#aaa', marginBottom: 28 }}>
        你 {myScore} — {oppScore} 對手
      </p>
      {/* 固定高度：說明出現時不推動按鈕 */}
      <p role="status" data-testid="rematch-status" style={status}>{message}</p>
      <button type="button" onClick={requestRematch} disabled={!canRematch} style={canRematch ? btn : { ...btn, opacity: 0.4, cursor: 'not-allowed' }}>再來一局</button>
      <button type="button" onClick={() => { window.location.href = '/'; }} style={{ ...btn, background: '#444', marginTop: 10 }}>回首頁</button>
    </div>
  );
}

function SpectatorResult({ score, winner }) {
  return (
    <div style={container}>
      <h1 style={{ fontSize: 48, marginBottom: 12 }}>{TEAM_NAMES[winner] ? `${TEAM_NAMES[winner]}獲勝！` : '平局 🤝'}</h1>
      <p style={{ fontSize: 24, color: '#aaa', marginBottom: 28 }}>
        {TEAM_NAMES.host} {score.host} — {score.guest} {TEAM_NAMES.guest}
      </p>
      <button onClick={() => { window.location.href = '/'; }} style={btn}>回大廳</button>
    </div>
  );
}

const container = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#1a1a2e', color: '#fff', fontFamily: 'sans-serif', gap: 4 };
const status = { height: 24, lineHeight: '24px', margin: '0 0 12px', fontSize: 16, fontWeight: 'bold', color: '#ffd166' };
const btn = { padding: '14px 32px', fontSize: 18, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', width: 200 };
