// server/room.js
const { nanoid } = require('nanoid');
const { initialCount } = require('./gameEngine');

const rooms = new Map();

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
    state: 'waiting', // waiting | pitcher_turn | ball_in_flight | game_over
    count: initialCount(),
    currentPitch: null,
    half: 'top', // top = 投手先守，bottom = 換攻守
    // 目前打擊方的席位（'host' | 'guest'）。建立方先投球，所以從 'guest' 開始，換局時反轉。
    // 存成明確的資料而不從 room.batter._seat 推導，因為玩家斷線後 room.batter 可能是 null。
    battingSeat: 'guest',
  };
  rooms.set(id, room);
  pitcherWs._roomId = id;
  pitcherWs._role = 'pitcher';
  pitcherWs._seat = 'host';
  return room;
}

function joinRoom(roomId, batterWs) {
  const room = rooms.get(roomId);
  if (!room) return { error: 'room_not_found' };
  if (room.batter) return { error: 'room_full' };
  room.batter = batterWs;
  batterWs._roomId = roomId;
  batterWs._role = 'batter';
  batterWs._seat = 'guest';
  room.state = 'pitcher_turn';
  return { room };
}

function getRoom(roomId) {
  return rooms.get(roomId);
}

function getRoomByWs(ws) {
  return rooms.get(ws._roomId);
}

function removePlayer(ws) {
  const room = getRoomByWs(ws);
  if (!room) return null;
  if (room.pitcher === ws) room.pitcher = null;
  if (room.batter === ws) room.batter = null;
  return room;
}

function broadcast(room, type, payload = {}) {
  const msg = JSON.stringify({ type, ...payload });
  if (room.pitcher?.readyState === 1) room.pitcher.send(msg);
  if (room.batter?.readyState === 1) room.batter.send(msg);
}

function sendTo(ws, type, payload = {}) {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ type, ...payload }));
}

module.exports = { createRoom, joinRoom, getRoom, getRoomByWs, removePlayer, broadcast, sendTo };
