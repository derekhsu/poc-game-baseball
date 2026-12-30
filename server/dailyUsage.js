// 每日用量的估算（規格第 5 節）：建立的連線數 × 2 + 收到的訊息數 ÷ 20，以 UTC 換日，與 Cloudflare 的額度一致。
// 連線以 2 計，因為經過 Pages 時 Worker 的請求是兩次。寧可高估。
// 不可使用 node: 模組，cloudflare/ 共用。

/** 存檔間隔；每次寫 1 列 */
const SAVE_MS = 5 * 60_000;
const MESSAGES_PER_REQUEST = 20;
const REQUESTS_PER_CONNECTION = 2;

/**
 * @param {object} options
 * @param {number} options.limit 一天的請求額度
 * @param {number} options.stopPercent 到了就不開新比賽
 * @param {number} options.closePercent 到了就關閉沒在比賽的連線
 * @param {() => ({ day: string, connections: number, messages: number } | null)} [options.load] 啟動時讀回
 * @param {(record: { day: string, connections: number, messages: number }) => void} [options.save]
 * @param {(line: string) => void} [options.log]
 * @param {() => number} [options.now]
 */
function createDailyUsage({
  limit, stopPercent, closePercent, load = () => null, save = () => {}, log = () => {}, now = () => Date.now(),
}) {
  const today = () => new Date(now()).toISOString().slice(0, 10);
  let day = today();
  let connections = 0;
  let messages = 0;
  let savedAt = now();
  let isDirty = false;

  // 讀寫失敗只記錄，不影響比賽
  try {
    const record = load();
    if (record?.day === day) ({ connections, messages } = record);
  } catch (err) {
    log(`用量讀取失敗：${err.message}`);
  }

  const roll = () => {
    const current = today();
    if (current === day) return;
    day = current;
    connections = 0;
    messages = 0;
  };

  const flush = () => {
    roll();
    savedAt = now();
    if (!isDirty) return;
    isDirty = false;
    try {
      save({ day, connections, messages });
    } catch (err) {
      log(`用量寫入失敗：${err.message}`);
    }
  };

  const count = (addConnections, addMessages) => {
    roll();
    connections += addConnections;
    messages += addMessages;
    isDirty = true;
  };

  return {
    connection: () => count(1, 0),
    message: () => count(0, 1),
    flush,
    /** 每個心跳呼叫一次，滿 SAVE_MS 才寫 */
    tick() {
      if (now() - savedAt >= SAVE_MS) flush();
    },
    /** 0 正常、1 不開新比賽、2 關閉沒在比賽的連線 */
    level() {
      roll();
      const percent = ((connections * REQUESTS_PER_CONNECTION + messages / MESSAGES_PER_REQUEST) * 100) / limit;
      if (percent >= closePercent) return 2;
      return percent >= stopPercent ? 1 : 0;
    },
  };
}

module.exports = { createDailyUsage, SAVE_MS };
