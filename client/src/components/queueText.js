// 純函式：排隊與每日上限的顯示文字。

export const getQueueText = (ahead) => (ahead === 0 ? '下一個就是你' : `前面還有 ${ahead} 組`);
/** 結果畫面排隊中的再來一局，以兩人為一組 */
export const getRematchQueueText = (ahead) => `${ahead === 0 ? '下一個就是你們' : getQueueText(ahead)}，輪到會自動開始`;

// 收到伺服器給的秒數後，自己往下數
const countDown = (sec, receivedAt, now) => Math.max(Math.ceil(sec - (now - receivedAt) / 1000), 0);

/** 輪到後還剩幾秒；queue 是伺服器的 room:queue 加上收到時的 performance.now() */
export const getSecondsLeft = ({ offerSec, receivedAt }, now) => countDown(offerSec, receivedAt, now);

const CLOSING_TEXT = {
  waiting: (sec) => `有人在排隊，${sec} 秒後關閉這個房間`,
  idle: (sec) => `比賽沒有進展，${sec} 秒後結束`,
};
const CLOSED_TEXT = {
  waiting: '有人在排隊，而房間等太久沒有對手，已經關閉',
  idle: '比賽太久沒有進展，已經結束',
};

/** 房間即將關閉的預告；closing 是伺服器的 room:closing 加上收到時的 performance.now() */
export const getClosingText = ({ reason, sec, receivedAt }, now) => CLOSING_TEXT[reason](countDown(sec, receivedAt, now));

export const getClosedText = (reason) => CLOSED_TEXT[reason];

// 一天的幾點 → 中文的時段
const getPeriod = (hour) => {
  if (hour < 5) return '凌晨';
  if (hour < 12) return '早上';
  if (hour === 12) return '中午';
  return hour < 18 ? '下午' : '晚上';
};

/**
 * 每日額度在 00:00 UTC 重算。
 * @param {Date} now
 * @param {string} [timeZone] 省略時用使用者的時區
 */
export function getReopenText(now, timeZone) {
  const reopen = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(reopen);
  const [hour, minute] = ['hour', 'minute'].map((type) => Number(parts.find((part) => part.type === type).value));
  return `今天的名額已滿，${getPeriod(hour)} ${hour % 12 || 12}:${String(minute).padStart(2, '0')} 重新開放`;
}
