// cloudflare/src/index.js
// 線上版的轉接層：把 Cloudflare 的 WebSocket 接到 server/gameServer.js。規則與房間和本機的 Node.js 伺服器共用。
import { DurableObject } from 'cloudflare:workers';
import { readConfig } from '../../server/config.js';
import { createGameServer } from '../../server/gameServer.js';
import { createLimitedLog } from '../../server/limitedLog.js';
import { createSwingLogDb } from './swingLogDb.js';

const SOCKET_PATH = '/ws';
const EXPORT_PATH = '/swings';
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
    this.game = createGameServer({ config, onSwing: this.swingLog.write, log });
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
    this.game.accept(server);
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

export default {
  // 網頁與動畫檔由 Cloudflare 直接送出，只有找不到對應檔案的請求才會到這裡
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const game = env.GAME.getByName(GAME_NAME, { locationHint: LOCATION });

    if (pathname === SOCKET_PATH) {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return sendText(426, '這個網址只接受 WebSocket');
      return game.fetch(request);
    }

    if (pathname === EXPORT_PATH && request.method === 'GET' && env.EXPORT_KEY) {
      const given = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
      if (!(await isSameKey(given, env.EXPORT_KEY))) return sendText(401, '金鑰錯誤');
      return game.fetch(request);
    }

    return sendText(404, '找不到');
  },
};
