// client/src/components/Lobby.jsx
import { useEffect, useState } from 'react';
import { connect, send } from '../socket';
import { useGameStore } from '../store/useGameStore';

export default function Lobby() {
  const { roomId, gamePhase } = useGameStore();
  const [joinId, setJoinId] = useState('');
  const shareUrl = roomId ? `${window.location.origin}?room=${roomId}` : '';

  useEffect(() => {
    connect();
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      send('room:join', { roomId: roomParam });
    }
  }, []);

  const handleCreate = () => send('room:create');
  const handleJoin = () => {
    if (joinId.trim()) send('room:join', { roomId: joinId.trim().toUpperCase() });
  };
  const handleCopy = () => {
    navigator.clipboard.writeText(shareUrl);
    alert('連結已複製！');
  };

  if (gamePhase === 'waiting') {
    return (
      <div style={styles.container}>
        <h1 style={styles.title}>⚾ Baseball 1v1</h1>
        <p>房間代碼：<strong style={{ letterSpacing: 4, fontSize: 24 }}>{roomId}</strong></p>
        <code style={styles.url}>{shareUrl}</code>
        <button onClick={handleCopy} style={styles.btn}>複製連結</button>
        <p style={styles.hint}>等待對手加入...</p>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      <h1 style={styles.title}>⚾ Baseball 1v1</h1>
      <button onClick={handleCreate} style={styles.btn}>建立房間（擔任投手）</button>
      <div style={styles.divider} />
      <input
        value={joinId}
        onChange={(e) => setJoinId(e.target.value.toUpperCase())}
        placeholder="輸入房間代碼"
        style={styles.input}
        maxLength={6}
      />
      <button onClick={handleJoin} style={styles.btn}>加入房間（擔任打者）</button>
    </div>
  );
}

const styles = {
  container: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 14, fontFamily: 'sans-serif', background: '#1a1a2e', color: '#fff' },
  title: { fontSize: 36, marginBottom: 8 },
  btn: { padding: '12px 28px', fontSize: 16, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', minWidth: 220 },
  input: { padding: '10px 16px', fontSize: 20, borderRadius: 8, border: '2px solid #e94560', background: '#16213e', color: '#fff', textTransform: 'uppercase', textAlign: 'center', letterSpacing: 6, width: 220 },
  url: { background: '#16213e', padding: '8px 12px', borderRadius: 6, fontSize: 12, wordBreak: 'break-all', maxWidth: 360 },
  hint: { color: '#aaa', marginTop: 4 },
  divider: { width: 220, height: 1, background: '#ffffff22', margin: '8px 0' },
};
