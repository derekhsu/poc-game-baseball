// server/publicRooms.js
// 公開房間：房主的開關、首頁列表的內容，以及推送給在首頁的人。
// 列表每次都由房間資料產生，不另外維護名單；不可包含房間代碼，也不可讓人推測私人房間的存在。
const { nanoid } = require('nanoid');
const { getNames, getRoomByWs, getRooms, getVerified, sendTo } = require('./room');

const LIST_ID_LENGTH = 12; // 要猜不到，與觀戰代碼相同
const LIVE_STATES = new Set(['loading', 'pitcher_turn', 'ball_in_flight']); // 打完後停在結果畫面的不列出

/** 只有房主能在等待對手時開關。列表代碼不必給房主 */
function setPublic(ws, enabled) {
  const room = getRoomByWs(ws);
  if (!room || ws._seat !== 'host' || room.state !== 'waiting' || typeof enabled !== 'boolean') return;
  room.isPublic = enabled;
  if (enabled) room.listId ??= nanoid(LIST_ID_LENGTH);
  else room.listId = null; // 舊代碼失效，再公開時換一組
  sendTo(ws, 'room:public', { enabled });
}

/** 房間回到等待對手時呼叫：公開的房間換一組列表代碼，等待時間重新起算 */
function relist(room) {
  room.createdAt = Date.now();
  if (room.isPublic) room.listId = nanoid(LIST_ID_LENGTH);
}

/** 要列出的房間，最多 max 筆：先列等待對手的，等最久的在前 */
function getListedRooms(max) {
  const rooms = getRooms().filter((room) => room.isPublic);
  const waiting = rooms.filter((room) => room.state === 'waiting').sort((a, b) => a.createdAt - b.createdAt).slice(0, max);
  // 觀戰代碼可以公開：房主同時選擇了公開與開放觀戰
  const playing = rooms.filter((room) => room.watchId && LIVE_STATES.has(room.state)).slice(0, max - waiting.length);
  return { waiting, playing };
}

/**
 * 把列表推送給在首頁的人：連線中、不在任何房間、也沒在觀戰。
 * 用戶端不必詢問，因為 Cloudflare 的免費額度算的是收到的訊息，送出的不計。
 * 每條連線最後收到的內容記在 _listKey；不在首頁時為 undefined，所以一回到首頁就會立刻收到一次。
 * @param {object} options
 * @param {() => Iterable<object>} options.getSockets 使用中的連線
 * @param {number} options.maxListed
 * @param {number} options.pushMs 有變動時集中這麼久再送
 */
function createRoomListPusher({ getSockets, maxListed, pushMs }) {
  let timer = null; // 有變動等著送時才有值：沒有人連線時不可留下計時器，伺服器才能休眠

  // isDue：集中的時間已到，內容不同的人都要送；否則只送給剛到首頁的人
  const update = (isDue) => {
    const { waiting, playing } = getListedRooms(maxListed);
    // 等待時間不算變動，否則每次都不同。房主的名字隨 listId 固定；比賽中的要另外比對：
    // 第一球前對手換人時，watchId 與人數可能都和上次送出的相同
    const key = JSON.stringify([waiting.map((r) => r.listId), playing.map((r) => [r.watchId, r.spectators.size, getNames(r), getVerified(r)])]);
    const now = Date.now();
    for (const ws of getSockets()) {
      if (getRoomByWs(ws) || ws._watching) ws._listKey = undefined;
      else if (ws._listKey === undefined || (isDue && ws._listKey !== key)) {
        ws._listKey = key;
        sendTo(ws, 'room:list', {
          // 送已經過多久而不是時刻：兩台電腦的時鐘可能不同
          waiting: waiting.map((r) => ({
            listId: r.listId,
            name: getNames(r).host,
            waitedSec: Math.floor((now - r.createdAt) / 1000),
            ...(getVerified(r)?.host && { verified: true }),
          })),
          playing: playing.map((r) => {
            const verified = getVerified(r);
            return { watchId: r.watchId, watching: r.spectators.size, names: getNames(r), ...(verified && { verified }) };
          }),
        });
      } else if (ws._listKey !== key) {
        timer ??= setTimeout(() => {
          timer = null;
          update(true);
        }, pushMs);
      }
    }
  };

  return {
    /** 連線加入、離開或處理完一則訊息後呼叫；沒有變動時不做事 */
    sync: () => update(false),
    stop() {
      clearTimeout(timer);
      timer = null;
    },
  };
}

module.exports = { setPublic, relist, createRoomListPusher };
