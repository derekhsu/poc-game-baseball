// cloudflare/pages/functions/ws.js
// 把連線原封不動轉給遊戲的 Worker。只有 /ws 會執行，其他路徑都是靜態檔，不計入請求額度。
// 不轉送 /swings：揮棒紀錄只從 Worker 的網址匯出。
export const onRequest = ({ request, env }) => env.GAME_WORKER.fetch(request);
