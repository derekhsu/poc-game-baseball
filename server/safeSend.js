// server/safeSend.js
const OPEN = 1; // WebSocket.OPEN

/**
 * 送出一則訊息，失敗時不丟出例外：錯誤會被算在「正在處理的那則訊息」上，踢掉無辜的另一方。
 * 送不出去的連線直接要求關閉，之後由關閉事件或心跳當作離開處理，對手才不會一直等。
 * @param {object | null | undefined} ws
 * @param {string} text
 */
function safeSend(ws, text) {
  if (ws?.readyState !== OPEN) return;
  try {
    ws.send(text);
  } catch {
    try {
      ws.close();
    } catch {
      // 連關閉都失敗時，心跳會在幾次沒有回應後移除它
    }
  }
}

module.exports = { safeSend };
