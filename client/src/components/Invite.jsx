import { acceptInvite } from '../socket';
import { useGameStore } from '../store/useGameStore';
import AccountCorner from './AccountCorner';
import ConnectionStatus from './ConnectionStatus';
import { getErrorText } from './errorText';
import ModelLoadStatus from './ModelLoadStatus';
import NicknameField from './NicknameField';

/** 還沒取過名字的人從邀請連結進來時，先問暱稱。由 Lobby 顯示，連線與模型下載照常進行 */
export default function Invite() {
  const canJoin = useGameStore((state) => state.connectionStatus === 'open' && !state.isRequestingRoom);
  const isRequesting = useGameStore((state) => state.isRequestingRoom);
  const inviteRoomId = useGameStore((state) => state.inviteRoomId);
  const lobbyError = useGameStore((state) => state.lobbyError);

  return (
    <div data-testid="invite" style={container}>
      <AccountCorner inviteRoomId={inviteRoomId} />
      <h1 style={{ fontSize: 36, marginBottom: 8 }}>⚾ Baseball 1v1</h1>
      <p style={{ fontSize: 18 }}>你收到一場比賽的邀請</p>
      {lobbyError && <p role="alert" style={{ fontWeight: 'bold', color: '#ff6b6b' }}>{getErrorText(lobbyError)}</p>}
      <ConnectionStatus />
      <NicknameField disabled={isRequesting} onEnter={acceptInvite} />
      <button type="button" onClick={acceptInvite} disabled={!canJoin} style={canJoin ? btn : { ...btn, opacity: 0.4, cursor: 'not-allowed' }}>加入比賽</button>
      <ModelLoadStatus />
    </div>
  );
}

const container = { position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'safe center', height: '100vh', overflowY: 'auto', gap: 14, fontFamily: 'sans-serif', background: '#1a1a2e', color: '#fff' };
const btn = { padding: '12px 28px', fontSize: 16, cursor: 'pointer', borderRadius: 8, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', minWidth: 220 };
