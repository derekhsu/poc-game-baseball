// client/src/components/PublicRoomList.jsx
import { Fragment, useEffect, useState } from 'react';
import { requestRoom } from '../socket';
import { useGameStore } from '../store/useGameStore';
import { getRowLines, hasNewRows, holdRows, toRows } from './roomRows';
import { getWaitedText } from './waitedText';
import VerifiedBadge from './VerifiedBadge';

const TICK_MS = 10000; // 等待時間只顯示到分鐘

/** 首頁的公開房間。列表由伺服器推送 */
export default function PublicRoomList() {
  const rooms = useGameStore((state) => state.publicRooms);
  const isRequesting = useGameStore((state) => state.isRequestingRoom);
  const isQueued = useGameStore((state) => Boolean(state.queue));
  const [heldRows, setHeldRows] = useState(null); // 游標在列表內時，進來那一刻的各列；不在時為 null
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  // 按「觀戰」後按上一頁：離開時收不到 pointerleave，要自己放掉舊的順序
  useEffect(() => {
    const release = (event) => event.persisted && setHeldRows(null);
    window.addEventListener('pageshow', release);
    return () => window.removeEventListener('pageshow', release);
  }, []);

  const latest = toRows(rooms);
  // 游標進來時還沒有任何房間：等第一批出現後，從那時開始維持順序
  if (heldRows?.length === 0 && latest.length > 0) setHeldRows(latest);
  const isHeld = heldRows?.length > 0;
  const rows = isHeld ? holdRows(heldRows, latest) : latest;

  // 收到列表後經過的時間要加上去；剛收到時 now 可能還是舊的
  const getText = ({ isGone, listId, waitedSec, watching }) => {
    if (isGone) return listId ? '已經無法加入' : '已經無法觀戰';
    return listId ? `等待對手，${getWaitedText(waitedSec + Math.max(now - rooms.receivedAt, 0) / 1000)}` : `比賽中，${watching} 人觀看`;
  };
  const hold = () => setHeldRows((held) => held ?? latest);
  // 觀戰與打開觀戰連結完全相同
  const handleClick = ({ listId, watchId }) => {
    if (listId) requestRoom('room:join_public', { listId });
    else {
      // 排隊中開新分頁：離開這一頁會失去順位
      const url = `/?watch=${encodeURIComponent(watchId)}`;
      if (isQueued) window.open(url, '_blank', 'noopener');
      else window.location.href = url;
    }
  };

  return (
    // 用 pointer 事件：觸控沒有停留，手指離開就會收到 leave。
    // 也聽 move：從上一頁還原時游標已經在列表內，不會再收到 enter
    <section data-testid="public-rooms" style={panel} onPointerEnter={hold} onPointerMove={hold} onPointerLeave={() => setHeldRows(null)}>
      <div style={header}>
        <h2 style={{ fontSize: 16 }}>公開房間</h2>
        {rooms && isHeld && hasNewRows(heldRows, latest) && <span style={{ fontSize: 12, color: '#ffcc00' }}>有新房間，移開游標後顯示</span>}
      </div>
      {!rooms && <p style={note}>連上伺服器後會顯示</p>}
      {rooms && rows.length === 0 && (
        <p style={note}>目前沒有公開房間。自己開一間並勾選「公開房間」，其他人就能在這裡加入</p>
      )}
      {rooms && (
        <ul style={list}>
          {rows.map((row) => {
            const isDisabled = Boolean(row.isGone || isRequesting); // 等加入的回應時去觀戰，會離開剛進去的房間
            return (
              <li key={row.id} style={{ ...rowStyle, ...(row.isGone && { color: '#888' }) }}>
                <RowText {...getRowLines(row, getText(row))} />
                <button type="button" disabled={isDisabled} onClick={() => handleClick(row)} style={getBtnStyle(row, isDisabled)}>
                  {row.listId ? '加入' : '觀戰'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// 有暱稱時分兩行，合起來仍比按鈕矮，列高不變；放不下的名字各自以「…」截斷
function RowText({ title, detail }) {
  if (!title) return <span>{detail}</span>;
  return (
    <div style={{ flex: 1, minWidth: 0, lineHeight: '14px' }}>
      <div style={titleLine}>
        {title.map(({ name, verified }, index) => (
          <Fragment key={index}>
            {index > 0 && <span style={{ color: '#aaa' }}>對</span>}
            <span style={ellipsis}>{name}</span>
            {/* 勾勾緊跟著名字，名字被截斷時它仍在 */}
            {verified && <span style={{ marginLeft: -2 }}><VerifiedBadge size={12} /></span>}
          </Fragment>
        ))}
      </div>
      <div style={{ fontSize: 12, color: '#aaa', whiteSpace: 'nowrap' }}>{detail}</div>
    </div>
  );
}

const titleLine = { display: 'flex', gap: 4, fontSize: 12, fontWeight: 'bold' };
const ellipsis = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

// 高度固定：列表更新時，旁邊的按鈕不會移位
const panel = { display: 'flex', flexDirection: 'column', gap: 10, width: 456, maxWidth: '90vw', height: 240, padding: 16, border: '1px solid #ffffff33', borderRadius: 8 };
const header = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', whiteSpace: 'nowrap' };
const note = { fontSize: 14, color: '#aaa', lineHeight: 1.6 };
const list = { listStyle: 'none', overflowY: 'auto', minHeight: 0, colorScheme: 'dark' }; // 很長時只在這個區塊內捲動
const rowStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 4px', borderTop: '1px solid #ffffff1a', fontSize: 14 };
const btn = { padding: '6px 16px', fontSize: 14, cursor: 'pointer', borderRadius: 6, border: 'none', background: '#e94560', color: '#fff', fontWeight: 'bold', flexShrink: 0 };
// 停用的按鈕不接收游標事件：有些瀏覽器在停用的按鈕上不送出 pointer 事件，會漏掉游標離開
const getBtnStyle = ({ listId }, isDisabled) => ({ ...btn, ...(!listId && { background: '#444' }), ...(isDisabled && { opacity: 0.4, pointerEvents: 'none' }) });
