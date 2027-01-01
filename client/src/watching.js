// client/src/watching.js
// 觀戰端的流程：進場、快照、斷線後回來與結束。比賽中的訊息與玩家相同，由 socket.js 處理。
// 不碰 DOM 與 WebSocket，可用 node:test 測試；由 socket.js 使用。
import { isWatchOver } from './components/watchText.js';
import { readNames, readVerified } from './nickname.js';

/** 送出後這麼久沒有回應就停止等待（毫秒），例如伺服器還是舊版 */
export const REPLY_TIMEOUT_MS = 5000;
/** 分頁離開畫面超過這個時間（毫秒），回來時重新取得快照：計時器在背景會變慢，排隊的球可能已經落後 */
export const RESYNC_HIDDEN_MS = 10000;

/** 網址中的觀戰代碼；沒有時為 null。與房間代碼不同，要區分大小寫 */
export function readWatchId(search) {
  return new URLSearchParams(search).get('watch')?.trim() || null;
}

/** 目前投手的席位：房主先投球，下半局交換 */
export function getPitcherSeat(half) {
  return half === 'top' ? 'host' : 'guest';
}

/** 換局後的角色；觀戰者沒有角色，不可變成投手 */
export function getNextRole(role) {
  if (role === null) return null;
  return role === 'pitcher' ? 'batter' : 'pitcher';
}

/**
 * @param {object} options
 * @param {string} options.watchId
 * @param {() => object} options.getStore 取得 useGameStore 的最新狀態與動作
 * @param {(type: string, payload: object) => void} options.send
 * @param {() => void} options.closeConnection 主動關閉，不重試：結束後不可繼續佔用連線名額
 * @param {() => void} options.cancelResultHold 丟掉停留與排隊的訊息
 * @param {() => void} [options.clearChat] 換了對手、斷線或結束時清掉對話
 */
export function createWatching({ watchId, getStore, send, closeConnection, cancelResultHold, clearChat = () => {} }) {
  let replyTimer = null;
  let hiddenAt = null;
  let isClosed = false; // 已經結束並關閉連線

  // 清掉目前的比賽畫面，顯示觀戰頁面
  const show = (status) => {
    clearTimeout(replyTimer);
    cancelResultHold();
    if (status !== 'playing') clearChat(); // 比賽中的重新同步要留著對話
    getStore().resetMatch();
    getStore().setWatchStatus(status);
    getStore().setGamePhase('watching');
  };

  const close = () => {
    clearTimeout(replyTimer);
    isClosed = true;
    closeConnection();
  };

  const stop = (status) => {
    close();
    show(status);
  };

  const isPlaying = () => getStore().gamePhase === 'playing';

  const request = () => {
    clearTimeout(replyTimer);
    send('room:spectate', { watchId });
    replyTimer = setTimeout(() => stop('no_response'), REPLY_TIMEOUT_MS);
  };

  const applySnapshot = ({ state, half, count, score, winner, names, verified, stance = 0 }) => {
    const store = getStore();
    if (state === 'waiting' || state === 'loading') {
      show(state);
      return;
    }
    show('playing');
    store.setNames(readNames(names), readVerified(verified));
    store.setInningHalf(half);
    store.setCount(count);
    store.setScore(score);
    store.setStance(stance);
    if (state === 'game_over') {
      store.setWinner(winner);
      finish();
    } else store.setGamePhase('playing');
  };

  // 比賽打完：顯示結果。之後不會再有新的內容，把連線名額讓出來
  const finish = () => {
    close();
    getStore().setGamePhase('game_over');
  };

  return {
    /** 開始或重新開始觀戰；呼叫端接著連線，連上後呼叫 request */
    start() {
      isClosed = false;
      getStore().startWatching();
      show('entering');
    },
    /** 每次連上時呼叫 */
    request,
    finish,
    /** 連線意外中斷，之後會自動重連；今天的名額已滿時不重連 */
    lost(reason) {
      if (isClosed) return;
      if (reason === 'daily_limit') stop(reason);
      else show('reconnecting');
    },
    /** 處理 spectate:state、spectate:error、spectate:ended */
    handle(msg) {
      if (msg.type === 'spectate:state') applySnapshot(msg);
      else if (msg.type === 'spectate:error') stop(msg.error);
      // 正常打完：最後一球的大字與 game:over 可能還在排隊，讓它們播完
      else if (msg.reason === 'finished') close();
      else stop(msg.reason);
    },
    /** 分頁切到背景或回到前景 */
    visibilityChanged(isHidden, now) {
      if (isHidden) {
        hiddenAt = now;
        return;
      }
      const isStale = hiddenAt !== null && now - hiddenAt >= RESYNC_HIDDEN_MS;
      hiddenAt = null;
      if (isStale && !isClosed && isPlaying() && getStore().connectionStatus === 'open') request();
    },
    /** 是否還要保持連線（觀戰頁面掛載時用來決定要不要連線） */
    needsConnection: () => !isClosed && !isWatchOver(getStore().watchStatus),
  };
}
