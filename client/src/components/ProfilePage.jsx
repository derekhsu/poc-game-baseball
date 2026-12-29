import { useEffect, useRef, useState } from 'react';
import { requestProfile } from '../socket';
import { useGameStore } from '../store/useGameStore';
import VerifiedBadge from './VerifiedBadge';
import { useClickGuard } from './useClickGuard';
import { formatDay, formatSince, getOpponentLabel, getResult, getWinRate } from './profileText';

const RESULT = { win: ['勝', '#6ee08a'], lose: ['敗', '#ff8a8a'], draw: ['和', '#ddd'] };

/** 個人頁面：首頁裡的一個畫面，只有自己看得到。登出與刪除是整頁送出，回來時會重新連線 */
export default function ProfilePage() {
  const name = useGameStore((state) => state.account?.name);
  const tag = useGameStore((state) => state.account?.tag); // 畫面上這個帳號的代碼，伺服器比對後才刪除
  const setProfileOpen = useGameStore((state) => state.setProfileOpen);
  const connectionStatus = useGameStore((state) => state.connectionStatus);
  const profile = useGameStore((state) => state.profile);
  // 刪除要在畫面裡再確認一次。記住是哪個帳號：重新連線後若換成別的帳號，確認框要關掉
  const [confirmingTag, setConfirmingTag] = useState(null);
  const isConfirming = confirmingTag !== null && confirmingTag === tag;

  // 「登出」和首頁右上角的「個人頁面」位置重疊
  const canLogout = useClickGuard();
  const [isDeleting, setDeleting] = useState(false); // 送出後不能再按，第二次送出會被當成沒有刪除
  const isSubmitted = useRef(false);

  // 從上一頁快取還原時元件狀態還在，要能再按
  useEffect(() => {
    const reset = (event) => {
      if (!event.persisted) return;
      isSubmitted.current = false;
      setDeleting(false);
    };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  const handleDelete = (event) => {
    if (isSubmitted.current) event.preventDefault();
    isSubmitted.current = true;
    setDeleting(true); // 表單已經在送出中，這時停用按鈕不影響送出
  };

  // 打開時要一次；斷線後重新連上再要一次
  useEffect(() => {
    requestProfile();
  }, [connectionStatus]);

  const data = profile?.status === 'ready' ? profile.data : null;

  return (
    <div data-testid="profile" style={page}>
      <div style={content}>
        <header style={header}>
          <button type="button" onClick={() => setProfileOpen(false)} style={{ ...plain, justifySelf: 'start' }}>← 回首頁</button>
          <div style={{ minWidth: 0, textAlign: 'center' }}>
            <h1 style={title}>
              <span style={titleText}>{name ?? '還沒取暱稱'}</span>
              <VerifiedBadge size={18} />
            </h1>
            <p style={since}>{formatSince(data?.since)}</p>
          </div>
          <form method="post" action="/auth/logout" style={{ justifySelf: 'end' }}>
            <button type="submit" disabled={!canLogout} style={canLogout ? logout : { ...logout, ...disabled }}>登出</button>
          </form>
        </header>

        {isConfirming ? (
          <div style={center}>
            <form method="post" action="/auth/delete" data-testid="delete-confirm" onSubmit={handleDelete} style={confirm}>
              <input type="hidden" name="tag" value={tag ?? ''} />
              <h2 style={{ fontSize: 18 }}>要刪除帳號嗎？</h2>
              <p style={note}>伺服器上的帳號資料（Google 帳號識別碼、暱稱、加入日期）與你的戰績會刪除，不能復原。<br />對手的紀錄裡仍保留那幾場的日期與比分，你會顯示為「已刪除的玩家」。</p>
              <div style={{ display: 'flex', gap: 14 }}>
                <button type="button" onClick={() => setConfirmingTag(null)} style={logout}>取消</button>
                <button type="submit" disabled={isDeleting} style={isDeleting ? { ...danger, ...disabled } : danger}>確定刪除</button>
              </div>
            </form>
          </div>
        ) : data ? (
          <Record data={data} />
        ) : (
          <Waiting status={profile?.status} />
        )}

        <footer style={footer}>
          <span>只有你看得到這一頁。暱稱在首頁修改。</span>
          <a href="/privacy.html" target="_blank" rel="noopener" style={link}>隱私權政策</a>
          <button type="button" onClick={() => setConfirmingTag(tag)} disabled={isConfirming} style={remove}>刪除帳號</button>
        </footer>
      </div>
    </div>
  );
}

function Waiting({ status }) {
  return (
    <div data-testid="profile-status" role="status" style={{ ...box, ...center, flexDirection: 'column', gap: 14 }}>
      {status === 'failed' && (
        <>
          <p style={note}>讀不到戰績。</p>
          <button type="button" onClick={requestProfile} style={logout}>再試一次</button>
        </>
      )}
      {status === 'offline' && <p style={note}>連不上伺服器，連上後會自動讀取。</p>}
      {status !== 'failed' && status !== 'offline' && <p style={note}>讀取中…</p>}
    </div>
  );
}

function Record({ data }) {
  const { wins, losses, draws, runsFor, runsAgainst, recent } = data;
  return (
    <>
      <div data-testid="totals" style={{ ...box, ...totals }}>
        <Total label="場次" value={wins + losses + draws} />
        <Total label="勝" value={wins} color={wins > 0 ? RESULT.win[1] : undefined} />
        <Total label="敗" value={losses} color={losses > 0 ? RESULT.lose[1] : undefined} />
        <Total label="和" value={draws} />
        <Total label="勝率" value={getWinRate(data)} />
        <Total label="總得分：總失分" value={`${runsFor}：${runsAgainst}`} />
      </div>
      {recent.length === 0 ? (
        <div style={{ ...box, ...center, flexDirection: 'column', gap: 14, textAlign: 'center' }}>
          <h2 style={{ fontSize: 16 }}>還沒有計入戰績的比賽</h2>
          <p style={note}>雙方都登入，而且打完整場，才會記在這裡。<br />對手是訪客，或有人中途離開，都不計輸贏。</p>
        </div>
      ) : (
        <section style={{ ...box, ...games }}>
          <h2 style={{ fontSize: 15, marginBottom: 8 }}>最近的比賽</h2>
          {/* 場次多時只在這裡捲動，登出與刪除不會被擠出畫面 */}
          <ul data-testid="recent" style={list}>
            {recent.map((game, index) => {
              const [label, color] = RESULT[getResult(game.score, game.opponentScore)];
              return (
                <li key={index} style={row}>
                  <span style={{ color: '#aaa' }}>{formatDay(game.day)}</span>
                  <strong style={{ color }}>{label}</strong>
                  <span>{game.score}：{game.opponentScore}</span>
                  <span style={{ ...opponent, ...(!game.opponent && { color: '#888' }) }}>{getOpponentLabel(game)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

function Total({ label, value, color }) {
  return (
    <div style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
      <div style={{ fontSize: 24, fontWeight: 'bold', color }}>{value}</div>
      <div style={{ fontSize: 12, color: '#aaa' }}>{label}</div>
    </div>
  );
}

const page = { display: 'flex', justifyContent: 'center', height: '100vh', overflowY: 'auto', padding: '32px 16px', fontFamily: 'sans-serif', background: '#1a1a2e', color: '#fff' };
const content = { display: 'flex', flexDirection: 'column', gap: 18, width: 720, maxWidth: '100%', minHeight: 0 };
const header = { display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 12 };
const title = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 26 };
const titleText = { maxWidth: 'min(400px, 60vw)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const since = { fontSize: 12, color: '#aaa', minHeight: 15 }; // 資料到了才有內容，先留高度
const plain = { background: 'none', border: 'none', color: '#fff', fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap' };
const logout = { padding: '8px 36px', fontSize: 14, cursor: 'pointer', borderRadius: 6, border: '1px solid #ffffff55', background: 'transparent', color: '#fff', whiteSpace: 'nowrap' };
const box = { border: '1px solid #ffffff22', borderRadius: 8 };
const center = { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' };
const totals = { display: 'flex', justifyContent: 'space-around', alignItems: 'center', padding: '16px 8px', gap: 8 };
const games = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '14px 18px' };
const list = { listStyle: 'none', flex: 1, minHeight: 0, overflowY: 'auto', colorScheme: 'dark' };
const row = { display: 'grid', gridTemplateColumns: '80px 56px 90px minmax(0, 1fr)', alignItems: 'center', height: 36, flexShrink: 0, borderTop: '1px solid #ffffff1a', fontSize: 14 };
const opponent = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const confirm = { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: 24, border: '1px solid #ff6b6b', borderRadius: 8, textAlign: 'center' };
const disabled = { opacity: 0.4, cursor: 'not-allowed' };
const note = { fontSize: 14, color: '#ccc', lineHeight: 1.7 };
const danger = { ...logout, border: 'none', background: '#e94560', fontWeight: 'bold' };
const footer = { display: 'flex', alignItems: 'center', gap: 16, fontSize: 12, color: '#aaa' };
const link = { color: '#aaa' };
const remove = { ...plain, marginLeft: 'auto', color: '#ff8a8a', fontSize: 12, fontWeight: 'bold' };
