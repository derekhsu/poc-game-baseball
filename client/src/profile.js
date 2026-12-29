// 個人頁面的資料：打開時向伺服器要，不可一直停在載入中。不碰 DOM 與 WebSocket，可用 node:test 測試；由 socket.js 使用。

/** 送出後這麼久沒有回應就停止等待（毫秒），例如連線剛斷、資料庫讀不到或伺服器是舊版 */
export const REPLY_TIMEOUT_MS = 5000;

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const text = (value) => (typeof value === 'string' && value) || null;

/** 伺服器的 account:profile → 畫面用的資料 */
export function readProfile(message) {
  return {
    since: text(message.since),
    wins: count(message.wins),
    losses: count(message.losses),
    draws: count(message.draws),
    runsFor: count(message.runsFor),
    runsAgainst: count(message.runsAgainst),
    recent: (Array.isArray(message.recent) ? message.recent : []).map((game) => ({
      day: text(game.day),
      score: count(game.score),
      opponentScore: count(game.opponentScore),
      opponent: text(game.opponent),
      unnamed: game.unnamed === true,
    })),
  };
}

/**
 * store 的 profile 是 { status: 'loading' | 'ready' | 'failed' | 'offline', data }。
 * @param {object} options
 * @param {() => object} options.getStore 取得 useGameStore 的最新狀態與動作
 * @param {(type: string) => void} options.send
 */
export function createProfileLoader({ getStore, send }) {
  let timer = null;
  const set = (status, data = null) => getStore().setProfile({ status, data });

  return {
    /** 打開個人頁面與重新連上時呼叫 */
    request() {
      clearTimeout(timer);
      if (getStore().connectionStatus !== 'open') {
        set('offline');
        return;
      }
      set('loading');
      send('account:profile');
      timer = setTimeout(() => set('failed'), REPLY_TIMEOUT_MS);
    },
    reply(message) {
      clearTimeout(timer);
      set('ready', readProfile(message));
    },
  };
}
