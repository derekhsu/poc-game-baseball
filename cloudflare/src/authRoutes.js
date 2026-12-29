// cloudflare/src/authRoutes.js
// /auth/* 的四個路徑。帳號資料在 Durable Object 裡，由呼叫端傳入的 accounts 讀寫。
import {
  LOGIN_COOKIE, LOGIN_SEC, SESSION_COOKIE, SESSION_SEC,
  checkClaims, decodeJson, readCookie, serializeCookie, signToken, toBase64Url, verifyAccountTag, verifyToken,
} from './auth.js';

const ROOM_CODE = /^[A-Z0-9_-]{6}$/; // 房間代碼的格式，見 server/room.js
const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_FORM_BYTES = 1024; // 刪除表單只有一個代碼

const reply = (status, text) => new Response(text, { status, headers: NO_STORE });

function redirect(location, cookies = [], status = 302) {
  const headers = new Headers({ ...NO_STORE, Location: location });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status, headers });
}

/** 首頁，帶回邀請代碼與失敗的記號。只用相對路徑，不接受任意網址 */
function home(room, params = {}) {
  const query = new URLSearchParams({ ...(room && { room }), ...params });
  return query.size > 0 ? `/?${query}` : '/';
}

/** 表單本文裡的代碼。沒有本文、超過上限或讀不出來時為 null */
async function readTag(request) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of request.body ?? []) {
      size += chunk.length;
      if (size > MAX_FORM_BYTES) return null;
      chunks.push(chunk);
    }
    return new URLSearchParams(await new Blob(chunks).text()).get('tag');
  } catch {
    return null;
  }
}

const randomText = () => toBase64Url(crypto.getRandomValues(new Uint8Array(24)));

/** 登入中的帳號編號；沒有、竄改或過期時為 null。帳號還在不在由呼叫端查 */
export async function readSession(request, config) {
  const token = readCookie(request.headers.get('Cookie'), SESSION_COOKIE);
  const session = await verifyToken(config.sessionKey, 'session', token);
  return typeof session?.id === 'string' ? session.id : null;
}

async function startLogin(url, config, origin) {
  const room = url.searchParams.get('room')?.toUpperCase();
  const state = randomText();
  const nonce = randomText();
  // state 與 nonce 放在簽章的 cookie：嘗試登入不寫資料庫
  const login = await signToken(config.sessionKey, 'login', {
    state, nonce, room: ROOM_CODE.test(room) ? room : null, exp: Date.now() + LOGIN_SEC * 1000,
  });
  const target = new URL(config.authUrl);
  target.search = new URLSearchParams({
    response_type: 'code', client_id: config.clientId, redirect_uri: `${origin}/auth/callback`, scope: 'openid', state, nonce,
    prompt: 'select_account', // 登出後想換帳號的人，只登入一個 Google 帳號時也要能選
  });
  return redirect(target.href, [serializeCookie(LOGIN_COOKIE, login, LOGIN_SEC)]);
}

/** 以授權碼向 Google 換 ID token，回傳 sub；任何一步不對都回傳 null */
async function fetchSub(code, nonce, config, origin) {
  const response = await fetch(config.tokenUrl, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, client_id: config.clientId, client_secret: config.clientSecret,
      redirect_uri: `${origin}/auth/callback`,
    }),
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  if (!response.ok) return null;
  const { id_token: token } = await response.json();
  return checkClaims(decodeJson(token.split('.')[1]), { clientId: config.clientId, nonce });
}

async function finishLogin(request, url, config, origin, accounts) {
  const token = readCookie(request.headers.get('Cookie'), LOGIN_COOKIE);
  const login = await verifyToken(config.sessionKey, 'login', token);
  // state 不符時不清除 cookie：兩個分頁同時登入時，它屬於另一個分頁，留著讓那一個完成
  if (!login || url.searchParams.get('state') !== login.state) return redirect(home(null, { login: 'failed' }));

  const used = serializeCookie(LOGIN_COOKIE, '', 0);
  const failed = () => redirect(home(login.room, { login: 'failed' }), [used]);
  const code = url.searchParams.get('code');
  if (!code) return failed(); // 使用者按了取消
  try {
    const sub = await fetchSub(code, login.nonce, config, origin);
    const id = sub && (await accounts.signIn(sub));
    if (!id) return failed();
    const session = await signToken(config.sessionKey, 'session', { id, exp: Date.now() + SESSION_SEC * 1000 });
    return redirect(home(login.room), [serializeCookie(SESSION_COOKIE, session, SESSION_SEC), used]);
  } catch {
    // 逾時、連不上與回應格式不對。不記錄例外的內容，裡面可能有授權碼或 token
    console.log('登入沒有完成');
    return failed();
  }
}

/**
 * @param {Request} request
 * @param {ReturnType<import('./auth.js').readAuthConfig>} config
 * @param {{ signIn: (sub: string) => Promise<string | null>, deleteAccount: (id: string) => Promise<boolean> }} accounts
 */
export async function handleAuth(request, config, accounts) {
  const url = new URL(request.url);
  // 網址取自清單，不由請求的 Host 組成；不在清單裡的網址沒有登入
  const origin = config?.origins.find((item) => item === url.origin);
  if (!origin) return reply(404, '找不到');

  const route = url.pathname.slice('/auth/'.length);
  const method = { login: 'GET', callback: 'GET', logout: 'POST', delete: 'POST' }[route];
  if (!method) return reply(404, '找不到');
  if (request.method !== method) return reply(405, '不支援的方法');

  if (route === 'login') return startLogin(url, config, origin);
  if (route === 'callback') return finishLogin(request, url, config, origin, accounts);

  if (!config.origins.includes(request.headers.get('Origin'))) return reply(403, '來源不符');
  const clear = serializeCookie(SESSION_COOKIE, '', 0);
  if (route === 'delete') {
    const id = await readSession(request, config);
    // 畫面上的帳號要和 cookie 的相同：舊分頁可能還顯示著另一個帳號。不符時什麼都不動
    const tag = await readTag(request);
    if (!id || !(await verifyAccountTag(config.sessionKey, id, tag))) return redirect(home(null, { account: 'changed' }), [], 303);
    // 刪除失敗時保留登入，才能再試一次。Durable Object 重新啟動等情況會丟出例外
    const isDeleted = await accounts.deleteAccount(id).catch(() => false);
    if (!isDeleted) return redirect(home(null, { account: 'delete_failed' }), [], 303);
  }
  return redirect('/', [clear], 303);
}
