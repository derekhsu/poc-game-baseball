// client/src/components/waitedText.js
// 等了多久 → 說明（純函式）。只到分鐘，畫面不必每秒更新。
// 不寫「已等不到 1 分鐘」，會被讀成「等不到」。
export function getWaitedText(sec) {
  const minutes = Math.floor(sec / 60);
  if (!(minutes >= 1)) return '剛開始等';
  if (minutes < 60) return `已等 ${minutes} 分鐘`;
  const rest = minutes % 60;
  return `已等 ${Math.floor(minutes / 60)} 小時${rest ? ` ${rest} 分鐘` : ''}`;
}
