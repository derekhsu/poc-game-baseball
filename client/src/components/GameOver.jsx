// client/src/components/GameOver.jsx
import { requestRematch } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { TEAM_NAMES, getMatchResult, getMyScore, getOpponentScore, getOpponentSeat } from '../store/scoreSelectors';
import VerifiedBadge from './VerifiedBadge';
import Chat from './Chat';
import { getOpponentName, getTeamName } from './playerNames';
import { getRematchView } from './rematchView';

// 勝負文案；鍵為 getMatchResult 的回傳值
const RESULT_TEXT = { win: '你贏了！🎉', lose: '你輸了 😢', draw: '平局 🤝' };

export default function GameOver() {
  const state = useGameStore();
  const { score, seat, winner, isSpectator, names, verified } = state;
  // 勾勾只跟著暱稱
  const badge = (team, size) => names[team] && verified[team] && <> <VerifiedBadge size={size} /></>;
  if (isSpectator) return <SpectatorResult score={score} winner={winner} names={names} badge={badge} />;

  const myScore = getMyScore(score, seat);
  const oppScore = getOpponentScore(score, seat);
  // 勝負以伺服器送來的 winner 為準，不在用戶端比較分數
  const result = RESULT_TEXT[getMatchResult(winner, seat)];
  const { canRematch, message } = getRematchView(state);

  return (
    <div style={container}>
      <h1 style={{ fontSize: 48, marginBottom: 12 }}>{result}</h1>
      <p style={{ fontSize: 24, color: '#aaa', marginBottom: 28 }}>
        你 {myScore} — {oppScore} <span style={nameText}>{getOpponentName(names, seat)}</span>{badge(getOpponentSeat(seat), 18)}
      </p>
      {/* 固定高度：說明出現時不推動按鈕 */}
      <p role="status" data-testid="rematch-status" style={status}>{message}</p>
      <button type="button" onClick={requestRematch} disabled={!canRematch} style={canRematch ? btn : { ...btn, opacity: 0.4, cursor: 'not-allowed' }}>再來一局</button>
      <button type="button" onClick={() => { window.location.href = '/'; }} style={{ ...btn, background: '#444', marginTop: 10 }}>回首頁</button>
      {/* 絕對定位，不推動中間的內容與按鈕；放在說明那一行下面、按鈕左側 */}
      <Chat side="result" />
    </div>
  );
}

function SpectatorResult({ score, winner, names, badge }) {
  return (
    <div style={container}>
      <h1 style={{ fontSize: 48, marginBottom: 12, whiteSpace: 'nowrap' }}>
        {TEAM_NAMES[winner] ? (
          // 有暱稱時前後空一格：「紅隊 阿明 獲勝！」
          <><span style={winnerText}>{getTeamName(names, winner)}</span>{badge(winner, 32)}{names[winner] ? ' ' : ''}獲勝！</>
        ) : '平局 🤝'}
      </h1>
      <p style={{ fontSize: 24, color: '#aaa', marginBottom: 28 }}>
        <span style={nameText}>{getTeamName(names, 'host')}</span>{badge('host', 18)} {score.host} — {score.guest}{' '}
        <span style={nameText}>{getTeamName(names, 'guest')}</span>{badge('guest', 18)}
      </p>
      <button onClick={() => { window.location.href = '/'; }} style={btn}>回大廳</button>
    </div>
  );
}

const container = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#1a1a2e', color: '#fff', fontFamily: 'sans-serif', gap: 4 };
// 很寬的名字（例如表情符號）截斷，不換行
const nameText = { display: 'inline-block', maxWidth: '40vw', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom' };
// 標題裡的贏家，留下「獲勝！」與兩側的空間
const winnerText = { ...nameText, maxWidth: 'calc(100vw - 300px)' };
const status = { whiteSpace: 'nowrap', height: 24, lineHeight: '24px', margin: '0 0 12px', fontSize: 16, fontWeight: 'bold', color: '#ffd166' };
const btn = { padding: '14px 32px', fontSize: 18, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', width: 200 };
