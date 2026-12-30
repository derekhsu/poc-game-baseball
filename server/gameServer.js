// server/gameServer.js
// 組成一個遊戲伺服器：連線管理、遊戲訊息、心跳與揮棒紀錄。
// 不碰網路，由各執行環境的轉接層呼叫：Node.js 是 index.js，Cloudflare 是 cloudflare/src/index.js。

const { createConnections, CLOSE } = require('./connections');
const { createDailyUsage } = require('./dailyUsage');
const { createLimitedLog } = require('./limitedLog');
const { configure, handleMessage, handleDisconnect, syncQueue, expireQueueOffers, getQueueState } = require('./messageHandler');
const { setIdentity } = require('./nickname');
const { createRoomListPusher } = require('./publicRooms');
const { clearRooms, getRoomByWs } = require('./room');
const { toSwingRecord } = require('./swingRecord');

// 用量保護關閉打完的連線前，等結果播完；要比 client 的 resultHold 最長停留久
const RESULT_DISPLAY_MS = 10_000;
const LIVE_STATES = new Set(['loading', 'pitcher_turn', 'ball_in_flight']);

/** 用量快到上限時可以關閉的連線：只留比賽中的玩家與觀戰者，打完的等結果播完 */
function isIdleSocket(ws, now) {
  const room = getRoomByWs(ws) || ws._watching;
  if (room && LIVE_STATES.has(room.state)) return false;
  const overAt = room ? room.state === 'game_over' && room.overAt : ws._overAt;
  return !overAt || now - overAt >= RESULT_DISPLAY_MS;
}

/**
 * 同一個程序只能有一個：房間存在 room.js 的模組變數裡。
 * @param {object} options
 * @param {ReturnType<import('./config').readConfig>} options.config
 * @param {(record: object) => void} [options.onSwing] 每一球判定後的紀錄；丟出例外不影響比賽
 * @param {(accountId: string, name: string | null) => void} [options.onRename] 登入者改了暱稱；丟出例外不影響連線
 * @param {(result: object) => void} [options.onResult] 見 messageHandler.js；丟出例外不影響比賽
 * @param {(accountId: string) => object | null} [options.getProfile] 見 messageHandler.js；丟出例外時不回覆
 * @param {(ws: object) => void} [options.abort] 見 connections.js
 * @param {(line: string) => void} [options.log]
 * @param {{ load: Function, save: Function }} [options.usageStore] 每日用量的存放處；沒有就只記在記憶體，見 dailyUsage.js
 */
function createGameServer({ config, onSwing = () => {}, onRename = () => {}, onResult = () => {}, getProfile = () => null, abort, log = createLimitedLog(), usageStore }) {
  const usage = createDailyUsage({
    limit: config.dailyRequestLimit,
    stopPercent: config.dailyStopPercent,
    closePercent: config.dailyClosePercent,
    load: usageStore?.load,
    save: usageStore?.save,
    log,
  });
  clearRooms(); // 重新建立時，之前留下的房間裡都是已經中斷的連線
  configure({
    maxRooms: config.maxRooms,
    queueOfferSec: config.queueOfferSec,
    waitingLimitSec: config.waitingLimitSec,
    closingNoticeSec: config.closingNoticeSec,
    idleLimitSec: config.idleLimitSec,
    idleNoticeSec: config.idleNoticeSec,
    getUsageLevel: usage.level,
    maxSpectators: config.maxSpectators,
    maxSpectatorsPerRoom: config.maxSpectatorsPerRoom,
    onPitchResolved: (room, swing, result) => {
      try {
        onSwing(toSwingRecord(room, swing, result));
      } catch (err) {
        log(`揮棒紀錄失敗：${err.message}`);
      }
    },
    onRename: (accountId, name) => {
      try {
        onRename(accountId, name);
      } catch (err) {
        log(`帳號暱稱寫入失敗：${err.message}`);
      }
    },
    onResult: (result) => {
      try {
        onResult(result);
      } catch (err) {
        log(`戰績寫入失敗：${err.message}`);
      }
    },
    getProfile: (accountId) => {
      try {
        return getProfile(accountId);
      } catch (err) {
        log(`個人頁面讀取失敗：${err.message}`);
        return null;
      }
    },
  });

  const connections = createConnections({
    config,
    onMessage(ws, msg) {
      handleMessage(ws, msg);
      update();
    },
    onLeave(ws) {
      handleDisconnect(ws);
      update();
      if (connections.size === 0) usage.flush(); // 之後可能很久沒有人，重新部署也才不會歸零
    },
    abort,
    log,
  });
  const roomList = createRoomListPusher({
    getSockets: connections.sockets,
    maxListed: config.maxListedRooms,
    pushMs: config.roomListPushMs,
  });
  let heartbeat = null;
  let isUpdating = false;

  // 每則訊息、連線加入與離開、心跳之後都比對一次，會影響名額與列表的動作才不必逐一記得通知
  function update() {
    if (isUpdating) return; // 底下關閉連線時會再進來，外層的迴圈會處理完
    isUpdating = true;
    try {
      if (usage.level() === 2) {
        const now = Date.now();
        for (const ws of [...connections.sockets()]) if (isIdleSocket(ws, now)) connections.drop(ws, CLOSE.dailyLimit);
      }
      syncQueue();
      roomList.sync();
    } finally {
      isUpdating = false;
    }
  }

  return {
    /**
     * @param {object} ws
     * @param {{ id: string, name: string | null, named?: boolean, tag?: string } | null} [account] 登入者的帳號；null 是訪客，
     *   省略代表這個網址不能登入。身分在連線建立時決定，之後不變
     * @param {string} [address] 同一來源的計數鍵（見 connections.js），這裡不解讀
     */
    accept(ws, account, address) {
      usage.connection(); // 被拒絕的也用掉了額度
      if (usage.level() === 2) {
        connections.reject(ws, CLOSE.dailyLimit);
        update(); // 這一條讓用量跨過上限時，其他沒在比賽的連線也要關閉
        return;
      }
      if (account) setIdentity(ws, account.name, account.id);
      // 要在第一則心跳：用戶端收到第一則訊息就會送出暱稱，晚一步的話舊名字會蓋掉帳號的
      // 逐欄挑選：account 裡有帳號編號，不可整個送出。named 與 tag 原樣轉送，這裡不解讀
      connections.accept(ws, account === undefined ? undefined : {
        account: account && { name: ws._name, named: account.named, tag: account.tag },
      }, address);
      update();
      heartbeat ??= setInterval(() => {
        connections.checkAll();
        expireQueueOffers();
        update();
        usage.tick();
        if (connections.size > 0) return;
        // 沒有人連線時停下來：在 Cloudflare 上，計時器會讓物件一直佔用免費額度
        clearInterval(heartbeat);
        heartbeat = null;
      }, config.heartbeatMs);
    },
    receive(ws, raw) {
      usage.message();
      connections.receive(ws, raw);
    },
    // 以下兩個給測試檢查
    queueState: getQueueState,
    usageLevel: usage.level,
    fail: connections.fail,
    leave: connections.leave,
    /** 停止服務：通知並關閉所有連線 */
    close() {
      clearInterval(heartbeat);
      heartbeat = null;
      roomList.stop();
      connections.closeAll();
      usage.flush();
    },
  };
}

module.exports = { createGameServer };
