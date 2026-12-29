import { useGameStore } from '../store/useGameStore';
import { getLoginUrl } from '../account';
import VerifiedBadge from './VerifiedBadge';

/**
 * 首頁與邀請小畫面的右上角：沒登入時是登入按鈕，登入後是自己的名字。這裡不能登入時什麼都不顯示。
 * 獨立定位，不推動其他按鈕。
 * @param {{ inviteRoomId?: string | null }} props 邀請小畫面傳入代碼，登入後回到同一個邀請
 */
export default function AccountCorner({ inviteRoomId = null }) {
  const account = useGameStore((state) => state.account);
  const setProfileOpen = useGameStore((state) => state.setProfileOpen);
  if (account === undefined) return null;

  if (!account) {
    return (
      <a data-testid="google-login" href={getLoginUrl(inviteRoomId)} style={{ ...corner, ...google }}>
        <GoogleLogo />使用 Google 帳戶登入
      </a>
    );
  }
  const name = (
    <span style={nameRow}>
      {account.name && <span style={nameText}>{account.name}</span>}
      <VerifiedBadge />
    </span>
  );
  if (inviteRoomId) {
    // 還沒取暱稱時只有勾勾看不出意思，加上文字
    return <div data-testid="account" style={{ ...corner, ...own, gap: 6 }}>{name}{!account.name && '已登入'}</div>;
  }
  return (
    // className：畫面窄時改成兩行，樣式在 index.html
    <button type="button" data-testid="account" className="account-own" onClick={() => setProfileOpen(true)} style={{ ...corner, ...own, cursor: 'pointer' }}>
      {name}<span>個人頁面 →</span>
    </button>
  );
}

function GoogleLogo() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const corner = { position: 'absolute', top: 16, right: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 40, padding: '0 14px', borderRadius: 6, fontSize: 14, fontWeight: 'bold', whiteSpace: 'nowrap', zIndex: 1 };
const google = { background: '#fff', color: '#1f1f1f', textDecoration: 'none', gap: 10 };
const nameRow = { display: 'flex', alignItems: 'center', gap: 6 };
const own = { background: 'transparent', color: '#fff', border: '1px solid #ffffff55', fontFamily: 'inherit' };
// 12 個全形字放得下；更寬的（例如表情符號）截斷
const nameText = { maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' };
