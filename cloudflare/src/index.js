// cloudflare/src/index.js
// 線上版的轉接層：把 Cloudflare 的 WebSocket 接到 server/gameServer.js。規則與房間和本機的 Node.js 伺服器共用。
import { DurableObject } from 'cloudflare:workers';
import { readConfig } from '../../server/config.js';
import { createGameServer } from '../../server/gameServer.js';
import { createLimitedLog } from '../../server/limitedLog.js';
import { createAccountsDb } from './accountsDb.js';
import { addressKey } from './address.js';
import { accountTag, readAuthConfig } from './auth.js';
import { handleAuth, readSession } from './authRoutes.js';
import { createSwingLogDb } from './swingLogDb.js';
import { createUsageDb } from './usageDb.js';

const SOCKET_PATH = '/ws';
const EXPORT_PATH = '/swings';
const AUTH_PATH = '/auth/';
// Worker 傳給 Durable Object 的內部標頭。外來請求帶的一律先移除，否則可以冒充任何人
const LOGIN_HEADER = 'X-BB-Login'; // 這個網址可以登入
const ACCOUNT_HEADER = 'X-BB-Account'; // 驗過 cookie 的帳號編號
const TAG_HEADER = 'X-BB-Account-Tag'; // 刪除帳號時比對用的代碼，見 auth.js
const ADDRESS_HEADER = 'X-BB-Address'; // 同一來源的計數鍵，見 address.js
// 房間在記憶體裡，所有玩家必須連到同一個物件，名稱不可改成依房間或玩家而不同。
// 只用一個也才不會超過免費額度：整天不停約 11,000 GB-s，每天的額度是 13,000 GB-s
const GAME_NAME = 'main';
const LOCATION = 'apac-ne'; // 東北亞；只有第一次建立時有效，之後不會搬移

export class GameObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const config = readConfig(env);
    const log = createLimitedLog();
    this.swingLog = createSwingLogDb({ sql: ctx.storage.sql, maxRows: config.swingLogMaxRows, log });
    this.accounts = createAccountsDb({ sql: ctx.storage.sql, transaction: (run) => ctx.storage.transactionSync(run), log });
    this.game = createGameServer({
      config,
      onSwing: this.swingLog.write,
      onRename: this.accounts.rename,
      onResult: this.accounts.record,
      getProfile: this.accounts.profile,
      usageStore: createUsageDb({ sql: ctx.storage.sql }),
      log,
    });
  }

  // 以下兩個方法只有這個 Worker 呼叫得到
  signIn(sub) {
    return this.accounts.signIn(sub);
  }

  deleteAccount(id) {
    return this.accounts.remove(id);
  }

  /** 帳號查不到（已刪除）就是訪客；undefined 代表這個網址不能登入 */
  accountOf(request) {
    if (!request.headers.has(LOGIN_HEADER)) return undefined;
    const id = request.headers.get(ACCOUNT_HEADER);
    const account = id ? this.accounts.find(id) : null;
    return account && { ...account, tag: request.headers.get(TAG_HEADER) };
  }

  async fetch(request) {
    if (new URL(request.url).pathname === EXPORT_PATH) {
      return new Response(this.swingLog.export(), {
        headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    const [client, server] = Object.values(new WebSocketPair());
    // 不可改用休眠版的 ctx.acceptWebSocket()：休眠後記憶體會清空，房間會消失
    server.accept();
    server.addEventListener('message', (event) => this.game.receive(server, event.data));
    server.addEventListener('close', () => {
      this.game.leave(server);
      server.close(); // 回覆關閉訊號；已經關閉時沒有作用
    });
    server.addEventListener('error', (event) => this.game.fail(server, event.error));
    this.game.accept(server, this.accountOf(request), request.headers.get(ADDRESS_HEADER) ?? undefined);
    return new Response(null, { status: 101, webSocket: client });
  }
}

/** 比對雜湊值，花費的時間與金鑰內容無關，無法由回應時間猜出金鑰 */
async function isSameKey(given, expected) {
  const [a, b] = await Promise.all(
    [given, expected].map((text) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
  );
  return crypto.subtle.timingSafeEqual(a, b);
}

const sendText = (status, text) => new Response(text, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * 連線的身分在這裡決定。回傳要交給 Durable Object 的請求；別的網站發起的連線回傳 null。
 * 沒有 Origin 的不是瀏覽器，照常連線但不讀 cookie。沒有登入設定時不檢查來源。
 */
async function identify(request, auth) {
  const headers = new Headers(request.headers);
  headers.delete(LOGIN_HEADER);
  headers.delete(ACCOUNT_HEADER);
  headers.delete(TAG_HEADER);
  headers.delete(ADDRESS_HEADER);
  const address = addressKey(headers.get('CF-Connecting-IP'));
  if (address) headers.set(ADDRESS_HEADER, address);
  if (auth) {
    const origin = headers.get('Origin');
    const { origin: self } = new URL(request.url);
    const isListed = auth.origins.includes(origin);
    if (origin !== null && origin !== self && !isListed) return null;
    if (auth.origins.includes(self)) {
      headers.set(LOGIN_HEADER, '1');
      const id = isListed ? await readSession(request, auth) : null;
      if (id) {
        headers.set(ACCOUNT_HEADER, id);
        headers.set(TAG_HEADER, await accountTag(auth.sessionKey, id));
      }
    }
  }
  return new Request(request, { headers });
}

export default {
  // 網頁與動畫檔由 Cloudflare 直接送出，只有找不到對應檔案的請求才會到這裡
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const game = env.GAME.getByName(GAME_NAME, { locationHint: LOCATION });

    if (pathname === SOCKET_PATH) {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return sendText(426, '這個網址只接受 WebSocket');
      const identified = await identify(request, readAuthConfig(env));
      return identified ? game.fetch(identified) : sendText(403, '來源不符');
    }

    if (pathname.startsWith(AUTH_PATH)) {
      return handleAuth(request, readAuthConfig(env), {
        signIn: (sub) => game.signIn(sub),
        deleteAccount: async (id) => game.deleteAccount(id),
      });
    }

    if (pathname === EXPORT_PATH && request.method === 'GET' && env.EXPORT_KEY) {
      const given = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
      if (!(await isSameKey(given, env.EXPORT_KEY))) return sendText(401, '金鑰錯誤');
      return game.fetch(request);
    }

    return sendText(404, '找不到');
  },
};
