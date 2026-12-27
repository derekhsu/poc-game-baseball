// server/rateLimit.js

/**
 * 單一連線的訊息頻率限制（token bucket）：平均每秒 perSec 則，短時間內最多連續 burst 則。
 * @param {{ perSec: number, burst: number, now?: () => number }} options
 * @returns {() => boolean} 每收到一則呼叫一次；回傳 false 表示超過上限
 */
function createRateLimit({ perSec, burst, now = Date.now }) {
  let tokens = burst;
  let last = now();
  return () => {
    const time = now();
    // 系統時間往回調時不扣額度
    tokens = Math.min(burst, tokens + (Math.max(0, time - last) / 1000) * perSec);
    last = time;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

module.exports = { createRateLimit };
