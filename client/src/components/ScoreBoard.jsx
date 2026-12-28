// client/src/components/ScoreBoard.jsx
import { useGameStore } from '../store/useGameStore';
import { TEAM_NAMES, getMyScore, getOpponentScore } from '../store/scoreSelectors';

export default function ScoreBoard() {
  const { count, score, inningHalf, role, seat, isSpectator } = useGameStore();
  const halfLabel = inningHalf === 'top' ? '▲' : '▼';

  return (
    <div style={board}>
      <Cell label="局" value={halfLabel + ' 1'} />
      <Divider />
      <Cell label="OUT" value={'●'.repeat(count.outs) + '○'.repeat(Math.max(0, 2 - count.outs))} />
      <Cell label="S" value={count.strikes} />
      <Cell label="B" value={count.balls} />
      <Divider />
      {/* 比分以席位為鍵，換局後兩欄的數值不對調。觀戰者沒有席位，以隊伍稱呼 */}
      {isSpectator ? (
        <>
          <Cell label={TEAM_NAMES.host} value={score.host} />
          <Cell label={TEAM_NAMES.guest} value={score.guest} />
        </>
      ) : (
        <>
          <Cell label="你" value={getMyScore(score, seat)} />
          <Cell label="對手" value={getOpponentScore(score, seat)} />
          <Divider />
          <Cell label="角色" value={role === 'pitcher' ? '🎯' : '🏏'} highlight />
        </>
      )}
    </div>
  );
}

function Cell({ label, value, highlight }) {
  return (
    <div style={cellStyle}>
      <span style={labelStyle}>{label}</span>
      <span style={{ ...valueStyle, color: highlight ? '#e94560' : '#fff' }}>{value}</span>
    </div>
  );
}

function Divider() {
  return <div style={{ width: 1, height: 40, background: '#ffffff22', margin: '0 4px' }} />;
}

const board = { position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 12, alignItems: 'center', background: '#000000cc', borderRadius: 10, padding: '8px 18px', color: '#fff', fontFamily: 'monospace', zIndex: 10, whiteSpace: 'nowrap' };
const cellStyle = { display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 32 };
const labelStyle = { fontSize: 10, color: '#999', textTransform: 'uppercase', letterSpacing: 1 };
const valueStyle = { fontSize: 18, fontWeight: 'bold', lineHeight: 1.4 };
