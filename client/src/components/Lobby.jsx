// client/src/components/Lobby.jsx
import { useEffect, useState } from 'react';
import { connect, requestRoom } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { loadPlayerModels } from '../scene/playerAssets';
import { getErrorText } from './errorText';
import AccountCorner from './AccountCorner';
import ClosingNotice from './ClosingNotice';
import ConnectionStatus from './ConnectionStatus';
import HowToPlay from './HowToPlay';
import ProfilePage from './ProfilePage';
import Invite from './Invite';
import NicknameField from './NicknameField';
import ModelLoadStatus from './ModelLoadStatus';
import PublicControl from './PublicControl';
import PublicRoomList from './PublicRoomList';
import QueueSlot from './QueueSlot';
import SpectatingControl from './SpectatingControl';

export default function Lobby() {
  const { roomId, gamePhase, connectionStatus, connectionLost, lobbyError, isRequestingRoom, opponentLeft, inviteRoomId, account, isProfileOpen, queue, closing, publicRooms, offlineReason } = useGameStore();
  // 連線狀態列已經顯示同一句話時不重複
  const notice = lobbyError === offlineReason ? null : lobbyError;
  const [joinId, setJoinId] = useState('');
  const [isCopied, setIsCopied] = useState(false);
  const shareUrl = roomId ? `${window.location.origin}?room=${roomId}` : '';

  // 分享連結（?room=）的自動加入由 socket.js 在連線成功後處理
  useEffect(() => {
    connect();
    loadPlayerModels(); // 先載入模型，縮短對手加入後的等待
  }, []);

  const canCreate = connectionStatus === 'open' && !isRequestingRoom;
  const canJoin = canCreate && joinId.trim() !== '';

  const handleCreate = () => {
    setIsCopied(false);
    requestRoom('room:create', { queue: true }); // 沒有名額時排隊
  };
  const handleJoin = () => {
    requestRoom('room:join', { roomId: joinId.trim().toUpperCase() });
  };
  const handleCopy = () => {
    navigator.clipboard.writeText(shareUrl);
    setIsCopied(true); // 不用 alert：提示視窗會停住整個頁面，太久沒關就無法回覆心跳，房間會消失
  };

  if (inviteRoomId) return <Invite />;

  if (gamePhase === 'waiting') {
    return (
      <div style={styles.container}>
        <h1 style={styles.title}>⚾ Baseball 1v1</h1>
        <p>房間代碼：<strong style={{ letterSpacing: 4, fontSize: 24 }}>{roomId}</strong></p>
        <p style={styles.label}>給對手的邀請連結</p>
        <code style={styles.url}>{shareUrl}</code>
        <button onClick={handleCopy} style={styles.btn}>{isCopied ? '已複製邀請連結' : '複製邀請連結'}</button>
        {/* 三種說明在同一個固定高度的位置，切換時不推動下面的開關 */}
        <div style={styles.waitingLine}>
          {closing ? <ClosingNotice /> : (
            <p role="status" style={opponentLeft ? styles.left : styles.hint}>
              {opponentLeft ? '對手離開了，繼續等待新的對手...' : '等待對手加入...'}
            </p>
          )}
        </div>
        <div style={styles.columns}>
          <PublicControl />
          <SpectatingControl />
        </div>
        <ModelLoadStatus />
      </div>
    );
  }

  if (account && isProfileOpen) return <ProfilePage />;

  return (
    <div style={styles.container}>
      <AccountCorner />
      <h1 style={styles.title}>⚾ Baseball 1v1</h1>
      <p style={styles.subtitle}>
        兩個人輪流投球與打擊的線上棒球
        <HowToPlay />
      </p>
      <div style={styles.notices}>
        {connectionLost && <p role="alert" style={styles.lost}>與伺服器的連線已中斷，已回到大廳</p>}
        {notice && <p role="alert" style={styles.lost}>{getErrorText(notice)}</p>}
        {queue && publicRooms?.waiting.length > 0 && <p style={styles.queueHint}>公開房間有人在等對手，直接加入不必排隊</p>}
      </div>
      <ConnectionStatus />
      <div style={{ ...styles.columns, gap: 40 }}>
        <div style={styles.actions}>
          <NicknameField disabled={isRequestingRoom} />
          <QueueSlot canCreate={canCreate} onCreate={handleCreate} />
          <div style={styles.divider} />
          <input
            value={joinId}
            onChange={(e) => setJoinId(e.target.value.toUpperCase())}
            placeholder="輸入房間代碼"
            style={styles.input}
            maxLength={6}
          />
          <button onClick={handleJoin} disabled={!canJoin} style={getBtnStyle(canJoin)}>加入房間（擔任打者）</button>
        </div>
        <PublicRoomList />
      </div>
      <ModelLoadStatus />
      <p style={styles.privacy}>
        測試期間會匿名記錄揮棒數據，用來調整難度。<a href="/privacy.html" target="_blank" rel="noopener" style={{ color: 'inherit' }}>隱私權政策</a>
      </p>
    </div>
  );
}

const getBtnStyle = (enabled) => (enabled ? styles.btn : { ...styles.btn, opacity: 0.4, cursor: 'not-allowed' });

const styles = {
  // safe：放不下時由上往下排並可以捲動，不會把標題與按鈕擠出畫面
  container: { position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'safe center', height: '100vh', overflowY: 'auto', gap: 14, fontFamily: 'sans-serif', background: '#1a1a2e', color: '#fff' },
  columns: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 14 },
  actions: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 },
  title: { fontSize: 36, marginBottom: 8 },
  subtitle: { fontSize: 14, color: '#aaa', marginTop: -8, flexShrink: 0 },
  btn: { padding: '12px 28px', fontSize: 16, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', minWidth: 220 },
  input: { padding: '10px 16px', fontSize: 20, borderRadius: 8, border: '2px solid #e94560', background: '#16213e', color: '#fff', textTransform: 'uppercase', textAlign: 'center', letterSpacing: 6, width: 220 },
  url: { background: '#16213e', padding: '8px 12px', borderRadius: 6, fontSize: 12, wordBreak: 'break-all', maxWidth: 360 },
  // 固定保留兩則的高度：提示出現或消失時，下面的按鈕與列表不會移位，才不會按到別間
  notices: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, height: 72, flexShrink: 0 },
  queueHint: { color: '#ffd166', fontSize: 14, fontWeight: 'bold' },
  lost: { background: '#ff6b6b22', border: '1px solid #ff6b6b', borderRadius: 8, padding: '6px 16px', fontSize: 14, lineHeight: '20px', fontWeight: 'bold' },
  label: { fontSize: 14, fontWeight: 'bold' },
  waitingLine: { display: 'flex', alignItems: 'center', height: 32, flexShrink: 0 },
  hint: { color: '#aaa' },
  left: { color: '#ffd166', fontWeight: 'bold' },
  privacy: { color: '#888', fontSize: 12 },
  divider: { width: 220, height: 1, background: '#ffffff22' },
};
