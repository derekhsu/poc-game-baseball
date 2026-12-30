// server/connections.js
// 管理每一條 WebSocket 連線：連線數與訊息頻率的上限、心跳、不合法的輸入、關閉。
// 不含遊戲邏輯；訊息的處理由 onMessage 傳入。
// 只用標準 WebSocket 都有的 readyState、send、close，不依賴 ws 套件，換執行環境時可以沿用；
// 各環境的事件由轉接層接過來，見 gameServer.js。

const { createRateLimit } = require('./rateLimit');
const { safeSend } = require('./safeSend');

const MAX_MISSED_BEATS = 2; // 連續這麼多次心跳都沒有回應，下一次就中斷
const CLOSE_TIMEOUT_MS = 2000; // 對方不理會關閉訊號時，等這麼久就直接切斷

// 主動關閉的代碼與原因。reason 會送到用戶端，client/src/components/errorText.js 依它顯示說明。
// 都用應用程式專用的 4000 號段：其他號段不是每個執行環境都允許自己送
const CLOSE = {
  badMessage: [4000, 'bad_message'],
  serverFull: [4001, 'server_full'],
  tooManyMessages: [4002, 'too_many_messages'],
  serverError: [4003, 'server_error'],
  shutdown: [4004, 'server_shutdown'],
  dailyLimit: [4005, 'daily_limit'], // 今天的用量快到上限，見 dailyUsage.js
  tooManyConnections: [4006, 'too_many_connections'], // 同一個網路位址的連線太多
};

/**
 * @param {object} options
 * @param {ReturnType<import('./config').readConfig>} options.config
 * @param {(ws: object, msg: object) => void} options.onMessage 收到一則合法的 JSON 物件
 * @param {(ws: object) => void} options.onLeave 連線離開；每條連線只呼叫一次
 * @param {(ws: object) => void} [options.abort] 不等對方，直接切斷；執行環境沒有這個功能時不必傳
 * @param {(line: string) => void} options.log
 */
function createConnections({ config, onMessage, onLeave, abort = () => {}, log }) {
  const active = new Map(); // 使用中的連線 → { missed: 連續沒有回應的心跳次數, takeToken: 訊息頻率, address }
  // 各位址使用中的連線數。位址只是計數用的鍵，只留在記憶體，不可寫進紀錄、訊息與錯誤文字
  const addresses = new Map();

  // 立刻視為離開，不等關閉交握：對方可能已經斷網，等下去對手也會跟著等
  const leave = (ws) => {
    const state = active.get(ws);
    if (!state) return;
    active.delete(ws);
    if (state.address) {
      const left = addresses.get(state.address) - 1;
      if (left) addresses.set(state.address, left);
      else addresses.delete(state.address);
    }
    onLeave(ws);
  };

  const abortLater = (ws) => {
    setTimeout(() => abort(ws), CLOSE_TIMEOUT_MS).unref?.();
  };

  const closeSoon = (ws, [code, reason]) => {
    ws.close(code, reason);
    abortLater(ws);
  };

  const drop = (ws, close) => {
    leave(ws);
    closeSoon(ws, close);
  };

  const beat = (ws, extra) => {
    // 不用協定層的 ping：瀏覽器的程式看不到，用戶端無從發現自己斷網；也不是每個執行環境都能送
    safeSend(ws, JSON.stringify({ type: 'heartbeat', ...extra }));
  };

  const parse = (raw) => {
    if ((raw.length ?? raw.byteLength) > config.maxMessageBytes) return null;
    try {
      const msg = JSON.parse(raw);
      return typeof msg === 'object' && !Array.isArray(msg) ? msg : null;
    } catch {
      return null;
    }
  };

  return {
    /**
     * 新的連線。人數已滿時告知原因後關閉
     * @param {object} [hello] 只附在第一則心跳的欄位
     * @param {string} [address] 同一來源的計數鍵；沒有就不限制
     */
    accept(ws, hello, address) {
      // 先接受再關閉：在握手時拒絕的話，瀏覽器拿不到原因
      if (active.size >= config.maxConnections) {
        log('連線數已達上限');
        closeSoon(ws, CLOSE.serverFull);
        return;
      }
      if (address) {
        const count = addresses.get(address) ?? 0;
        if (count >= config.maxConnectionsPerAddress) {
          log('單一來源的連線數已達上限');
          closeSoon(ws, CLOSE.tooManyConnections);
          return;
        }
        addresses.set(address, count + 1);
      }
      const takeToken = createRateLimit({ perSec: config.messagesPerSec, burst: config.messageBurst });
      active.set(ws, { missed: 0, takeToken, address });
      beat(ws, hello); // 第一則心跳代表「已接受」，用戶端收到才算連上
    },

    /** 收到一則訊息。用戶端每收到一次心跳就會回覆一則，所以有訊息就代表還連著 */
    receive(ws, raw) {
      const state = active.get(ws);
      if (!state) return; // 人數已滿或正在關閉的連線，送來的都不處理
      state.missed = 0;
      if (!state.takeToken()) {
        log('單一連線的訊息過於頻繁，關閉該連線');
        drop(ws, CLOSE.tooManyMessages);
        return;
      }
      const msg = parse(raw);
      if (!msg) {
        log('收到過大或不是 JSON 物件的訊息，關閉該連線');
        drop(ws, CLOSE.badMessage);
        return;
      }
      try {
        onMessage(ws, msg);
      } catch (err) {
        // 程式本身的錯誤，不是對方送錯：留下位置才查得到
        log(`處理訊息時發生錯誤：${err.stack}`);
        drop(ws, CLOSE.serverError);
      }
    },

    /** 由外部決定關閉一條使用中的連線 */
    drop,

    /** 不接受這條新連線：告知原因後關閉 */
    reject: closeSoon,

    /** 連線已關閉 */
    leave,

    /** 連線出錯。只記錯誤代碼，不記內容 */
    fail(ws, err) {
      log(`連線錯誤：${err?.code ?? err?.name ?? 'unknown'}`);
      leave(ws);
      abortLater(ws);
    },

    /**
     * 每個心跳間隔呼叫一次。只看「連續幾次沒有回應」，不比對時間：
     * 伺服器自己停頓（例如電腦休眠）後，不會把正常的連線當成斷線。
     */
    checkAll() {
      for (const [ws, state] of active) {
        if (state.missed >= MAX_MISSED_BEATS) {
          leave(ws);
          ws.close(); // 只是停頓過久、網路還通的一方收得到，才會重新連線；Cloudflare 沒有 abort，只能靠這個
          abort(ws);
        } else {
          state.missed += 1;
          beat(ws);
        }
      }
    },

    /** 停止服務：通知所有人後關閉。不逐一通知對手，因為雙方都會收到關閉訊號 */
    closeAll() {
      const sockets = [...active.keys()];
      active.clear();
      addresses.clear();
      for (const ws of sockets) closeSoon(ws, CLOSE.shutdown);
    },

    /** 使用中的連線 */
    sockets: () => active.keys(),

    get size() {
      return active.size;
    },
  };
}

module.exports = { createConnections, CLOSE, MAX_MISSED_BEATS };
