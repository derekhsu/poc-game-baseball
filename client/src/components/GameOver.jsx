// client/src/components/GameOver.jsx
import { useGameStore } from '../store/useGameStore';

export default function GameOver() {
  const { score, role } = useGameStore();
  const myScore = role === 'pitcher' ? score.pitcher : score.batter;
  const oppScore = role === 'pitcher' ? score.batter : score.pitcher;
  const result = myScore > oppScore ? '你贏了！🎉' : myScore < oppScore ? '你輸了 😢' : '平局 🤝';

  return (
    <div style={container}>
      <h1 style={{ fontSize: 48, marginBottom: 12 }}>{result}</h1>
      <p style={{ fontSize: 24, color: '#aaa', marginBottom: 28 }}>
        {role === 'pitcher' ? '投手' : '打者'} {myScore} — {oppScore} {role === 'pitcher' ? '打者' : '投手'}
      </p>
      <button onClick={() => window.location.reload()} style={btn}>再來一局</button>
      <button onClick={() => { window.location.href = '/'; }} style={{ ...btn, background: '#444', marginTop: 10 }}>離開</button>
    </div>
  );
}

const container = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#1a1a2e', color: '#fff', fontFamily: 'sans-serif', gap: 4 };
const btn = { padding: '14px 32px', fontSize: 18, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', width: 200 };
