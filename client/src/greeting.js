// 每次連上伺服器時要送的訊息。順序有意義：名字要在加入房間與觀戰之前，否則那一場沒有名字。
// 不碰 DOM 與 WebSocket，可用 node:test 測試；由 socket.js 使用。
export function greet({ isModelLoaded, send, nickname, watching, joinFromShareLink, accountName = null, isNamed }) {
  // 載入狀態記在伺服器的連線上，每次重新連線都要再回報
  if (isModelLoaded) send('player:loaded');
  nickname.connected(accountName, isNamed); // 帳號取過暱稱時以它為準，不送瀏覽器裡的
  if (watching) watching.request();
  else joinFromShareLink();
}
