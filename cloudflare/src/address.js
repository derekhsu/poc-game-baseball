// 純函式：玩家的網路位址 → 遊戲伺服器用來計算同一來源連線數的鍵。只在記憶體使用，不可寫進資料庫與紀錄。

/**
 * IPv4 用原值；IPv6 取前 64 位元，同一個網路裡換後半段很容易。
 * @param {string | null} ip CF-Connecting-IP
 * @returns {string | null}
 */
export function addressKey(ip) {
  if (!ip) return null;
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1); // IPv4，含 ::ffff: 開頭的寫法
  // :: 代表一串 0，先補回八段
  const [head, tail] = ip.toLowerCase().split('::');
  const split = (part) => (part ? part.split(':') : []);
  const groups = split(head);
  if (tail !== undefined) groups.push(...Array(8 - groups.length - split(tail).length).fill('0'), ...split(tail));
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':');
}
