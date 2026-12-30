// server/room.js
const { nanoid } = require('nanoid');
const { initialCount } = require('./gameEngine');
const { safeSend } = require('./safeSend');

const rooms = new Map();

// 一場比賽的狀態：建立房間與再來一局都從這裡開始，新增欄位時不會漏掉重設
function createMatchState() {
  return {
    count: initialCount(),
    currentPitch: null,
    half: 'top', // top = 投手先守，bottom = 換攻守
    // 目前打擊方的席位（'host' | 'guest'）。建立方先投球，所以從 'guest' 開始，換局時反轉。
    // 存成明確的資料而不從 room.batter._seat 推導，因為玩家斷線後 room.batter 可能是 null。
    battingSeat: 'guest',
    stance: 0, // 打者的站位（見 gameEngine.js），投球時固定；換局與換打者時歸零
    hasPitched: false, // 這一場投出過合法的球嗎；還沒投球時對手離開，房間保留
    rematch: new Set(), // 打完後已按下「再來一局」的席位
    progressAt: 0, // 比賽最後一次有進展的時間（伺服器的時鐘），見 roomLimits.js
    closing: null, // 已預告關閉：{ reason, since, at }
  };
}

// 席位（seat）與角色（role）是兩回事：
// - 席位：'host'（建立房間的一方）或 'guest'（加入的一方），存在連線的 _seat，房間存續期間不變。
// - 角色：'pitcher' 或 'batter'，存在連線的 _role 與 room.pitcher / room.batter，每半局交換。
// 比分一律以席位為鍵。
function createRoom(pitcherWs) {
  const id = nanoid(6).toUpperCase();
  const room = {
    id,
    pitcher: pitcherWs,
    batter: null,
    state: 'waiting', // waiting | loading（等雙方載入模型）| pitcher_turn | ball_in_flight | game_over
    matchId: null, // 揮棒紀錄用的隨機編號，雙方到齊時指定
    ...createMatchState(),
    watchId: null, // 觀戰代碼，與房間代碼不同；null 表示沒有開放觀戰
    isPublic: false, // 是否公開在首頁；開賽後不變，用來列出可以觀戰的比賽
    listId: null, // 列表代碼，從首頁加入時使用；只有公開而且等待對手時才有，見 publicRooms.js
    createdAt: Date.now(), // 用來算等了多久；對手在第一球前離開時重新起算
    spectators: new Set(), // 觀戰者的連線，進出見 spectators.js
  };
  rooms.set(id, room);
  pitcherWs._roomId = id;
  pitcherWs._role = 'pitcher';
  pitcherWs._seat = 'host';
  return room;
}

// 檢查能否加入，不改動任何狀態。可以加入時回傳 null，否則回傳錯誤代碼。
// 換房時要先檢查、再離開舊房間，加入失敗才能保留原本的房間。
function getJoinError(roomId, ws) {
  const room = rooms.get(roomId);
  if (!room) return 'room_not_found';
  // 自己的房間也視為已滿，否則同一條連線會同時是投手與打者
  if (room.batter || room.pitcher === ws) return 'room_full';
  return null;
}

// 呼叫前，連線必須已離開原本的房間（createRoom 亦同，見 messageHandler.js 的 leaveRoom）
function joinRoom(roomId, batterWs) {
  const error = getJoinError(roomId, batterWs);
  if (error) return { error };
  const room = rooms.get(roomId);
  room.batter = batterWs;
  batterWs._roomId = roomId;
  batterWs._role = 'batter';
  batterWs._seat = 'guest';
  room.listId = null;
  room.state = 'loading'; // 雙方都載入完才由 messageHandler.js 改成 pitcher_turn
  return { room };
}

function countRooms() {
  return rooms.size;
}

/** 占用名額的房間數：打完停在結果畫面的不算 */
function countActiveRooms() {
  let count = 0;
  for (const room of rooms.values()) if (room.state !== 'game_over') count += 1;
  return count;
}

/** 所有房間，依建立的順序 */
function getRooms() {
  return [...rooms.values()];
}

function clearRooms() {
  rooms.clear();
}

function getRoom(roomId) {
  return rooms.get(roomId);
}

// 沒有開放觀戰的房間 watchId 是 null，所以要先確認傳入的是字串
function findRoomByWatchId(watchId) {
  if (typeof watchId !== 'string') return undefined;
  return [...rooms.values()].find((room) => room.watchId === watchId);
}

// 不在列表上的房間 listId 是 null，理由同上
function findRoomByListId(listId) {
  if (typeof listId !== 'string') return undefined;
  return [...rooms.values()].find((room) => room.listId === listId);
}

/** 全站的觀戰人數 */
function countSpectators() {
  let count = 0;
  for (const room of rooms.values()) count += room.spectators.size;
  return count;
}

function getRoomByWs(ws) {
  return rooms.get(ws._roomId);
}

const playerAt = (room, seat) => [room.pitcher, room.batter].find((ws) => ws?._seat === seat);

// 兩個席位目前的暱稱，沒有人或沒取名為 null。名字記在連線上，房間裡不能改，所以不另外複製
function getNames(room) {
  const nameOf = (seat) => playerAt(room, seat)?._name ?? null;
  return { host: nameOf('host'), guest: nameOf('guest') };
}

// 兩個席位的帳號編號，訪客為 null。只交給伺服器端記戰績，不可放進任何訊息
function getAccounts(room) {
  const idOf = (seat) => playerAt(room, seat)?._accountId ?? null;
  return { host: idOf('host'), guest: idOf('guest') };
}

// 兩個席位是不是登入者。沒有人登入時回傳 undefined，訊息就不帶 verified，與沒有登入功能時相同
function getVerified(room) {
  const isVerified = (seat) => Boolean(playerAt(room, seat)?._verified);
  const verified = { host: isVerified('host'), guest: isVerified('guest') };
  return verified.host || verified.guest ? verified : undefined;
}

// 加入的一方在第一球前離開：房間留給房主繼續等。呼叫端負責通知與重新公開
function removeGuest(room) {
  const guest = room.batter;
  guest._roomId = null;
  guest._role = null;
  guest._seat = null;
  room.batter = null;
  room.matchId = null;
  room.stance = 0;
  room.state = 'waiting';
}

// 玩家離開：房間直接刪除，雙方都不再屬於它（沒有重連機制）。第一球前的 guest 離開走 removeGuest。
// 回傳已刪除的房間，其中只剩留下的一方，供呼叫端通知；連線不在任何房間時回傳 null。
function removePlayer(ws) {
  const room = getRoomByWs(ws);
  if (!room) return null;
  rooms.delete(room.id);
  for (const player of [room.pitcher, room.batter]) {
    if (!player) continue;
    player._roomId = null;
    player._role = null;
    player._seat = null;
  }
  if (room.pitcher === ws) room.pitcher = null;
  if (room.batter === ws) room.batter = null;
  return room;
}

/** 伺服器決定關閉房間：雙方都不再屬於它。回傳原本的玩家，觀戰者由呼叫端處理 */
function deleteRoom(room) {
  rooms.delete(room.id);
  const players = [room.pitcher, room.batter].filter(Boolean);
  for (const player of players) {
    player._roomId = null;
    player._role = null;
    player._seat = null;
  }
  return players;
}

// 送給雙方與觀戰者，永遠先送玩家
function broadcast(room, type, payload = {}) {
  const msg = JSON.stringify({ type, ...payload });
  for (const ws of [room.pitcher, room.batter, ...room.spectators]) safeSend(ws, msg);
}

function sendToSpectators(room, type, payload = {}) {
  const msg = JSON.stringify({ type, ...payload });
  for (const ws of room.spectators) safeSend(ws, msg);
}

function sendTo(ws, type, payload = {}) {
  safeSend(ws, JSON.stringify({ type, ...payload }));
}

module.exports = {
  createMatchState, removeGuest, createRoom, countRooms, countActiveRooms, getRooms, clearRooms, getJoinError, joinRoom, getRoom, getRoomByWs, removePlayer, deleteRoom,
  findRoomByWatchId, findRoomByListId, getNames, getVerified, getAccounts, countSpectators, broadcast, sendToSpectators, sendTo,
};
