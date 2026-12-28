// client/src/store/scoreSelectors.js
// 席位（host / guest）到「你 / 對手」的對應邏輯。
// 純函式：不引用 React 與 zustand，不修改傳入的物件。

/**
 * 席位：建立房間的一方為 'host'，加入的一方為 'guest'。房間存續期間不變。
 * @typedef {'host' | 'guest'} Seat
 */

/**
 * 以席位為鍵的比分，由伺服器送來。
 * @typedef {{ host: number, guest: number }} Score
 */

/** 觀戰者看到的隊伍名稱，與球衣顏色（playerModel.js 的 TEAMS）一致 */
export const TEAM_NAMES = { host: '紅隊', guest: '藍隊' };

/**
 * 判斷傳入值是否為合法的席位。
 * @param {unknown} seat 要檢查的值
 * @returns {boolean} 是 'host' 或 'guest' 時為 true
 */
function isSeat(seat) {
  return seat === 'host' || seat === 'guest';
}

/**
 * 讀取某個席位的分數；席位不合法、比分不存在或該欄不是數字時回傳 0。
 * @param {Score | null | undefined} score 以席位為鍵的比分
 * @param {Seat | null | undefined} seat 要讀取的席位
 * @returns {number} 該席位的分數
 */
function readScore(score, seat) {
  if (!isSeat(seat) || !score) return 0;
  const value = score[seat];
  return typeof value === 'number' ? value : 0;
}

/**
 * 取得對手的席位。
 * @param {Seat | null | undefined} seat 自己的席位
 * @returns {Seat | null} 對手的席位；自己的席位未知時為 null
 */
export function getOpponentSeat(seat) {
  if (seat === 'host') return 'guest';
  if (seat === 'guest') return 'host';
  return null;
}

/**
 * 取得自己的分數。
 * @param {Score | null | undefined} score 以席位為鍵的比分
 * @param {Seat | null | undefined} seat 自己的席位
 * @returns {number} 自己的分數；席位未知時為 0
 */
export function getMyScore(score, seat) {
  return readScore(score, seat);
}

/**
 * 取得對手的分數。
 * @param {Score | null | undefined} score 以席位為鍵的比分
 * @param {Seat | null | undefined} seat 自己的席位
 * @returns {number} 對手的分數；席位未知時為 0
 */
export function getOpponentScore(score, seat) {
  return readScore(score, getOpponentSeat(seat));
}

/**
 * 由伺服器判定的 winner 與自己的席位，得出自己的勝負。
 * 勝負一律以伺服器送來的 winner 為準，這裡不比較分數。
 * winner 或 seat 無法辨識時（例如尚未收到 game:over）回傳 'draw'，不會誤判為勝或負。
 * @param {Seat | 'draw' | null | undefined} winner 伺服器在 game:over 送來的勝方
 * @param {Seat | null | undefined} seat 自己的席位
 * @returns {'win' | 'lose' | 'draw'} 自己的勝負
 */
export function getMatchResult(winner, seat) {
  if (!isSeat(winner) || !isSeat(seat)) return 'draw';
  return winner === seat ? 'win' : 'lose';
}
