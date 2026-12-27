// server/test/helpers/fakeWs.js
// 假的 WebSocket 連線：只實作 room.js 與 messageHandler.js 會用到的 readyState 與 send。
// 單元測試用它取代真正的連線，不開連接埠。

const OPEN = 1; // 與 ws 套件的 WebSocket.OPEN 相同

/**
 * 建立假的連線物件。送出的訊息會被解析成物件、依序存進 `sent`。
 * @param {{ readyState?: number, isLoaded?: boolean }} [options] readyState 預設為 1（OPEN）；
 *   isLoaded 為模型是否已載入，預設為 true，加入房間後比賽立刻開始
 * @returns {{ readyState: number, sent: object[], send: (raw: string) => void }}
 */
function createFakeWs({ readyState = OPEN, isLoaded = true } = {}) {
  const ws = {
    readyState,
    _isLoaded: isLoaded,
    sent: [],
    // 伺服器送出的一定是 JSON 字串；不是的話 JSON.parse 會丟出例外，讓測試失敗
    send(raw) {
      ws.sent.push(JSON.parse(raw));
    },
  };
  return ws;
}

/**
 * 取出最後一則送給該連線的訊息；沒有任何訊息時回傳 undefined。
 * @param {{ sent: object[] }} ws
 * @returns {object | undefined}
 */
function lastMessage(ws) {
  return ws.sent[ws.sent.length - 1];
}

/**
 * 取出送給該連線、指定 type 的所有訊息（依送出順序）。
 * @param {{ sent: object[] }} ws
 * @param {string} type
 * @returns {object[]}
 */
function messagesOfType(ws, type) {
  return ws.sent.filter((msg) => msg.type === type);
}

module.exports = { createFakeWs, lastMessage, messagesOfType };
