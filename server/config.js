// server/config.js
// 所有可調整的數值集中在這裡，都可以用環境變數覆寫。
// Node.js 伺服器（index.js）與 Cloudflare 版（cloudflare/src）共用，不可引用 Node.js 專屬的模組。

const DEFAULTS = {
  PORT: 8080,
  HEARTBEAT_MS: 10000, // 心跳間隔；連續兩次沒有回應，第三次就中斷，所以 20 到 30 秒內會發現斷網
  MAX_CONNECTIONS: 150, // 同時連線數，含大廳、排隊與觀戰；150 條整天約 65,000 次請求
  MAX_ROOMS: 20, // 同時進行的比賽（名額），含等待對手的；打完的房間不算
  QUEUE_OFFER_SEC: 30, // 排隊輪到後，按「開始」的時間
  // 占用名額的限制（roomLimits.js）
  WAITING_LIMIT_SEC: 300, // 有人排隊時，等對手的上限
  CLOSING_NOTICE_SEC: 60, // 關閉等待中的房間前的預告
  IDLE_LIMIT_SEC: 120, // 比賽沒有進展的上限
  IDLE_NOTICE_SEC: 30, // 結束比賽前的預告
  MAX_CONNECTIONS_PER_ADDRESS: 6, // 同一個網路位址的連線數；沒有位址時（Node.js）不限制
  // 每日用量保護（dailyUsage.js）：免費方案超量只會停止服務，所以自己先停
  DAILY_REQUEST_LIMIT: 100000, // 一天的請求額度
  DAILY_STOP_PERCENT: 80, // 到了就不開新比賽
  DAILY_CLOSE_PERCENT: 90, // 到了就關閉沒在比賽的連線
  // 觀戰人數，含在 MAX_CONNECTIONS 內：全站上限保留大部分的連線給玩家
  MAX_SPECTATORS_PER_ROOM: 10,
  MAX_SPECTATORS: 40,
  MAX_LISTED_ROOMS: 20, // 首頁的公開房間列表最多幾筆，等待對手的優先
  ROOM_LIST_PUSH_MS: 2000, // 列表有變動時，集中這麼久再推送
  MAX_MESSAGE_BYTES: 4096, // 單則訊息；正常的訊息不到 200 位元組
  MESSAGES_PER_SEC: 20, // 單一連線長時間平均的訊息數；正常比賽一秒不到一則
  MESSAGE_BURST: 60, // 短時間內可以超出的量，連點按鈕不會碰到
  SWING_LOG_MAX_BYTES: 20 * 1024 * 1024, // 揮棒紀錄的檔案大小上限，約七萬球（Node.js）
  // 揮棒紀錄的筆數上限（Cloudflare）。免費方案每天只能寫 100,000 列，超過的話整個伺服器當天都無法啟動，
  // 所以總筆數就要低於一天的額度
  SWING_LOG_MAX_ROWS: 50000,
};

function readPositiveInt(env, name) {
  const text = env[name];
  if (text === undefined || text === '') return DEFAULTS[name];
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`環境變數 ${name} 必須是正整數`);
  return value;
}

/**
 * 由環境變數讀出設定。數值不合法時丟出例外，讓設定錯誤在啟動時就被發現。
 * @param {Record<string, string | undefined>} env
 */
function readConfig(env) {
  return {
    port: readPositiveInt(env, 'PORT'),
    heartbeatMs: readPositiveInt(env, 'HEARTBEAT_MS'),
    maxConnections: readPositiveInt(env, 'MAX_CONNECTIONS'),
    maxRooms: readPositiveInt(env, 'MAX_ROOMS'),
    queueOfferSec: readPositiveInt(env, 'QUEUE_OFFER_SEC'),
    waitingLimitSec: readPositiveInt(env, 'WAITING_LIMIT_SEC'),
    closingNoticeSec: readPositiveInt(env, 'CLOSING_NOTICE_SEC'),
    idleLimitSec: readPositiveInt(env, 'IDLE_LIMIT_SEC'),
    idleNoticeSec: readPositiveInt(env, 'IDLE_NOTICE_SEC'),
    maxConnectionsPerAddress: readPositiveInt(env, 'MAX_CONNECTIONS_PER_ADDRESS'),
    dailyRequestLimit: readPositiveInt(env, 'DAILY_REQUEST_LIMIT'),
    dailyStopPercent: readPositiveInt(env, 'DAILY_STOP_PERCENT'),
    dailyClosePercent: readPositiveInt(env, 'DAILY_CLOSE_PERCENT'),
    maxSpectatorsPerRoom: readPositiveInt(env, 'MAX_SPECTATORS_PER_ROOM'),
    maxSpectators: readPositiveInt(env, 'MAX_SPECTATORS'),
    maxListedRooms: readPositiveInt(env, 'MAX_LISTED_ROOMS'),
    roomListPushMs: readPositiveInt(env, 'ROOM_LIST_PUSH_MS'),
    maxMessageBytes: readPositiveInt(env, 'MAX_MESSAGE_BYTES'),
    messagesPerSec: readPositiveInt(env, 'MESSAGES_PER_SEC'),
    messageBurst: readPositiveInt(env, 'MESSAGE_BURST'),
    swingLogFile: env.SWING_LOG_FILE || null, // 沒設定就不記錄
    swingLogMaxBytes: readPositiveInt(env, 'SWING_LOG_MAX_BYTES'),
    swingLogMaxRows: readPositiveInt(env, 'SWING_LOG_MAX_ROWS'),
  };
}

module.exports = { DEFAULTS, readConfig };
