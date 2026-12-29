// server/spectators.js
// 觀戰：開關、進出與通知。比賽中的訊息由 room.js 的 broadcast 一併轉送。
// 觀戰者不是玩家：只記在 room.spectators 與連線的 _watching，不可設定 _roomId、_role、_seat，
// 否則離線時會刪除房間，載入完成時也會影響開賽。
const { nanoid } = require('nanoid');
const { determineWinner } = require('./gameEngine');
const { countSpectators, findRoomByWatchId, getNames, getRoomByWs, getVerified, sendTo, sendToSpectators } = require('./room');

const WATCH_ID_LENGTH = 12; // 要猜不到，所以比房間代碼長；只放在連結裡，不必手動輸入

// 進場或狀態改變時的快照。不含這一球的球路：進行中的球不補播，從結果開始看
function getSnapshot(room) {
  const { strikes, balls, outs, score } = room.count;
  const verified = getVerified(room);
  return {
    state: room.state,
    half: room.half,
    names: getNames(room),
    ...(verified && { verified }),
    count: { strikes, balls, outs },
    score,
    stance: room.stance,
    winner: room.state === 'game_over' ? determineWinner(score) : null,
  };
}

/** 告訴兩位玩家是否開放觀戰與人數；觀戰代碼只給房主 */
function sendSpectating(room) {
  const status = { enabled: room.watchId !== null, watching: room.spectators.size };
  for (const ws of [room.pitcher, room.batter]) {
    sendTo(ws, 'room:spectating', ws?._seat === 'host' && room.watchId ? { ...status, watchId: room.watchId } : status);
  }
}

/** 房間進入載入中、比賽開始或回到等待時呼叫。沒有開放觀戰時不送任何訊息 */
function announceStart(room) {
  if (room.watchId === null) return;
  sendSpectating(room);
  sendToSpectators(room, 'spectate:state', getSnapshot(room));
}

/** 只有房主能在等待對手時開關；角色每半局交換，所以看席位 */
function setSpectating(ws, enabled) {
  const room = getRoomByWs(ws);
  if (!room || ws._seat !== 'host' || room.state !== 'waiting' || typeof enabled !== 'boolean') return;
  if (enabled) room.watchId ??= nanoid(WATCH_ID_LENGTH);
  else {
    room.watchId = null; // 舊連結失效，再開啟時換一組
    endSpectating(room, 'closed');
  }
  sendSpectating(room);
}

/**
 * 開始觀戰，或更新快照（斷線後回來、分頁回到前景時會重複送）。
 * @param {object} ws
 * @param {unknown} watchId
 * @param {{ maxSpectators: number, maxSpectatorsPerRoom: number }} limits
 */
function spectate(ws, watchId, { maxSpectators, maxSpectatorsPerRoom }) {
  if (getRoomByWs(ws)) {
    sendTo(ws, 'spectate:error', { error: 'already_playing' });
    return;
  }
  const room = findRoomByWatchId(watchId);
  if (!room || ws._watching !== room) {
    stopWatching(ws);
    // 房間不存在與沒開放觀戰不分開說明，才不會透露哪些房間存在
    if (!room) {
      sendTo(ws, 'spectate:error', { error: 'spectate_not_found' });
      return;
    }
    if (room.spectators.size >= maxSpectatorsPerRoom || countSpectators() >= maxSpectators) {
      sendTo(ws, 'spectate:error', { error: 'spectate_full' });
      return;
    }
    room.spectators.add(ws);
    ws._watching = room;
    sendSpectating(room);
  }
  sendTo(ws, 'spectate:state', getSnapshot(room));
}

/** 觀戰者自己離開；沒有在觀戰時不做事 */
function stopWatching(ws) {
  const room = ws._watching;
  if (!room) return;
  ws._watching = null;
  room.spectators.delete(ws);
  sendSpectating(room);
}

/** 觀戰關閉或房間結束：通知並清空名單 */
function endSpectating(room, reason) {
  sendToSpectators(room, 'spectate:ended', { reason });
  for (const ws of room.spectators) ws._watching = null;
  room.spectators.clear();
}

module.exports = { announceStart, setSpectating, spectate, stopWatching, endSpectating };
