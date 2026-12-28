// 打完後的「再來一局」：送出請求、等回覆，以及對手離開或自己斷線時停止等待。
// 不碰 DOM 與 WebSocket，可用 node:test 測試；由 socket.js 使用。

/** 送出後這麼久沒有回應就停止等待（毫秒），例如伺服器還是舊版 */
export const REPLY_TIMEOUT_MS = 5000;

/**
 * @param {object} options
 * @param {() => object} options.getStore 取得 useGameStore 的最新狀態與動作
 * @param {(type: string) => void} options.send
 */
export function createRematch({ getStore, send }) {
  let timer = null; // 等回覆時才有值

  const reset = () => {
    clearTimeout(timer);
    timer = null;
  };

  return {
    /** 使用者按「再來一局」 */
    request() {
      const store = getStore();
      if (store.rematchPending || store.rematch.you || store.opponentLeft || store.rematchUnavailable) return;
      store.setRematchPending(true);
      send('room:rematch');
      timer = setTimeout(() => getStore().setRematchUnavailable('no_response'), REPLY_TIMEOUT_MS);
    },
    /** 收到 room:rematch。只通知對手按了（you 為 false）的那一則，不算自己請求的回覆 */
    reply({ you, opponent }) {
      if (you) reset();
      getStore().setRematch({ you, opponent });
    },
    opponentLeft() {
      reset();
      getStore().setOpponentLeft(true);
    },
    /** 自己的連線中斷：房間已經不在，重新連上也沒用 */
    lost() {
      reset();
      getStore().setRematchUnavailable('disconnected');
    },
    /** 這一場的結果畫面結束（新的一場開始或離開房間） */
    reset,
  };
}
