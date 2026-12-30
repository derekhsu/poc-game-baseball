// client/src/components/watchText.js
// 觀戰頁面的狀態 → 說明（純函式）。結束的代碼來自伺服器的 spectate:error 與 spectate:ended。
import { getReopenText } from './queueText.js';

const ONGOING_TEXT = {
  entering: '正在進入比賽...',
  reconnecting: '連線中斷，正在重新連線...',
  waiting: '比賽還沒開始，對手加入後會自動播放',
  loading: '比賽即將開始',
  playing: '球員模型載入完成後會自動播放',
};
const OVER_TEXT = {
  spectate_not_found: '這場比賽已經結束，或沒有開放觀戰',
  spectate_full: '觀戰人數已滿，請稍後再試',
  closed: '房主已關閉觀戰',
  player_left: '比賽已中止，有玩家離開',
};

/** 已經不能繼續觀戰：連線已關閉，使用者按按鈕才會再連線 */
export function isWatchOver(status) {
  return !Object.hasOwn(ONGOING_TEXT, status);
}

export function getWatchText(status) {
  if (status === 'daily_limit') return getReopenText(new Date());
  return ONGOING_TEXT[status] ?? OVER_TEXT[status] ?? '無法進入比賽，請再試一次';
}
