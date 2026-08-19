// client/src/components/ScoreBoard.jsx
import { useGameStore } from '../store/useGameStore';

export default function ScoreBoard() {
  const { count, score, inningHalf, role } = useGameStore();
  const halfLabel = inningHalf === 'top' ? '▲' : '▼';

  return (
    <div style={board}>
      <Cell label="局" value={halfLabel + ' 1'} />
      <Divider />
      <Cell label="OUT" value={'●'.repeat(count.outs) + '○'.repeat(Math.max(0, 2 - count.outs))} />
      <Cell label="S" value={count.strikes} />
      <Cell label="B" value={count.balls} />
      <Divider />
      <Cell label="投手" value={score.pitcher} />
      <Cell label="打者" value={score.batter} />
      <Divider />
      <Cell label="你" value={role === 'pitcher' ? '🎯' : '🏏'} highlight />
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
