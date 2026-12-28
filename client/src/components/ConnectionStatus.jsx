// client/src/components/ConnectionStatus.jsx
import { retryNow } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { getErrorText } from './errorText';

const STATUS_TEXT = {
  connecting: '正在連線到伺服器...',
  open: '已連上伺服器',
  offline: '連不上伺服器，會自動重試',
};
const REASONS_WITH_TEXT = new Set(['server_full', 'unreachable']); // 其餘原因只是一般的斷線
const STATUS_COLOR = { connecting: '#ffcc00', open: '#00ff88', offline: '#ff6b6b' };

/** 與伺服器的連線狀態。高度固定，出現「立即重試」時下面的按鈕不會移位 */
export default function ConnectionStatus() {
  const status = useGameStore((state) => state.connectionStatus);
  const reason = useGameStore((state) => state.offlineReason);
  return (
    <div role="status" data-testid="connection-status" style={row}>
      <span style={{ ...dot, background: STATUS_COLOR[status] }} />
      {status === 'offline' && REASONS_WITH_TEXT.has(reason) ? getErrorText(reason) : STATUS_TEXT[status]}
      {status === 'offline' && <button type="button" onClick={retryNow} style={retry}>立即重試</button>}
    </div>
  );
}

const row = { display: 'flex', alignItems: 'center', gap: 8, height: 32, fontSize: 14, color: '#ccc' };
const dot = { width: 10, height: 10, borderRadius: '50%' };
const retry = { padding: '4px 12px', fontSize: 13, cursor: 'pointer', borderRadius: 6, border: '1px solid #ffffff44', background: '#ffffff22', color: '#fff' };
