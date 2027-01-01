// 聊天的規則（純函式，不碰 DOM 與 store）：文字整理、可不可以送、顯示哪幾則、名字的稱呼、按鍵屬於誰。
import { cleanText } from './nickname.js';
import { TEAM_NAMES } from './store/scoreSelectors.js';

/** 每則最多幾個字（碼位），與 server/chat.js 相同 */
export const MAX_CHAT_LENGTH = 60;
/** 記憶體最多留幾則（玩家、觀戰者各自計算） */
export const MAX_MESSAGES = 50;
/** 收起時一則訊息顯示多久（毫秒），最後一段淡出 */
export const VISIBLE_MS = 8000;
export const FADE_MS = 1000;
/** 球場鏡頭（球在飛）時，收起的訊息淡到這個程度，才不會擋住球 */
export const FIELD_VIEW_OPACITY = 0.2;
const COLLAPSED_LIMIT = 4;
const COLLAPSED_SPECTATOR_LIMIT = 2;

/**
 * 聊天介面的位置與寬度。鏡頭的視角以高度為準，所以球員離畫面中央的距離跟著視窗高度：
 * 寬 = 50vw - vh% 的高 - px，限制在 [min, max]。太窄時訊息變成較多行，收起時仍以三行截斷。
 * - right（打者鏡頭）：收到投手伸手最遠處（batterView.js 的 PITCHER_REACH_RIGHT）
 * - left（投手鏡頭）：收到投手左緣
 * - result（結果畫面）：收到置中的按鈕左緣；內容垂直置中，top 放在說明那一行下面
 */
export const CHAT_PLACES = {
  left: { side: 'left', top: '84px', min: 190, max: 270, vh: 31, px: 24 },
  right: { side: 'right', top: '84px', min: 110, max: 250, vh: 17.5, px: 24 },
  result: { side: 'left', top: 'calc(50vh + 44px)', min: 110, max: 270, vh: 0, px: 124 },
};

export const toCssWidth = ({ min, max, vh, px }) => `clamp(${min}px, calc(50vw - ${vh}vh - ${px}px), ${max}px)`;

/** toCssWidth 在指定視窗大小下的像素值（測試用來確認不蓋到球員與按鈕） */
export const getChatWidth = ({ min, max, vh, px }, { width, height }) =>
  Math.min(Math.max(width / 2 - (vh * height) / 100 - px, min), max);

/** 玩家與觀戰者的訊息分開算上限，觀眾再多也擠不掉兩位玩家的話；順序不變 */
export function trimMessages(messages) {
  const left = { true: MAX_MESSAGES, false: MAX_MESSAGES };
  const kept = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const group = messages[i].from === 'spectator';
    if (left[group] === 0) continue;
    left[group] -= 1;
    kept.push(messages[i]);
  }
  return kept.reverse();
}

/** 與伺服器相同的整理；送出前先截短，太長的訊息會讓伺服器關閉連線 */
export const cleanChat = (value) => cleanText(value, MAX_CHAT_LENGTH);

/** 現在可以送出訊息嗎：比賽中與結果畫面，而且房間還在 */
export function canChat({ gamePhase, connectionStatus, isSpectator, opponentLeft, rematchUnavailable }) {
  if (connectionStatus !== 'open') return false;
  if (gamePhase === 'playing') return true;
  // 打完後：觀戰連線已經關閉；對手離開或自己斷過線，房間就不在了
  return gamePhase === 'game_over' && !isSpectator && !opponentLeft && rematchUnavailable !== 'disconnected';
}

/** 依兩個隱藏開關過濾。自己的訊息永遠看得到；觀戰者的第一個開關藏兩位玩家 */
export function pickExpanded(messages, { seat, isSpectator, hideOpponent, hideSpectators }) {
  return messages.filter((message) => {
    if (message.you) return true;
    if (message.from === 'spectator') return !hideSpectators;
    return !(hideOpponent && (isSpectator || message.from !== seat));
  });
}

/** 收起時顯示的幾則，舊的在前：還沒過時的最新 4 則，其中觀眾最多 2 則 */
export function pickCollapsed(messages, viewer, now) {
  const picked = [];
  let spectators = 0;
  for (const message of pickExpanded(messages, viewer).reverse()) {
    if (now - message.receivedAt >= VISIBLE_MS) continue;
    if (message.from === 'spectator') {
      if (spectators === COLLAPSED_SPECTATOR_LIMIT) continue;
      spectators += 1;
    }
    picked.unshift(message);
    if (picked.length === COLLAPSED_LIMIT) break;
  }
  return picked;
}

/** 收起的一則訊息的不透明度；8 秒的淡出照常計時，球場鏡頭不延後 */
export function getRecentOpacity({ receivedAt }, now, isFieldView) {
  if (now - receivedAt >= VISIBLE_MS - FADE_MS) return 0;
  return isFieldView ? FIELD_VIEW_OPACITY : 1;
}

const REJECT_TEXT = { too_fast: '傳得太快了，稍等一下再送', ended: '比賽已結束，不能再發言' };

/** chat:rejected 的說明；不認得的原因（較新的伺服器）給一般提示 */
export const getRejectText = (reason) => REJECT_TEXT[reason] ?? '訊息沒有送出';

/**
 * 一則訊息前面的稱呼。
 * @returns {{ prefix: string, name: string, team: 'host' | 'guest' | null }} team 為 null 表示觀眾
 */
export function getSpeaker({ from, name, you }, { isSpectator }) {
  if (from === 'spectator') return you ? { prefix: '', name: '你', team: null } : { prefix: '觀眾', name: name ?? '', team: null };
  if (you) return { prefix: '', name: '你', team: from };
  return { prefix: '', name: name ?? (isSpectator ? TEAM_NAMES[from] : '對手'), team: from };
}

/** 輸入法組字中：這時的 Enter 只確認選字。Safari 確認選字那一下 isComposing 已是 false，靠 229 認 */
export const isComposingKey = ({ isComposing, keyCode }) => isComposing === true || keyCode === 229;

/** 事件發生在聊天介面裡嗎 */
export const isChatTarget = (target) => Boolean(target?.closest?.('[data-chat]'));

/** 這個按鍵屬於輸入欄位或聊天介面，遊戲不可處理 */
export function isTypingTarget(target) {
  return Boolean(target?.isContentEditable) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName) || isChatTarget(target);
}

/**
 * 這個 keydown 要不要開啟聊天。
 * @param {KeyboardEvent} e
 * @param {boolean} byKeyboard 目前的焦點是用 Tab 鍵移過去的；是的話 Enter 照瀏覽器原本的行為
 */
export function shouldOpenOnEnter(e, byKeyboard) {
  if (e.key !== 'Enter' || isComposingKey(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  if (isTypingTarget(e.target)) return false;
  return !(byKeyboard && ['BUTTON', 'A'].includes(e.target?.tagName));
}
