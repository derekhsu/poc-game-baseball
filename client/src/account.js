// 登入相關的純函式。登入本身在伺服器端（cloudflare/src/authRoutes.js），這裡只看結果。

/**
 * 第一則心跳的 account。
 * @returns {{ name: string | null, named: boolean, tag: string } | null | undefined} 物件是登入者、null 是訪客；
 *   undefined 代表這個網址或伺服器沒有登入，畫面不顯示按鈕。
 *   named 是帳號取過（或清空過）暱稱，這時以帳號為準；tag 是刪除帳號時帶回的代碼
 */
export function readAccount(message) {
  if (message.account === undefined) return undefined;
  if (!message.account) return null;
  const { account } = message;
  const name = (typeof account.name === 'string' && account.name) || null;
  return { name, named: account.named === true || name !== null, tag: typeof account.tag === 'string' ? account.tag : '' };
}

// 登入或刪除失敗時，伺服器轉回首頁並在網址上做記號
const RETURN_ERRORS = [['login', 'failed', 'login_failed'], ['account', 'delete_failed', 'delete_failed'], ['account', 'changed', 'account_changed']];

/** @returns {{ error: string, url: string } | null} 錯誤代碼（見 errorText.js）與去掉記號後的網址 */
export function readAuthReturn(href) {
  const url = new URL(href);
  const found = RETURN_ERRORS.find(([name, value]) => url.searchParams.get(name) === value);
  if (!found) return null;
  url.searchParams.delete(found[0]);
  return { error: found[2], url: url.href };
}

/** @param {string | null} inviteRoomId 從邀請小畫面登入時，登入後回到同一個邀請 */
export function getLoginUrl(inviteRoomId) {
  return inviteRoomId ? `/auth/login?room=${encodeURIComponent(inviteRoomId)}` : '/auth/login';
}
