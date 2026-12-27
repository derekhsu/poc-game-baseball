// client/src/serverUrl.js

/**
 * 伺服器的 WebSocket 位址。沒有設定時連到提供這個網頁的伺服器（正式版），https 用 wss。
 * 路徑固定是 /ws：首頁的路徑由靜態檔處理，連不到伺服器（見 cloudflare/src/index.js）。
 * @param {string | undefined} configured VITE_WS_URL；本機開發時設在 .env.development
 * @param {{ protocol: string, host: string }} location window.location
 */
export function getServerUrl(configured, { protocol, host }) {
  return configured || `${protocol === 'https:' ? 'wss' : 'ws'}://${host}/ws`;
}
