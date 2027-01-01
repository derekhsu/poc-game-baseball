// client/src/socket.js
import { useGameStore } from './store/useGameStore';
import { useChatStore } from './store/useChatStore';
import { canChat } from './chat';
import { createConnection } from './connection';
import { createResultHold, getHoldTimes } from './resultHold';
import { createRematch } from './rematch';
import { greet } from './greeting';
import { createNickname, readNames, readVerified } from './nickname';
import { readAccount, readAuthReturn } from './account';
import { createProfileLoader } from './profile';
import { getBatterSwing, getSwingAim } from './components/resultText';
import { getContactDelay } from './scene/pitchTiming';
import { loadPlayerModels } from './scene/playerAssets';
import { getServerUrl } from './serverUrl';
import { createTitleNotice } from './titleNotice';
import { createWatching, getNextRole, readWatchId } from './watching';

const WS_URL = getServerUrl(import.meta.env.VITE_WS_URL, window.location);

// 判定後的停留：球飛行與大字顯示期間，換局、結束與下一球先排隊
const resultHold = createResultHold({
  handle: handleServerMessage,
  onReveal: () => useGameStore.getState().revealResult(),
  onEnd: () => useGameStore.getState().clearResult(),
});
// 分享連結（?room=）中等待自動加入的房間代碼。只在載入頁面時讀一次，送出後清空，
// 所以大廳重新掛載（斷線、StrictMode）不會再加入一次
let pendingJoinId = readRoomParam();
// 觀戰連結（?watch=）。留在網址上，重新整理會回到同一場；同時有兩個參數時以觀戰為準，才不會佔走對手的位置
const watchId = readWatchId(window.location.search);

// 登入或刪除沒有完成時，伺服器轉回首頁並在網址上做記號
const authReturn = readAuthReturn(window.location.href);
if (authReturn) {
  useGameStore.getState().setLobbyError(authReturn.error);
  window.history.replaceState(window.history.state, '', authReturn.url);
}

function readRoomParam() {
  const roomParam = new URLSearchParams(window.location.search).get('room');
  return roomParam?.trim().toUpperCase() || null;
}

const connection = createConnection({
  createSocket: () => new WebSocket(WS_URL),
  onStatus: (status, reason, isStopped) => useGameStore.getState().setConnectionStatus(status, reason, isStopped),
  onOpen: handleOpen,
  onLost: handleConnectionLost,
  onMessage: (msg) => resultHold.receive(msg),
});
export const { connect, retryNow } = connection;

const watching = watchId && createWatching({
  watchId,
  getStore: useGameStore.getState,
  send,
  closeConnection: connection.close,
  cancelResultHold,
  clearChat,
});
watching?.start();

const nickname = createNickname({ getStorage: () => window.localStorage, getStore: useGameStore.getState, send });
nickname.load();
/** 暱稱欄位確定輸入（離開欄位或按 Enter） */
export const commitNickname = () => nickname.commit();

// 還沒取過名字的人從邀請連結進來：先問名字，按下「加入比賽」才加入
if (!watching && pendingJoinId && nickname.shouldAsk()) {
  useGameStore.getState().setInviteRoomId(pendingJoinId);
  pendingJoinId = null;
}

/** 觀戰頁面掛載時連線；已經結束的畫面不會重新連線 */
export function connectToWatch() {
  if (watching.needsConnection()) connect();
}

/** 使用者按「再試一次」 */
export function restartWatching() {
  watching.start();
  connect();
}

const titleNotice = createTitleNotice(document);
const rematch = createRematch({ getStore: useGameStore.getState, send });

const profile = createProfileLoader({ getStore: useGameStore.getState, send });
/** 打開個人頁面、重新連上與「再試一次」 */
export const requestProfile = () => profile.request();

/** 結果畫面按「再來一局」 */
export const requestRematch = () => rematch.request();

document.addEventListener('visibilitychange', () => {
  titleNotice.visibilityChanged();
  watching?.visibilityChanged(document.hidden, performance.now());
});

function handleOpen(firstMessage) {
  // 先套用帳號再送出任何訊息，否則瀏覽器裡的舊名字會蓋掉帳號的
  const account = readAccount(firstMessage);
  useGameStore.getState().setAccount(account);
  greet({
    accountName: account?.name,
    isNamed: account?.named,
    isModelLoaded: useGameStore.getState().modelLoad.status === 'ready',
    send,
    nickname,
    watching,
    joinFromShareLink,
  });
  // 帳號裡已經有暱稱，不必再問
  if (account?.name && useGameStore.getState().inviteRoomId) acceptInvite();
}

// 連上之後才載入完成時回報
useGameStore.subscribe((state, previous) => {
  if (state.modelLoad.status === 'ready' && previous.modelLoad.status !== 'ready') send('player:loaded');
});

// 自己的連線中斷：伺服器會刪除房間，這一場無法繼續，回到大廳並顯示提示。
// 大廳只需要更新連線狀態；結束畫面保留結果
function handleConnectionLost(reason) {
  if (watching) {
    watching.lost(reason); // 觀戰者不佔席位，重新連上就能回到同一場
    return;
  }
  const store = useGameStore.getState();
  clearChat(); // 結束畫面斷線時保留結果，但房間已經不在
  if (reason === 'too_many_messages') store.setLobbyError(reason);
  if (store.gamePhase === 'game_over') {
    if (reason === 'daily_limit') store.setRematchUnavailable(reason);
    else rematch.lost();
  }
  // 正在邀請的小畫面時也要回到首頁說明
  if (!store.inviteRoomId && !['waiting', 'loading', 'playing'].includes(store.gamePhase)) return;
  returnToLobby();
  // 今天的名額已滿由連線狀態列說明，不必再說連線中斷
  if (reason !== 'daily_limit') store.setConnectionLost(true);
}

/** 自己離開房間：關閉連線就會通知對手，再重新連線回到大廳 */
export function leaveRoom() {
  connection.close();
  returnToLobby();
  connect();
}

// 房間已經不在：清掉這一場的所有狀態，回到大廳
function returnToLobby() {
  const store = useGameStore.getState();
  titleNotice.clear();
  rematch.reset();
  cancelResultHold();
  clearChat();
  store.resetMatch();
  store.setRoom(null, null);
  store.setSeat(null);
  store.setGamePhase('lobby');
}

// 斷線或換了一場：停留與排隊的訊息都屬於上一場，全部丟掉
function cancelResultHold() {
  resultHold.cancel();
  useGameStore.getState().clearResult();
}

// 函式宣告會提升：watching 在上面就要用到
function clearChat() {
  useChatStore.getState().clear();
}

function joinFromShareLink() {
  if (!pendingJoinId) return;
  joinByLink(pendingJoinId);
  pendingJoinId = null;
}

/** 邀請小畫面按「加入比賽」 */
export function acceptInvite() {
  const { inviteRoomId, connectionStatus, isRequestingRoom } = useGameStore.getState();
  if (!inviteRoomId || connectionStatus !== 'open' || isRequestingRoom) return;
  nickname.markAsked();
  joinByLink(inviteRoomId);
}

function joinByLink(roomId) {
  requestRoom('room:join', { roomId });
  // 代碼用過就從網址移除，之後重新整理才不會又去加入已結束的房間
  const url = new URL(window.location.href);
  url.searchParams.delete('room');
  window.history.replaceState(window.history.state, '', url);
}

// 離開頁面時主動關閉連線：頁面可能被放進上一頁快取（bfcache），連線不會自己關，對手會一直等
window.addEventListener('pagehide', () => connection.close());

// 從上一頁快取還原：原本的房間已經不在，回到大廳並重新連線。
// 大廳可能本來就掛載著（等待對手時），所以在這裡直接連線，不依賴 Lobby 的 effect
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  if (watching) {
    if (watching.needsConnection()) restartWatching();
    return;
  }
  const { inviteRoomId, isRequestingRoom } = useGameStore.getState();
  returnToLobby();
  if (inviteRoomId) {
    // 代碼還沒送出（例如在 Google 的頁面按了上一頁）：保留邀請。送出了就作廢，要說明為什麼回到首頁
    if (isRequestingRoom) useGameStore.getState().setConnectionLost(true);
    else useGameStore.getState().setInviteRoomId(inviteRoomId);
  }
  connect();
  loadPlayerModels(); // 離開時還沒載入完的話，下載可能已被中斷
});

/** 排隊中按「取消排隊」 */
export const cancelQueue = () => send('room:leave_queue');

export function send(type, payload = {}) {
  connection.send({ type, ...payload });
}

/** 聊天輸入中按 Enter */
export const sendChat = () => useChatStore.getState().submit(send, canChat(useGameStore.getState()));

/** 送出建立或加入房間。收到回應或斷線之前，大廳的按鈕都停用 */
export function requestRoom(type, payload) {
  nickname.commit(); // 還沒確定的名字要先送到
  clearChat(); // 要進新的房間了
  useGameStore.getState().startRoomRequest();
  send(type, payload);
}

function handleServerMessage(msg) {
  const store = useGameStore.getState();
  // 輪到了：拿到確認的機會，或排隊中的再來一局開始了
  const isTurn = msg.type === 'room:queue'
    ? msg.offerSec !== undefined
    // 在首頁排隊的人自己加入別的房間也會收到後兩種，那不算
    : store.gamePhase === 'game_over' && Boolean(store.queue) && (msg.type === 'game:ready' || msg.type === 'room:loading');
  titleNotice.received(msg.type, store.gamePhase, { isTurn });

  switch (msg.type) {
    case 'room:queue':
      // 第一則順位就是建立房間的回應；之後的只是更新，不可讓正在等的其他要求提早結束
      if (!store.queue) store.endRoomRequest();
      rematch.reset();
      store.setRematchPending(false);
      if (msg.offerSec !== undefined) store.setProfileOpen(false); // 「開始」在首頁
      store.setQueue({ ahead: msg.ahead, offerSec: msg.offerSec, receivedAt: performance.now() });
      break;
    case 'room:queue_left':
      titleNotice.clear();
      store.setQueue(null);
      if (msg.reason === 'expired') store.setLobbyError('queue_expired');
      else if (msg.reason === 'daily_limit') {
        if (store.gamePhase === 'game_over') {
          rematch.reset();
          store.setRematchUnavailable('daily_limit');
        } else store.setLobbyError('daily_limit');
      }
      break;
    case 'room:closing':
      // sec 為 null 表示取消
      store.setClosing(msg.sec === null ? null : { reason: msg.reason, sec: msg.sec, receivedAt: performance.now() });
      break;
    case 'room:closed':
      // 房間已經刪除：大字、球與分頁標題都清掉，回首頁說明原因
      returnToLobby();
      store.setLobbyError(`closed_${msg.reason}`);
      break;
    case 'room:created':
      clearChat();
      store.endRoomRequest();
      store.setQueue(null);
      store.setClosing(null); // 換房：原本的預告還有效的話，伺服器接著重送
      store.setRoom(msg.roomId, msg.role);
      store.setSeat(msg.seat);
      store.setSpectating(null); // 每個房間都從關閉開始
      store.setIsPublic(false);
      store.setOpponentLeft(false);
      store.setGamePhase('waiting');
      break;
    case 'room:waiting':
      // 對手在第一球前離開：回到等待畫面。公開與觀戰的狀態由伺服器接著重送
      titleNotice.clear();
      rematch.reset();
      cancelResultHold();
      clearChat(); // 對手換人
      store.resetMatch(); // 剛好投出的那一球也一起清掉，伺服器不會回應它
      store.setRoom(store.roomId, msg.role);
      store.setSeat(msg.seat);
      store.setOpponentLeft(true);
      store.setGamePhase('waiting');
      break;
    case 'room:error':
      store.endRoomRequest(msg.error);
      break;
    case 'room:loading':
      // 雙方到齊，但還有人沒載入完；之後每次狀態改變都會再收到，全部載入完才是 game:ready
      store.endRoomRequest();
      rematch.reset();
      store.setQueue(null);
      store.setRoom(store.roomId, msg.role);
      store.setSeat(msg.seat);
      store.setOpponentLoaded(msg.opponentLoaded);
      store.setNames(readNames(msg.names), readVerified(msg.verified));
      store.setGamePhase('loading');
      break;
    case 'game:ready':
      store.setRoom(store.roomId, msg.role);
      store.setSeat(msg.seat);
      // 新的一場比賽從這裡開始：對手斷線回到大廳後可以不重新整理就再開一場，
      // 清掉上一場留下的球路、計數、局別、比分與勝負，避免影響新的比賽（伺服器的新房間一律從頭開始）
      rematch.reset();
      cancelResultHold();
      store.resetMatch();
      store.setNames(readNames(msg.names), readVerified(msg.verified)); // 在 resetMatch 之後
      store.setGamePhase('playing');
      break;
    case 'room:public':
      store.setIsPublic(msg.enabled);
      break;
    case 'room:list':
      store.setPublicRooms({ waiting: msg.waiting, playing: msg.playing, receivedAt: performance.now() });
      break;
    case 'room:spectating':
      store.setSpectating({ enabled: msg.enabled, watching: msg.watching, watchId: msg.watchId ?? null });
      break;
    case 'spectate:state':
    case 'spectate:error':
    case 'spectate:ended':
      watching?.handle(msg);
      break;
    case 'pitch:incoming':
      // startedAt 是這一球的唯一時鐘起點，要在 ball_in_flight 之前寫入。
      // 打者以物件辨識每一球，這裡設定後到判定前不可再換成新物件，否則同一球會回應兩次
      store.setBatterSwing(null);
      store.setStance(msg.stance ?? 0); // 投出瞬間才按的移動伺服器不算，以它固定的值為準；舊版伺服器沒有
      store.setIncomingPitch({ ...msg, startedAt: performance.now() });
      store.setGameState('ball_in_flight');
      break;
    case 'batter:moved':
      store.setStance(msg.stance);
      break;
    case 'pitch:confirmed':
      store.setBatterSwing(null);
      store.setStance(msg.stance ?? 0);
      // 球路已由 usePitching 寫入，這裡補上時鐘起點
      if (store.incomingPitch) store.setIncomingPitch({ ...store.incomingPitch, startedAt: performance.now() });
      store.setGameState('ball_in_flight');
      break;
    case 'hit:result': {
      const result = { outcome: msg.outcome, label: msg.label, swung: msg.swung, play: msg.play };
      // startedAt 是打出去的球的唯一時鐘起點，球的位置與切換鏡頭都由它推算
      const now = performance.now();
      if (msg.play) store.startPlay({ ...result, startedAt: now, contactSec: getContactDelay(store.swingStartedAt, now) });
      else store.showResult(result);
      // 打者放開時已經揮了（見 useBatting），不可再播一次，也不可用回傳的位置覆寫；投手與觀戰者的畫面這時才揮
      if (!store.batterSwing) store.setBatterSwing(getBatterSwing(msg), getSwingAim(msg));
      const { holdMs, revealMs } = getHoldTimes(msg);
      resultHold.begin(holdMs, revealMs);
      break;
    }
    case 'count:update':
      store.setCount({ strikes: msg.strikes, balls: msg.balls, outs: msg.outs });
      store.setScore(msg.score);
      store.setGameState('pitcher_turn');
      store.setIncomingPitch(null);
      break;
    case 'inning:switch':
      store.setInningHalf(msg.half);
      store.resetCount();
      store.setScore(msg.score);
      // 只反轉角色；席位（seat）整場不變，這裡不得修改
      store.setRoom(store.roomId, getNextRole(store.role));
      store.setGameState('pitcher_turn');
      // 大字在停留結束時已清掉，這裡再清一次作為保險；揮棒動畫屬於原打者，新打者不接著播
      store.clearResult();
      store.setBatterSwing(null);
      store.clearPracticeSwing();
      store.setStance(0);
      break;
    case 'game:over':
      // 勝負以伺服器的 winner 為準，用戶端不自行比較分數
      store.setWinner(msg.winner);
      store.setScore(msg.score);
      if (watching) watching.finish();
      else store.setGamePhase('game_over');
      break;
    case 'room:rematch':
      rematch.reply(msg);
      break;
    case 'chat:message':
      useChatStore.getState().receive(msg, performance.now());
      break;
    case 'chat:rejected':
      useChatStore.getState().reject(msg.reason);
      break;
    case 'account:profile':
      profile.reply(msg);
      break;
    case 'opponent:disconnected':
      titleNotice.clear();
      // 打完後離開：留在結果畫面。大字停留中不可取消停留，排隊的 game:over 才會照常播完。
      // 舊版伺服器沒有 finished，但已經在結果畫面時同樣留下
      if (msg.finished || store.gamePhase === 'game_over') {
        store.setQueue(null); // 房間已經離開隊伍
        rematch.opponentLeft();
        break;
      }
      cancelResultHold(); // 要在 alert 之前：提示關閉後，到期的計時器會先執行
      clearChat();
      alert('對手已斷線');
      store.setSpectating(null); // 屬於已刪除的房間
      store.setIsPublic(false);
      store.setGamePhase('lobby');
      break;
  }
}
