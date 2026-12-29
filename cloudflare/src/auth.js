// cloudflare/src/auth.js
// Google 登入用到的純函式：設定、簽章的 cookie 與 ID token 的檢查。只用 Web 標準 API，Node.js 也能測。
// 授權碼、token、sub 與 cookie 不可進任何紀錄與錯誤訊息。

const GOOGLE = {
  authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  timeoutMs: 10000, // 與 Google 交換的逾時
};
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export const SESSION_COOKIE = '__Host-session';
export const LOGIN_COOKIE = '__Host-login';
export const SESSION_SEC = 30 * 24 * 3600;
export const LOGIN_SEC = 600;

const isOrigin = (text) => URL.canParse(text) && new URL(text).origin === text;

/**
 * 由環境變數讀出登入設定。缺任何一個時回傳 null，視為不提供登入。
 * GOOGLE_AUTH_URL 等三項只供測試用假的 Google，清單全部是 localhost 時才有效。
 */
export function readAuthConfig(env) {
  const origins = (env.AUTH_ORIGINS ?? '').split(',').map((text) => text.trim()).filter(isOrigin);
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, SESSION_KEY: sessionKey } = env;
  if (origins.length === 0 || !clientId || !clientSecret || !sessionKey) return null;
  const isLocal = origins.every((origin) => new URL(origin).hostname === 'localhost');
  return {
    origins,
    clientId,
    clientSecret,
    sessionKey,
    authUrl: (isLocal && env.GOOGLE_AUTH_URL) || GOOGLE.authUrl,
    tokenUrl: (isLocal && env.GOOGLE_TOKEN_URL) || GOOGLE.tokenUrl,
    timeoutMs: (isLocal && Number(env.AUTH_TIMEOUT_MS)) || GOOGLE.timeoutMs,
  };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** 不是合法的 base64url 時丟出例外 */
export const fromBase64Url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));

export const decodeJson = (text) => JSON.parse(decoder.decode(fromBase64Url(text)));

const hmacKey = (secret) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

/**
 * 內容加上 HMAC-SHA256 簽章。purpose 一起簽進去，兩種 cookie 才不能互相冒充。
 * @param {object} data 要含 exp（毫秒）
 */
export async function signToken(secret, purpose, data) {
  const payload = toBase64Url(encoder.encode(JSON.stringify(data)));
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(`${purpose}.${payload}`));
  return `${payload}.${toBase64Url(mac)}`;
}

/** 簽章正確而且還沒過期時回傳內容，否則 null */
export async function verifyToken(secret, purpose, token, now = Date.now()) {
  const [payload, mac, rest] = String(token ?? '').split('.');
  if (!payload || !mac || rest !== undefined) return null;
  try {
    const signed = encoder.encode(`${purpose}.${payload}`);
    if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret), fromBase64Url(mac), signed))) return null;
    const data = decodeJson(payload);
    return data.exp > now ? data : null;
  } catch {
    return null;
  }
}

const accountTagData = (id) => encoder.encode(`account-tag.${id}`);

/** 與帳號綁定的代碼，給用戶端在刪除帳號時帶回。只有 MAC，讀不出帳號編號 */
export async function accountTag(secret, id) {
  return toBase64Url(await crypto.subtle.sign('HMAC', await hmacKey(secret), accountTagData(id)));
}

export async function verifyAccountTag(secret, id, tag) {
  try {
    return await crypto.subtle.verify('HMAC', await hmacKey(secret), fromBase64Url(tag), accountTagData(id));
  } catch {
    return false; // 沒帶或不是 base64url
  }
}

export function readCookie(header, name) {
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

/** maxAge 為 0 時清除 */
export const serializeCookie = (name, value, maxAge) =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

/**
 * 檢查 ID token 的內容。token 是 Worker 以 HTTPS 直接向 Google 換來的，可以不驗簽章，但這五項一律要檢查。
 * @returns {string | null} 通過時回傳 sub
 */
export function checkClaims(claims, { clientId, nonce, now = Date.now() }) {
  if (!claims || !ISSUERS.includes(claims.iss) || claims.aud !== clientId || claims.nonce !== nonce) return null;
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return null;
  return typeof claims.sub === 'string' && claims.sub !== '' ? claims.sub : null;
}
