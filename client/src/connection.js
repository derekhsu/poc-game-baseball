// client/src/connection.js
// 與伺服器的連線：中斷通知與自動重試。
// 不碰 DOM 與 store，WebSocket 由外部傳入，可用 node:test 測試；由 socket.js 使用。

/** 第 1、2、3… 次重試前的等待時間（毫秒），之後一直用最後一個 */
export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];
/** 連續這麼多次都連不上後，改為每 SLOW_RETRY_MS 一次 */
export const LEGACY_TRIES = 30;
export const SLOW_RETRY_MS = 300_000;

// 每次連線都算一次請求。被伺服器拒絕的分頁用掉的免費額度，必須少於連著的分頁（規格第 6 節）：
// 1、2、4 分鐘，之後每 5 分鐘，各加減 20% 讓大家錯開，重試 REJECT_RETRIES 次後停止
export const REJECT_DELAYS_MS = [60_000, 120_000, 240_000, 300_000];
export const REJECT_RETRIES = 10;
const JITTER = 0.2;
/** 連上後穩定這麼久，拒絕次數才歸零；一連上就被踢的分頁才不會每分鐘循環 */
export const STABLE_MS = 300_000;
// 照網路中斷節奏重連的關閉原因：伺服器更新與伺服器自己的錯誤，比賽中遇到時要能馬上重連
const RECONNECT_REASONS = new Set(['server_shutdown', 'server_error']);
// 這些以外的關閉原因都算拒絕，包含不認得的
const isRejected = (reason) => Boolean(reason) && !RECONNECT_REASONS.has(reason);

/**
 * 伺服器每 10 秒送一次心跳。這裡每隔 WATCH_MS 看一次「上次檢查後有沒有收到訊息」：
 * 連續 PROBE_TICKS 次沒有就主動詢問，到 LOST_TICKS 次仍沒有任何回應才算斷線（約 30 秒）。
 * 只數次數、不比對時間：分頁在背景、提示視窗擋住或電腦休眠時，計時器會停很久才觸發一次，
 * 比對時間會把正常的連線當成斷線。
 */
export const WATCH_MS = 5000;
export const PROBE_TICKS = 4;
export const LOST_TICKS = 6;

const OPEN = 1; // WebSocket.OPEN

/**
 * @param {object} options
 * @param {() => WebSocket} options.createSocket 建立一條新的連線
 * @param {(status: 'connecting' | 'open' | 'offline', reason?: string, isStopped?: boolean) => void} options.onStatus 狀態更新；
 *   自動重試時維持 offline，畫面才不會閃爍。reason 是伺服器主動關閉的原因，
 *   連續多次都連不上時是 'unreachable'，其餘為空字串。isStopped 表示不再自動重試
 * @param {(first: object) => void} options.onOpen 每次連上時呼叫，傳入第一則訊息（帶有登入的帳號）；
 *   收到伺服器的第一則訊息才算連上，因為人數已滿時會先接受再關閉
 * @param {(reason: string) => void} options.onLost 連上之後意外中斷，每次中斷只呼叫一次；連不上與主動關閉都不算
 * @param {(msg: object) => void} options.onMessage 收到一則訊息
 * @param {() => number} [options.random]
 */
export function createConnection({ createSocket, onStatus, onOpen, onLost, onMessage, random = Math.random }) {
  let current = null; // 使用中的連線，含連線中；中斷或主動關閉後為 null
  let retryTimer = null; // 等待重試時才有值
  let failures = 0; // 上次連上之後，連續重試了幾次
  let watchTimer = null;
  let stableTimer = null; // 連上後起算 STABLE_MS
  let rejections = 0; // 上次穩定連線之後，被拒絕後重試了幾次
  let serverErrors = 0; // 上次穩定連線之後，伺服器出錯了幾次
  let isStopped = false; // 不再自動重試，等使用者要求

  const start = () => {
    const socket = createSocket();
    let opened = false;
    let silentTicks = 0; // 連續幾次檢查都沒有收到訊息
    current = socket;

    const finish = (reason) => {
      clearInterval(watchTimer);
      clearTimeout(stableTimer);
      current = null;
      scheduleRetry(reason);
      onStatus('offline', reason || (failures > RETRY_DELAYS_MS.length ? 'unreachable' : ''), isStopped);
      if (opened) onLost(reason);
    };

    // 已換成新的連線或主動關閉後，舊連線遲到的事件一律忽略
    socket.onmessage = (event) => {
      if (current !== socket) return;
      silentTicks = 0;
      const msg = JSON.parse(event.data);
      if (!opened) {
        opened = true;
        failures = 0;
        stableTimer = setTimeout(() => { rejections = 0; serverErrors = 0; }, STABLE_MS);
        onStatus('open');
        onOpen(msg);
      }
      // 收到心跳就回覆，伺服器才知道這一端還在
      if (msg.type === 'heartbeat') socket.send('{"type":"heartbeat"}');
      else if (msg.type !== 'pong') onMessage(msg);
    };
    socket.onclose = (event) => {
      if (current === socket) finish(event?.reason ?? '');
    };

    // 連線中也一併檢查：網路不通時，瀏覽器可能要好幾分鐘才放棄
    clearInterval(watchTimer);
    watchTimer = setInterval(() => {
      silentTicks += 1;
      if (silentTicks >= LOST_TICKS) {
        finish(''); // 不等 onclose：斷網時瀏覽器要很久才會觸發
        socket.close();
      } else if (silentTicks >= PROBE_TICKS && socket.readyState === OPEN) {
        socket.send('{"type":"ping"}');
      }
    }, WATCH_MS);
  };

  /** 下一次重試前要等多久；null 表示不再自動重試 */
  const getRetryDelay = (reason) => {
    if (reason === 'daily_limit') return null; // 今天已經快用完了，每一次重試都是多用
    // 一連上就出錯的分頁不可每秒重連：只有第一次馬上重連
    if (reason === 'server_error') serverErrors += 1;
    if (isRejected(reason) || (reason === 'server_error' && serverErrors > 1)) {
      if (rejections >= REJECT_RETRIES) return null;
      const base = REJECT_DELAYS_MS[Math.min(rejections, REJECT_DELAYS_MS.length - 1)];
      rejections += 1;
      return Math.round(base * (1 + (random() * 2 - 1) * JITTER));
    }
    if (failures >= LEGACY_TRIES) return SLOW_RETRY_MS;
    return RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)];
  };

  const scheduleRetry = (reason) => {
    const delay = getRetryDelay(reason);
    isStopped = delay === null;
    if (isStopped) return;
    failures += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      start();
    }, delay);
  };

  const cancelRetry = () => {
    clearTimeout(retryTimer);
    retryTimer = null;
  };

  const connect = () => {
    // 連線中也沿用同一條，否則 StrictMode 掛載兩次會多開一條連線；等待重試時照原本的間隔
    if (current || retryTimer !== null || isStopped) return;
    onStatus('connecting');
    start();
  };

  return {
    connect,
    /** 使用者要求立刻重試，間隔也從頭算起 */
    retryNow() {
      if (current) return;
      cancelRetry();
      failures = 0;
      rejections = 0;
      serverErrors = 0;
      isStopped = false;
      connect();
    },
    /** 主動關閉：不通知，也不重試 */
    close() {
      cancelRetry();
      isStopped = false;
      clearInterval(watchTimer);
      clearTimeout(stableTimer);
      const socket = current;
      current = null;
      socket?.close();
    },
    send(msg) {
      if (current?.readyState === OPEN) current.send(JSON.stringify(msg));
    },
  };
}
