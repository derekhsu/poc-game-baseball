// client/src/components/ScoreBoard.jsx
import { useGameStore } from '../store/useGameStore';
import { getMyScore, getOpponentScore, getOpponentSeat } from '../store/scoreSelectors';
import VerifiedBadge from './VerifiedBadge';
import { getOpponentName, getTeamName } from './playerNames';

export default function ScoreBoard() {
  const { count, score, inningHalf, role, seat, isSpectator, names, verified } = useGameStore();
  const opponentSeat = getOpponentSeat(seat);
  const halfLabel = inningHalf === 'top' ? '▲' : '▼';
  const isBadged = (team) => Boolean(names[team]) && verified[team];

  return (
    <div data-testid="scoreboard" style={board}>
      <Cell label="局" value={halfLabel + ' 1'} />
      <Divider />
      <Cell label="OUT" value={'●'.repeat(count.outs) + '○'.repeat(Math.max(0, 2 - count.outs))} />
      <Cell label="S" value={count.strikes} />
      <Cell label="B" value={count.balls} />
      <Divider />
      {/* 比分以席位為鍵，換局後兩欄的數值不對調。觀戰者沒有席位，以隊伍稱呼 */}
      {isSpectator ? (
        <>
          {['host', 'guest'].map((team) => (
            <Cell key={team} testId={`score-${team}`} label={getTeamName(names, team)} value={score[team]} nameWidth={names[team] && 168 + (isBadged(team) ? BADGE_WIDTH : 0)} verified={isBadged(team)} />
          ))}
        </>
      ) : (
        <>
          <Cell testId={`score-${seat}`} label="你" value={getMyScore(score, seat)} />
          <Cell testId={`score-${opponentSeat}`} label={getOpponentName(names, seat)} value={getOpponentScore(score, seat)} nameWidth={names[opponentSeat] && 144 + (isBadged(opponentSeat) ? BADGE_WIDTH : 0)} verified={isBadged(opponentSeat)} />
          <Divider />
          <Cell testId="role" label="角色" value={role === 'pitcher' ? '🎯' : '🏏'} highlight />
        </>
      )}
    </div>
  );
}

const BADGE_WIDTH = 16; // 勾勾與間隔佔的寬度，有勾勾時名字欄跟著加寬

// nameWidth：標籤是暱稱時給固定寬度，放不下以「…」截斷，記分板的寬度才不會跟著名字跳動
function Cell({ testId, label, value, highlight, nameWidth, verified }) {
  return (
    <div data-testid={testId} style={nameWidth ? { ...cellStyle, width: nameWidth } : cellStyle}>
      {nameWidth ? (
        <span style={nameRow}>
          <span style={nameStyle}>{label}</span>
          {verified && <VerifiedBadge size={12} />}
        </span>
      ) : <span style={labelStyle}>{label}</span>}
      <span style={{ ...valueStyle, color: highlight ? '#e94560' : '#fff' }}>{value}</span>
    </div>
  );
}

function Divider() {
  return <div style={{ width: 1, height: 40, background: '#ffffff22', margin: '0 4px' }} />;
}

const board = { position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 12, alignItems: 'center', background: '#000000cc', borderRadius: 10, padding: '8px 18px', color: '#fff', fontFamily: 'monospace', zIndex: 10, whiteSpace: 'nowrap', width: 'max-content' };
const cellStyle = { display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 32 };
const labelStyle = { fontSize: 10, color: '#999', textTransform: 'uppercase', letterSpacing: 1 };
const nameRow = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, maxWidth: '100%' };
// 暱稱照原樣顯示，不可套用 labelStyle 的轉大寫
const nameStyle = { fontSize: 11, color: '#ccc', fontFamily: 'sans-serif', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
const valueStyle = { fontSize: 18, fontWeight: 'bold', lineHeight: 1.4 };
