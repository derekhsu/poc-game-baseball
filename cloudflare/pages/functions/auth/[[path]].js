// cloudflare/pages/functions/auth/[[path]].js
// 登入的路徑原封不動轉給遊戲的 Worker。沒有轉送的話，Pages 會回傳首頁而不是 404。
export const onRequest = ({ request, env }) => env.GAME_WORKER.fetch(request);
