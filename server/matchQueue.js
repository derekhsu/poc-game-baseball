// 比賽名額與排隊（規格 docs/plans/2026-12-30-match-queue-design.md 第 2、3 節）。
// 名額由目前狀況推算，不另外加減計數：沒打完的房間數加上已輪到、還沒確認的連線數。
// 排隊的單位是一組：一條想建立房間的連線，或一間雙方都按了「再來一局」的房間，共用一個先到先得的隊伍。
// 不設計時器：呼叫端在每則訊息、連線離開與心跳之後呼叫 sync，逾時由心跳呼叫 expire。
// 不可使用 node: 模組，cloudflare/ 共用。
const { countActiveRooms, getRoom, getRoomByWs, sendTo } = require('./room');

/** 用戶端收到後才開始倒數，多等這麼久，伺服器才不會比畫面早收回 */
const OFFER_GRACE_MS = 1000;

/**
 * @param {object} options
 * @param {number} options.maxRooms 同時進行的比賽上限
 * @param {number} options.offerSec 輪到後的確認時間
 * @param {(room: object) => void} options.restart 開始下一場（再來一局）
 */
function createMatchQueue({ maxRooms, offerSec, restart }) {
  let queue = []; // { ws } 或 { room }，先到的在前；sent 是最後送過的順位
  const offers = new Map(); // 已輪到的連線 → 期限

  const occupied = () => countActiveRooms() + offers.size;
  const hasSpace = () => queue.length === 0 && occupied() < maxRooms;
  const playersOf = (entry) => (entry.ws ? [entry.ws] : [entry.room.pitcher, entry.room.batter]);
  // 進了房間或開始觀戰就不再排隊
  const isBusy = (ws) => Boolean(getRoomByWs(ws) || ws._watching);
  const isValid = (entry) => (entry.ws
    ? !isBusy(entry.ws)
    : getRoom(entry.room.id) === entry.room && entry.room.state === 'game_over' && entry.room.rematch.size === 2);

  const send = (entry, extra) => {
    for (const ws of playersOf(entry)) sendTo(ws, 'room:queue', { ahead: entry.sent, ...extra });
  };

  /** 清掉失效的組、依序發放空出的名額，再告訴順位有變的人 */
  function sync(now) {
    for (const ws of offers.keys()) if (isBusy(ws)) offers.delete(ws);
    queue = queue.filter(isValid);
    while (queue.length > 0 && occupied() < maxRooms) {
      const entry = queue.shift();
      if (entry.ws) {
        offers.set(entry.ws, now + offerSec * 1000);
        sendTo(entry.ws, 'room:queue', { ahead: 0, offerSec });
      } else restart(entry.room);
    }
    queue.forEach((entry, ahead) => {
      if (entry.sent === ahead) return;
      entry.sent = ahead;
      send(entry);
    });
  }

  return {
    sync,
    /** 有空名額而且沒人排隊 */
    hasSpace,
    hasOffer: (ws) => offers.has(ws),
    hasRoom: (room) => queue.some((entry) => entry.room === room),
    /** 連線排到隊尾；已經在隊伍裡或已輪到的，只重送目前的狀態 */
    enqueue(ws, now) {
      if (offers.has(ws)) {
        sendTo(ws, 'room:queue', { ahead: 0, offerSec: Math.max(Math.ceil((offers.get(ws) - now) / 1000), 0) });
        return;
      }
      const entry = queue.find((item) => item.ws === ws);
      if (entry) send(entry);
      else queue.push({ ws });
    },
    enqueueRoom(room) {
      queue.push({ room });
    },
    /** 輪到的連線建立房間了 */
    claim(ws) {
      offers.delete(ws);
    },
    /** 連線離開或自己取消。回傳原本有沒有在隊伍裡 */
    remove(ws) {
      const before = queue.length;
      queue = queue.filter((entry) => entry.ws !== ws);
      return offers.delete(ws) || queue.length < before;
    },
    /** 時間到還沒按開始的移出隊伍 */
    expire(now) {
      for (const [ws, deadline] of offers) {
        if (now < deadline + OFFER_GRACE_MS) continue;
        offers.delete(ws);
        sendTo(ws, 'room:queue_left', { reason: 'expired' });
      }
    },
    /** 清空隊伍並說明原因 */
    flush(reason) {
      const players = [...offers.keys(), ...queue.flatMap(playersOf)];
      for (const entry of queue) entry.room?.rematch.clear();
      offers.clear();
      queue = [];
      for (const ws of players) sendTo(ws, 'room:queue_left', { reason });
    },
    /** 目前的隊伍，給測試檢查 */
    state: () => ({ offered: [...offers.keys()], queued: queue.map((entry) => entry.ws ?? entry.room) }),
  };
}

module.exports = { createMatchQueue, OFFER_GRACE_MS };
