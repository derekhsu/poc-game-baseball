// server/limitedLog.js
// 限量的錯誤紀錄：有人大量送出壞訊息時，紀錄不會被灌爆。

const WINDOW_MS = 60000;
const LINES_PER_WINDOW = 10;

/**
 * 每分鐘最多寫出 10 行，超過的只計數，下一次寫出時補上略過的筆數。
 * 呼叫端不可傳入訊息內容或 IP。
 * @param {object} [options]
 * @param {(line: string) => void} [options.write]
 * @param {() => number} [options.now]
 * @returns {(line: string) => void}
 */
function createLimitedLog({ write = console.error, now = Date.now } = {}) {
  let windowStart = -Infinity;
  let lines = 0;
  let skipped = 0;

  return (line) => {
    if (now() - windowStart >= WINDOW_MS) {
      if (skipped > 0) write(`（前一段時間略過 ${skipped} 筆紀錄）`);
      windowStart = now();
      lines = 0;
      skipped = 0;
    }
    if (lines >= LINES_PER_WINDOW) {
      skipped += 1;
      return;
    }
    lines += 1;
    write(line);
  };
}

module.exports = { createLimitedLog, LINES_PER_WINDOW, WINDOW_MS };
