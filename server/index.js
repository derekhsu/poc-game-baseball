// server/index.js
const { WebSocketServer } = require('ws');
const { createRoom, joinRoom, getRoomByWs, removePlayer, broadcast, sendTo } = require('./room');
const { resolveAtBat, applyResult } = require('./gameEngine');

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });

console.log(`WebSocket server running on ws://localhost:${PORT}`);

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      handleMessage(ws, msg);
    } catch (e) {
      console.error('Invalid message:', e);
    }
  });
  ws.on('close', () => handleDisconnect(ws));
});

function handleMessage(ws, msg) {
  switch (msg.type) {
    case 'room:create': {
      const room = createRoom(ws);
      sendTo(ws, 'room:created', { roomId: room.id, role: 'pitcher' });
      break;
    }
    case 'room:join': {
      const result = joinRoom(msg.roomId, ws);
      if (result.error) {
        sendTo(ws, 'room:error', { error: result.error });
        return;
      }
      const room = result.room;
      sendTo(room.pitcher, 'game:ready', { role: 'pitcher' });
      sendTo(room.batter, 'game:ready', { role: 'batter' });
      break;
    }
    case 'pitch:throw': {
      const room = getRoomByWs(ws);
      if (!room || room.state !== 'pitcher_turn') return;
      room.currentPitch = { type: msg.pitchType, targetX: msg.targetX, targetY: msg.targetY };
      room.state = 'ball_in_flight';
      sendTo(room.batter, 'pitch:incoming', {
        pitchType: msg.pitchType,
        targetX: msg.targetX,
        targetY: msg.targetY,
        speed: msg.speed,
      });
      sendTo(room.pitcher, 'pitch:confirmed', {});
      break;
    }
    case 'swing:attempt': {
      const room = getRoomByWs(ws);
      if (!room || room.state !== 'ball_in_flight') return;
      const pitch = room.currentPitch;
      const swing = { timing: msg.timing, directionX: msg.directionX };
      const { outcome, label } = resolveAtBat(pitch, swing);
      const { count, event } = applyResult(room.count, outcome);
      room.count = count;
      room.state = 'pitcher_turn';

      broadcast(room, 'hit:result', { outcome, label });
      broadcast(room, 'count:update', {
        strikes: count.strikes,
        balls: count.balls,
        outs: count.outs,
        score: count.score,
      });

      if (event === 'inning_over') handleInningOver(room);
      break;
    }
    case 'pitch:no_swing': {
      const room = getRoomByWs(ws);
      if (!room || room.state !== 'ball_in_flight') return;
      const pitch = room.currentPitch;
      const { outcome, label } = resolveAtBat(pitch, null);
      const { count, event } = applyResult(room.count, outcome);
      room.count = count;
      room.state = 'pitcher_turn';

      broadcast(room, 'hit:result', { outcome, label });
      broadcast(room, 'count:update', {
        strikes: count.strikes,
        balls: count.balls,
        outs: count.outs,
        score: count.score,
      });

      if (event === 'inning_over') handleInningOver(room);
      break;
    }
  }
}

function handleInningOver(room) {
  if (room.half === 'top') {
    // 換攻守
    room.half = 'bottom';
    room.count.outs = 0;
    room.count.strikes = 0;
    room.count.balls = 0;
    const tmp = room.pitcher;
    room.pitcher = room.batter;
    room.batter = tmp;
    room.pitcher._role = 'pitcher';
    room.batter._role = 'batter';
    room.state = 'pitcher_turn';
    broadcast(room, 'inning:switch', { half: 'bottom', score: room.count.score });
  } else {
    // 遊戲結束
    room.state = 'game_over';
    const score = room.count.score;
    const winner = score.pitcher > score.batter ? 'pitcher'
      : score.batter > score.pitcher ? 'batter'
      : 'draw';
    broadcast(room, 'game:over', { winner, score });
  }
}

function handleDisconnect(ws) {
  const room = removePlayer(ws);
  if (!room) return;
  const other = room.pitcher || room.batter;
  if (other) sendTo(other, 'opponent:disconnected', {});
}
