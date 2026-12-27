// client/src/connection.js
// 與伺服器的連線：中斷通知與自動重試。
// 不碰 DOM 與 store，WebSocket 由外部傳入，可用 node:test 測試；由 socket.js 使用。

/** 第 1、2、3… 次重試前的等待時間（毫秒），之後一直用最後一個 */
export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];

const OPEN = 1; // WebSocket.OPEN

/**
 * @param {object} options
 * @param {() => WebSocket} options.createSocket 建立一條新的連線
 * @param {(status: 'connecting' | 'open' | 'offline') => void} options.onStatus 狀態更新；自動重試時維持 offline，畫面才不會閃爍
 * @param {() => void} options.onOpen 每次連上時呼叫
 * @param {() => void} options.onLost 連上之後意外中斷，每次中斷只呼叫一次；連不上與主動關閉都不算
 * @param {(msg: object) => void} options.onMessage 收到一則訊息
 */
export function createConnection({ createSocket, onStatus, onOpen, onLost, onMessage }) {
  let current = null; // 使用中的連線，含連線中；中斷或主動關閉後為 null
  let retryTimer = null; // 等待重試時才有值
  let failures = 0; // 上次連上之後，連續重試了幾次

  const start = () => {
    const socket = createSocket();
    let opened = false;
    current = socket;

    // 已換成新的連線或主動關閉後，舊連線遲到的事件一律忽略
    socket.onopen = () => {
      if (current !== socket) return;
      opened = true;
      failures = 0;
      onStatus('open');
      onOpen();
    };
    socket.onmessage = (event) => {
      if (current === socket) onMessage(JSON.parse(event.data));
    };
    socket.onclose = () => {
      if (current !== socket) return;
      current = null;
      scheduleRetry();
      onStatus('offline');
      if (opened) onLost();
    };
  };

  const scheduleRetry = () => {
    const delay = RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)];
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
    if (current || retryTimer !== null) return;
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
      connect();
    },
    /** 主動關閉：不通知，也不重試 */
    close() {
      cancelRetry();
      const socket = current;
      current = null;
      socket?.close();
    },
    send(msg) {
      if (current?.readyState === OPEN) current.send(JSON.stringify(msg));
    },
  };
}
