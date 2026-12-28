// client/src/components/GameOver.jsx
import { useGameStore } from '../store/useGameStore';
import { TEAM_NAMES, getMatchResult, getMyScore, getOpponentScore } from '../store/scoreSelectors';

// 勝負文案；鍵為 getMatchResult 的回傳值
const RESULT_TEXT = { win: '你贏了！🎉', lose: '你輸了 😢', draw: '平局 🤝' };

export default function GameOver() {
  const { score, seat, winner, isSpectator } = useGameStore();
  if (isSpectator) return <SpectatorResult score={score} winner={winner} />;

  const myScore = getMyScore(score, seat);
  const oppScore = getOpponentScore(score, seat);
  // 勝負以伺服器送來的 winner 為準，不在用戶端比較分數
  const result = RESULT_TEXT[getMatchResult(winner, seat)];

  return (
    <div style={container}>
      <h1 style={{ fontSize: 48, marginBottom: 12 }}>{result}</h1>
      <p style={{ fontSize: 24, color: '#aaa', marginBottom: 28 }}>
        你 {myScore} — {oppScore} 對手
      </p>
      <button onClick={() => window.location.reload()} style={btn}>再來一局</button>
      <button onClick={() => { window.location.href = '/'; }} style={{ ...btn, background: '#444', marginTop: 10 }}>離開</button>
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
const btn = { padding: '14px 32px', fontSize: 18, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', width: 200 };
