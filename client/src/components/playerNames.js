// 暱稱 → 畫面上的稱呼（純函式）。沒有取名時維持原本的文字。
import { TEAM_NAMES, getOpponentSeat } from '../store/scoreSelectors.js';

/** 玩家看到的對手稱呼 */
export function getOpponentName(names, seat) {
  return names?.[getOpponentSeat(seat)] ?? '對手';
}

/** 觀戰者看到的稱呼：一律帶隊伍，兩人同名才分得出來 */
export function getTeamName(names, seat) {
  return names?.[seat] ? `${TEAM_NAMES[seat]} ${names[seat]}` : TEAM_NAMES[seat];
}
