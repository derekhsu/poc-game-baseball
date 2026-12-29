// 個人頁面的文字（純函式）。

/** 勝除以場次；沒有比賽時顯示「－」 */
export function getWinRate({ wins, losses, draws }) {
  const games = wins + losses + draws;
  return games === 0 ? '－' : `${Math.round((wins / games) * 100)}%`;
}

/** '2026-12-09' → '12/9' */
export function formatDay(day) {
  const [, month, date] = (day ?? '').split('-');
  return date ? `${Number(month)}/${Number(date)}` : '';
}

/** '2026-03' → '2026 年 3 月加入' */
export function formatSince(since) {
  const [year, month] = (since ?? '').split('-');
  return month ? `${year} 年 ${Number(month)} 月加入` : '';
}

/** 比分是伺服器判定後記下的，這裡只決定顯示勝、敗或和 */
export function getResult(score, opponentScore) {
  if (score === opponentScore) return 'draw';
  return score > opponentScore ? 'win' : 'lose';
}

export function getOpponentLabel({ opponent, unnamed }) {
  return opponent ?? (unnamed ? '沒取暱稱的玩家' : '已刪除的玩家');
}
