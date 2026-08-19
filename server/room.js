// server/room.js
const { nanoid } = require('nanoid');
const { initialCount } = require('./gameEngine');

const rooms = new Map();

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
  };
  rooms.set(id, room);
  pitcherWs._roomId = id;
  pitcherWs._role = 'pitcher';
  return room;
}

function joinRoom(roomId, batterWs) {
  const room = rooms.get(roomId);
  if (!room) return { error: 'room_not_found' };
  if (room.batter) return { error: 'room_full' };
  room.batter = batterWs;
  batterWs._roomId = roomId;
  batterWs._role = 'batter';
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
