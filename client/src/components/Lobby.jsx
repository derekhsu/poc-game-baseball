// client/src/components/Lobby.jsx
import { useEffect, useState } from 'react';
import { connect, retryNow, send } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { loadPlayerModels } from '../scene/playerAssets';
import { getErrorText } from './errorText';
import ModelLoadStatus from './ModelLoadStatus';

export default function Lobby() {
  const { roomId, gamePhase, connectionStatus, offlineReason, connectionLost, setConnectionLost, lobbyError, setLobbyError } = useGameStore();
  const [joinId, setJoinId] = useState('');
  const [isCopied, setIsCopied] = useState(false);
  const shareUrl = roomId ? `${window.location.origin}?room=${roomId}` : '';

  // 分享連結（?room=）的自動加入由 socket.js 在連線成功後處理
  useEffect(() => {
    connect();
    loadPlayerModels(); // 先載入模型，縮短對手加入後的等待
  }, []);

  const isOnline = connectionStatus === 'open';
  const canJoin = isOnline && joinId.trim() !== '';

  const clearNotices = () => {
    setConnectionLost(false);
    setLobbyError(null);
  };
  const handleCreate = () => {
    clearNotices();
    setIsCopied(false);
    send('room:create');
  };
  const handleJoin = () => {
    clearNotices();
    send('room:join', { roomId: joinId.trim().toUpperCase() });
  };
  const handleCopy = () => {
    navigator.clipboard.writeText(shareUrl);
    setIsCopied(true); // 不用 alert：提示視窗會停住整個頁面，太久沒關就無法回覆心跳，房間會消失
  };

  if (gamePhase === 'waiting') {
    return (
      <div style={styles.container}>
        <h1 style={styles.title}>⚾ Baseball 1v1</h1>
        <p>房間代碼：<strong style={{ letterSpacing: 4, fontSize: 24 }}>{roomId}</strong></p>
        <code style={styles.url}>{shareUrl}</code>
        <button onClick={handleCopy} style={styles.btn}>{isCopied ? '已複製連結' : '複製連結'}</button>
        <p style={styles.hint}>等待對手加入...</p>
        <ModelLoadStatus />
      </div>
    );
  }

  return (
    <div style={styles.container}>
      <h1 style={styles.title}>⚾ Baseball 1v1</h1>
      {connectionLost && <p role="alert" style={styles.lost}>與伺服器的連線已中斷，已回到大廳</p>}
      {lobbyError && <p role="alert" style={styles.lost}>{getErrorText(lobbyError)}</p>}
      <ConnectionStatus status={connectionStatus} reason={offlineReason} />
      <button onClick={handleCreate} disabled={!isOnline} style={getBtnStyle(isOnline)}>建立房間（擔任投手）</button>
      <div style={styles.divider} />
      <input
        value={joinId}
        onChange={(e) => setJoinId(e.target.value.toUpperCase())}
        placeholder="輸入房間代碼"
        style={styles.input}
        maxLength={6}
      />
      <button onClick={handleJoin} disabled={!canJoin} style={getBtnStyle(canJoin)}>加入房間（擔任打者）</button>
      <ModelLoadStatus />
      <p style={styles.privacy}>測試期間會匿名記錄揮棒數據，用來調整難度；不記錄能識別你的資料。</p>
    </div>
  );
}

const STATUS_TEXT = {
  connecting: '正在連線到伺服器...',
  open: '已連上伺服器',
  offline: '連不上伺服器，會自動重試',
};
const REASONS_WITH_TEXT = new Set(['server_full', 'unreachable']); // 其餘原因只是一般的斷線
const STATUS_COLOR = { connecting: '#ffcc00', open: '#00ff88', offline: '#ff6b6b' };

// 高度固定，出現「立即重試」時下面的按鈕不會移位
function ConnectionStatus({ status, reason }) {
  return (
    <div role="status" data-testid="connection-status" style={styles.status}>
      <span style={{ ...styles.dot, background: STATUS_COLOR[status] }} />
      {status === 'offline' && REASONS_WITH_TEXT.has(reason) ? getErrorText(reason) : STATUS_TEXT[status]}
      {status === 'offline' && <button type="button" onClick={retryNow} style={styles.retry}>立即重試</button>}
    </div>
  );
}

const getBtnStyle = (enabled) => (enabled ? styles.btn : { ...styles.btn, opacity: 0.4, cursor: 'not-allowed' });

const styles = {
  container: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 14, fontFamily: 'sans-serif', background: '#1a1a2e', color: '#fff' },
  title: { fontSize: 36, marginBottom: 8 },
  btn: { padding: '12px 28px', fontSize: 16, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', minWidth: 220 },
  input: { padding: '10px 16px', fontSize: 20, borderRadius: 8, border: '2px solid #e94560', background: '#16213e', color: '#fff', textTransform: 'uppercase', textAlign: 'center', letterSpacing: 6, width: 220 },
  url: { background: '#16213e', padding: '8px 12px', borderRadius: 6, fontSize: 12, wordBreak: 'break-all', maxWidth: 360 },
  lost: { background: '#ff6b6b22', border: '1px solid #ff6b6b', borderRadius: 8, padding: '10px 16px', fontWeight: 'bold' },
  status: { display: 'flex', alignItems: 'center', gap: 8, height: 32, fontSize: 14, color: '#ccc' },
  dot: { width: 10, height: 10, borderRadius: '50%' },
  retry: { padding: '4px 12px', fontSize: 13, cursor: 'pointer', borderRadius: 6, border: '1px solid #ffffff44', background: '#ffffff22', color: '#fff' },
  hint: { color: '#aaa', marginTop: 4 },
  privacy: { color: '#888', fontSize: 12 },
  divider: { width: 220, height: 1, background: '#ffffff22', margin: '8px 0' },
};
