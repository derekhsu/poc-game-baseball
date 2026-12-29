// 假的 Google：授權頁直接轉回網站，token 端點檢查收到的參數後發一個沒有簽章的 ID token。
// 只在 AUTH_ORIGINS 全部是 localhost 時，Worker 才會連到這裡（見 src/auth.js）。
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

export const CLIENT_ID = 'fake-client-id';
export const CLIENT_SECRET = 'fake-client-secret';
export const SESSION_KEY = 'fake-session-key';

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

export async function startFakeGoogle() {
  const codes = new Map(); // 授權碼 → { sub, nonce, redirectUri }
  const google = {
    sub: 'sub-1', // 下一次登入的人
    claims: {}, // 覆寫 ID token 的欄位
    mode: 'ok', // 'ok' | 'cancel'（使用者按取消）| 'error'（token 端點出錯）| 'hang'（不回應）| 'page'（停在授權頁）
    tokenRequests: [],
  };

  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/auth') {
      if (google.mode === 'page') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<p id="fake-google">假的 Google 授權頁</p>');
        return;
      }
      const query = url.searchParams;
      const back = new URL(query.get('redirect_uri'));
      back.searchParams.set('state', query.get('state'));
      if (google.mode === 'cancel') back.searchParams.set('error', 'access_denied');
      else {
        const code = `secretcode-${randomUUID()}`;
        codes.set(code, { sub: google.sub, nonce: query.get('nonce'), redirectUri: query.get('redirect_uri') });
        back.searchParams.set('code', code);
      }
      response.writeHead(302, { Location: back.href }).end();
      return;
    }
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const form = Object.fromEntries(new URLSearchParams(body));
      google.tokenRequests.push(form);
      if (google.mode === 'hang') return;
      const grant = codes.get(form.code);
      codes.delete(form.code);
      const isValid = google.mode !== 'error' && grant && form.client_id === CLIENT_ID && form.client_secret === CLIENT_SECRET
        && form.redirect_uri === grant.redirectUri && form.grant_type === 'authorization_code';
      if (!isValid) {
        response.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"invalid_grant"}');
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: grant.sub, nonce: grant.nonce, iat: now, exp: now + 3600, ...google.claims };
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id_token: `${b64({ alg: 'RS256' })}.${b64(claims)}.sig` }));
    });
  });

  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  google.env = (origins) => ({
    AUTH_ORIGINS: origins,
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
    SESSION_KEY,
    GOOGLE_AUTH_URL: `${origin}/auth`,
    GOOGLE_TOKEN_URL: `${origin}/token`,
  });
  google.origin = origin;
  google.stop = () => {
    server.closeAllConnections();
    return new Promise((resolve) => { server.close(resolve); });
  };
  return google;
}
